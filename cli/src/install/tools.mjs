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
    const first = (r.stderr || '').trim().split(/\r?\n/)[0];
    return { ok: false, reason: `exit ${r.code}: ${first.trim()}` };
  }
  return { ok: true };
}
