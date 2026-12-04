// Descoberta (adapters/*/adapter.json, research D10), detecção, execução e impressão digital dos adapters.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateBoundaries } from './schema.mjs';

const ALWAYS_SKIP = new Set(['node_modules', '.git', '.aidevkit']);

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

const matcher = (globs = []) => { const rs = globs.map(globToRegExp); return (rel) => rs.some((r) => r.test(rel)); };

// Arquivos (relpath com "/") sob root que casam `include` e não casam `exclude`. Poda diretórios excluídos.
export function listFiles(root, include, exclude = []) {
  const inc = matcher(include);
  const exc = matcher(exclude);
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (ALWAYS_SKIP.has(e.name) || exc(`${r}/x`)) continue;
        walk(path.join(dir, e.name), r);
      } else if (e.isFile() && inc(r) && !exc(r)) out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

export function discoverAdapters(adaptersDir, { warnings = [] } = {}) {
  let dirs;
  try {
    dirs = fs.readdirSync(adaptersDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch { return []; }
  const out = [];
  for (const name of dirs) {
    const file = path.join(adaptersDir, name, 'adapter.json');
    if (!fs.existsSync(file)) continue;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof d.lang !== 'string' || !Array.isArray(d.detect) || typeof d.run?.cmd !== 'string') throw new Error('faltam lang/detect/run.cmd');
      out.push({ inputs: [], exclude: [], ...d, dir: path.join(adaptersDir, name) });
    } catch (e) {
      warnings.push(`aviso: adapter ${name}/adapter.json ignorado (${e.message})`);
    }
  }
  return out;
}

export function detectAdapters(root, descriptors) {
  return descriptors.filter((d) => listFiles(root, d.detect, d.exclude).length > 0);
}

export function fingerprint(root, inputs, exclude) {
  const h = crypto.createHash('sha1');
  for (const rel of listFiles(root, inputs, exclude)) {
    try {
      const st = fs.statSync(path.join(root, rel));
      h.update(`${rel}|${st.size}|${st.mtimeMs}\n`);
    } catch { /* sumiu entre o walk e o stat */ }
  }
  return h.digest('hex');
}

const subst = (s, vars) => String(s).replace(/\$\{(ADAPTER_DIR|ARTIFACTS)\}/g, (_, k) => vars[k]);
const avisos = (stderr) => String(stderr ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => /^aviso:/i.test(l)).slice(0, 5);

// Executa um adapter (contracts/adapter.md). Nunca lança.
export async function runAdapter({ descriptor: d, root, config, out, runner, timeoutMs = 300000, kitHome }) {
  const vars = { ADAPTER_DIR: d.dir, ARTIFACTS: path.join(kitHome ?? os.tmpdir(), 'adapters', d.lang, 'artifacts') };
  if (d.requires?.cmd) {
    const r = await runner.run(d.requires.cmd, d.requires.versionArgs ?? ['--version'], { timeoutMs: 30000 });
    if (r.notFound || r.code !== 0) {
      return { status: 'skipped', warnings: [`aviso: ${d.lang}: comando ${d.requires.cmd} ausente — instale para indexar ${d.lang}`] };
    }
  }
  if (d.requires?.path && !fs.existsSync(subst(d.requires.path, vars))) {
    return { status: 'skipped', warnings: [`aviso: ${d.lang}: dependências do adapter ausentes — rode npm ci --prefix adapters/${path.basename(d.dir)}`] };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-adapter-'));
  const cfgFile = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    boundaries: config?.boundaries?.[d.lang] ?? {},
    guards: { syncedPaths: config?.guards?.syncedPaths ?? [] },
  }));
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const args = [...(d.run.args ?? []).map((a) => subst(a, vars)), '--root', root, '--config', cfgFile, '--out', out];
    const cmd = d.run.cmd === 'node' ? process.execPath : subst(d.run.cmd, vars);
    const r = await runner.run(cmd, args, { timeoutMs });
    const warnings = avisos(r.stderr);
    if (r.notFound) return { status: 'skipped', warnings: [`aviso: ${d.lang}: comando ${d.run.cmd} ausente`] };
    if (r.timedOut) return { status: 'failed', warnings: [...warnings, `aviso: ${d.lang}: adapter estourou ${Math.round(timeoutMs / 1000)}s`] };
    if (r.code !== 0) {
      const first = String(r.stderr ?? '').trim().split(/\r?\n/)[0] ?? '';
      return { status: 'failed', code: r.code, warnings: warnings.length ? warnings : [`aviso: ${d.lang}: adapter saiu com ${r.code}: ${first}`] };
    }
    let doc;
    try { doc = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) {
      return { status: 'failed', warnings: [...warnings, `aviso: ${d.lang}: saída ilegível (${e.message})`] };
    }
    const v = validateBoundaries(doc);
    if (!v.ok || doc.lang !== d.lang) {
      return { status: 'failed', warnings: [...warnings, `aviso: ${d.lang}: saída inválida — ${v.errors[0] ?? `lang ${doc.lang} ≠ ${d.lang}`}`] };
    }
    return { status: 'ok', warnings, doc };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
