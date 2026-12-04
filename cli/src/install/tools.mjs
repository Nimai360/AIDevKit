const VERSION_RE = /\d+\.\d+\.\d+(?:[.-][0-9A-Za-z.]+)?/;

const isWin = (os) => os === 'win' || os === 'win32' || os === 'windows';

// Compara major.minor.patch numericamente; sufixo pre-release ignorado.
export function compareVersions(a, b) {
  const nums = (v) => String(v).match(/^\d+\.\d+\.\d+/)[0].split('.').map(Number);
  const [x, y] = [nums(a), nums(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

// Divisor mínimo com aspas simples/duplas; sem escapes.
export function splitCommand(str) {
  const out = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (const ch of str) {
    if (quote) {
      if (ch === quote) quote = null; else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch; has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) { out.push(cur); cur = ''; has = false; }
    } else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

export function installCommand(tool, os) {
  const i = tool.install;
  if (!i) return undefined;
  return (isWin(os) ? i.win : i.unix) ?? i.any;
}

export async function checkTools(manifest, runner, { os = process.platform } = {}) {
  const results = [];
  for (const tool of manifest.tools) {
    const optional = tool.optional === true;
    const base = { name: tool.name, optional };
    if (tool.install == null && tool.pin == null) {
      results.push({ ...base, ok: true, skipped: true });
      continue;
    }
    const installCmd = installCommand(tool, os);
    const [cmd, ...args] = splitCommand(tool.check);
    const r = await runner.run(cmd, args);
    if (r.notFound || r.code !== 0) {
      results.push({ ...base, ok: false, installCmd });
      continue;
    }
    const version = (r.stdout.match(VERSION_RE) ?? r.stderr.match(VERSION_RE))?.[0];
    if (tool.pin && (!version || compareVersions(version, tool.pin) < 0)) {
      results.push({ ...base, ok: false, version, expected: tool.pin, installCmd });
      continue;
    }
    results.push({ ...base, ok: true, version });
  }
  return results;
}

// Retorna { ok, reason? }; reason: 'declined' | 'notFound' | 'timeout' | 'exit <code>: <1a linha do stderr>'.
export async function installTool(tool, runner, { confirm, os = process.platform } = {}) {
  const command = installCommand(tool, os);
  if (!command) return { ok: false, reason: 'no install command' };
  if (!(await confirm(tool, command))) return { ok: false, reason: 'declined' };
  return runToolCommand(command, runner, os);
}

// Passo depois do install, por SO (ex.: uv no Windows: `uv tool update-shell` põe ~/.local/bin no PATH do usuário).
export function postInstallCommand(tool, os) {
  const p = tool.postInstall;
  if (!p) return undefined;
  return (isWin(os) ? p.win : p.unix) ?? p.any;
}

// Executa um comando do manifest: { ok, reason? }; com "|" passa pelo shell do SO.
export async function runToolCommand(command, runner, os = process.platform) {
  let cmd;
  let args;
  if (command.includes('|')) {
    [cmd, args] = isWin(os) ? ['pwsh', ['-Command', command]] : ['sh', ['-c', command]];
  } else {
    [cmd, ...args] = splitCommand(command);
  }
  const r = await runner.run(cmd, args, { timeoutMs: 600000 });
  if (r.notFound) return { ok: false, reason: 'notFound' };
  if (r.timedOut) return { ok: false, reason: 'timeout' };
  if (r.code !== 0) {
    // winget escreve o erro no stdout; uv põe progresso antes do erro
    const lines = ((r.stderr || '').trim() || (r.stdout || '').trim()).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const line = lines.find((l) => /^(×|error\b)/i.test(l)) ?? lines[0] ?? '';
    return { ok: false, reason: `exit ${r.code}: ${line}` };
  }
  return { ok: true };
}

const REG_PATH_KEYS = ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment'];

function expandWinVars(s, env) {
  const lower = Object.fromEntries(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return s.replace(/%([^%]+)%/g, (m, name) => lower[name.toLowerCase()] ?? m);
}

// PATH atual + o que o instalador da ferramenta acabou de acrescentar: no Windows, o Path de máquina e
// usuário do registro (winget grava lá); no Unix, ~/.local/bin e ~/.cargo/bin (uv, rtk). Mantém a ordem atual.
export async function refreshedPath(runner, { os = process.platform, env = process.env, home }) {
  const win = isWin(os);
  const sep = win ? ';' : ':';
  const current = (env.PATH ?? env.Path ?? '').split(sep).filter(Boolean);
  const extra = [];
  if (win) {
    for (const key of REG_PATH_KEYS) {
      const r = await runner.run('reg', ['query', key, '/v', 'Path']);
      const m = r.code === 0 && /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/mi.exec(r.stdout);
      if (m) extra.push(...expandWinVars(m[1].trim(), env).split(';').filter(Boolean));
    }
  } else if (home) {
    extra.push(`${home}/.local/bin`, `${home}/.cargo/bin`);
  }
  const norm = (p) => (win ? p.toLowerCase().replace(/[\\/]+$/, '') : p);
  const seen = new Set(current.map(norm));
  for (const p of extra) if (!seen.has(norm(p))) { seen.add(norm(p)); current.push(p); }
  return current.join(sep);
}
