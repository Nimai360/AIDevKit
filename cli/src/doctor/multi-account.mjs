// Drift entre contas (Fase 9, FR-025/FR-026, D13). Só leitura; tudo vira `warn`/`ok`, nunca `fail`.
// driftChecks é puro sobre dados já coletados por inspectAccount; valores de mcpServers nunca são lidos além do nome.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SHARE_LIST = ['CLAUDE.md', 'RTK.md', 'settings.json', 'output-styles', 'statusline', 'hooks', 'skills', 'rules', 'agents', 'commands', 'projects'];
// plugins/ fica fora: com CLAUDE_CODE_PLUGIN_CACHE_DIR cada conta mantém o próprio plugins/ (synced/), e plugin-drift compara por nome.
// Comparado só por realpath: transcripts mudam a cada sessão.
const REALPATH_ONLY = new Set(['projects']);
const DEFAULT_MAX = 2000;

const ok = (id, message) => ({ id, status: 'ok', message });
const warn = (id, message, fix) => ({ id, status: 'warn', message, ...(fix && { fix }) });

// sha256 de (caminho relativo + bytes) ordenado, seguindo links sem ciclo.
// → { hash } | { tooBig: true } (mais de `max` arquivos) | { missing: true }
export function treeHash(target, { max = DEFAULT_MAX } = {}) {
  let st;
  try { st = fs.statSync(target); } catch { return { missing: true }; }
  const h = crypto.createHash('sha256');
  if (st.isFile()) return { hash: h.update(fs.readFileSync(target)).digest('hex') };
  const seen = new Set();
  let count = 0;
  const walk = (dir, rel) => {
    let real;
    try { real = fs.realpathSync.native(dir); } catch { return true; }
    if (seen.has(real)) return true;
    seen.add(real);
    let names;
    try { names = fs.readdirSync(dir).sort(); } catch { return true; }
    for (const n of names) {
      const p = path.join(dir, n);
      const r = rel ? `${rel}/${n}` : n;
      let s;
      try { s = fs.statSync(p); } catch { continue; }
      if (s.isDirectory()) { if (!walk(p, r)) return false; continue; }
      if (++count > max) return false;
      h.update(`${r}\0`);
      try { h.update(fs.readFileSync(p)); } catch { /* ilegível: só o nome entra */ }
      h.update('\0');
    }
    return true;
  };
  return walk(target, '') ? { hash: h.digest('hex') } : { tooBig: true };
}

const realOf = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const sameReal = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

function readMcpNames(claudeJson) {
  try {
    const servers = JSON.parse(fs.readFileSync(claudeJson, 'utf8'))?.mcpServers;
    return servers && typeof servers === 'object' ? Object.keys(servers) : [];
  } catch { return []; }
}

// Dados de uma conta: realpath e hash por item, ids de plugin habilitados (claude plugin list) e nomes de mcpServers.
export async function inspectAccount({ target, label, runner, childEnv }, { max = DEFAULT_MAX } = {}) {
  const items = {};
  for (const item of SHARE_LIST) {
    const p = path.join(target.dir, item);
    const realpath = realOf(p);
    if (!realpath) { items[item] = null; continue; }
    items[item] = { realpath, ...(REALPATH_ONLY.has(item) ? {} : treeHash(p, { max })) };
  }
  let plugins = [];
  const r = await runner.run('claude', ['plugin', 'list', '--json'], { timeoutMs: 60000, env: childEnv });
  if (!r.notFound && r.code === 0) {
    try {
      const list = JSON.parse(r.stdout);
      if (Array.isArray(list)) plugins = list.filter((x) => x?.enabled !== false && x?.id).map((x) => x.id);
    } catch { /* lista ilegível: o check `plugins` da conta já reporta */ }
  }
  return { configDir: target.dir, label, items, plugins, mcp: readMcpNames(target.claudeJson) };
}

function shareCheck(item, accounts) {
  const have = accounts.map((a) => a.items[item]);
  if (have.every((x) => !x)) return null;
  const labels = accounts.map((a) => a.label).join(', ');
  const id = `shared-drift:${item}`;
  const missing = accounts.filter((a) => !a.items[item]).map((a) => a.label);
  if (missing.length) return warn(id, `${item} ausente em ${missing.join(', ')}`, 'linke ou copie o item entre as contas');
  if (have.every((x) => sameReal(x.realpath, have[0].realpath))) return ok(id, `${item} compartilhado (mesmo link)`);
  if (REALPATH_ONLY.has(item)) return warn(id, `${item} difere entre ${labels} (comparado só por realpath)`, 'linke a pasta entre as contas se quiser compartilhá-la');
  if (have.some((x) => x.tooBig)) return warn(id, `${item} grande demais para comparar; realpath difere entre ${labels}`, 'linke o item entre as contas');
  if (have.every((x) => x.hash && x.hash === have[0].hash)) return ok(id, `${item} cópia, não link (conteúdo igual)`);
  return warn(id, `${item} difere entre ${labels}`, 'linke ou sincronize o item entre as contas');
}

function nameDrift(accounts, key, prefix, fixOf) {
  const out = [];
  const names = [...new Set(accounts.flatMap((a) => a[key]))].sort();
  for (const n of names) {
    const withIt = accounts.filter((a) => a[key].includes(n));
    const without = accounts.filter((a) => !a[key].includes(n));
    if (!without.length) continue;
    out.push(warn(`${prefix}:${n}`, `${n} em ${withIt.map((a) => a.label).join(', ')}; ausente em ${without.map((a) => a.label).join(', ')}`, fixOf(n, withIt[0], without[0])));
  }
  return out;
}

// accounts = saída de inspectAccount; com menos de 2 contas não há o que comparar.
export function driftChecks(accounts) {
  if (accounts.length < 2) return [];
  const out = SHARE_LIST.map((item) => shareCheck(item, accounts)).filter(Boolean);
  out.push(...nameDrift(accounts, 'plugins', 'plugin-drift', (id) => `claude plugin install ${id} (com CLAUDE_CONFIG_DIR da conta que falta)`));
  out.push(...nameDrift(accounts, 'mcp', 'mcp-drift', (_, from, to) => `deviakit mcp sync --from ${from.label} --to ${to.label}`));
  return out;
}
