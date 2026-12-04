import { spawn } from 'node:child_process';
import { statSync, lstatSync } from 'node:fs';
import { delimiter, extname, join, isAbsolute } from 'node:path';

const IS_WIN = process.platform === 'win32';
const DIRECT = new Set(['.exe', '.com']);
const VIA_CMD = new Set(['.cmd', '.bat']);

// Alias de execução do WindowsApps (winget, python...): reparse point em que stat dá EACCES; lstat o vê como link.
function isFile(p) {
  try { return statSync(p).isFile(); } catch { /* cai no lstat */ }
  try { return lstatSync(p).isSymbolicLink(); } catch { return false; }
}

// Windows: resolve via PATH + PATHEXT, só extensões executáveis (.exe/.com/.cmd/.bat). Retorna caminho ou null.
export function resolveWindows(cmd, env = process.env) {
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    .map((e) => e.toLowerCase()).filter((e) => DIRECT.has(e) || VIA_CMD.has(e));
  const hasDir = isAbsolute(cmd) || /[\\/]/.test(cmd);
  const dirs = hasDir ? [''] : (env.PATH || env.Path || '').split(delimiter).filter(Boolean);
  const ext = extname(cmd).toLowerCase();
  const explicit = DIRECT.has(ext) || VIA_CMD.has(ext);
  for (const dir of dirs) {
    const base = dir ? join(dir, cmd) : cmd;
    if (explicit && isFile(base)) return base;
    for (const e of exts) if (isFile(base + e)) return base + e;
  }
  return null;
}

const BAD_CMD_ARG = /[%\r\n]/;

function quoteForCmd(arg) {
  if (arg === '') return '""';
  if (!/[\s"&|<>^%()=,;!]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

// Como o runner executa `cmd`: { file, args, opts } | { rejected: true } | null (não encontrado). Exportado para o handshake MCP.
export function planSpawn(cmd, args, env) {
  if (!IS_WIN) return { file: cmd, args, opts: {} };
  const resolved = resolveWindows(cmd, env);
  if (!resolved) return null;
  if (VIA_CMD.has(extname(resolved).toLowerCase())) {
    if (args.some((a) => BAD_CMD_ARG.test(a))) return { rejected: true };
    const line = [resolved, ...args].map(quoteForCmd).join(' ');
    return {
      file: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', `"${line}"`],
      opts: { windowsVerbatimArguments: true },
    };
  }
  return { file: resolved, args, opts: {} };
}

export function createRunner() {
  return {
    run(cmd, args = [], { timeoutMs = 60000, input, env, cwd } = {}) {
      return new Promise((resolve) => {
        const p = planSpawn(cmd, args, env ?? process.env);
        if (!p) return resolve({ code: null, stdout: '', stderr: '', notFound: true });
        if (p.rejected) {
          return resolve({ code: null, stdout: '', stderr: 'arg inválido para .cmd: contém % ou quebra de linha', notFound: false });
        }
        let stdout = '';
        let stderr = '';
        let done = false;
        const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
        let child;
        try {
          child = spawn(p.file, p.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: env ?? process.env, ...(cwd ? { cwd } : {}), ...p.opts });
        } catch (e) {
          return finish({ code: null, stdout, stderr: String(e.message), notFound: e.code === 'ENOENT' });
        }
        const timer = setTimeout(() => {
          // child.kill() mata só o processo direto, não a árvore (ex.: cmd.exe -> filho); aceito por ora.
          child.kill();
          finish({ code: null, stdout, stderr: stderr + '\ntimeout', notFound: false, timedOut: true });
        }, timeoutMs);
        child.stdout.on('data', (d) => { stdout += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('error', (e) => finish({ code: null, stdout, stderr: String(e.message), notFound: e.code === 'ENOENT' }));
        child.on('close', (code) => finish({ code, stdout, stderr, notFound: false }));
        child.stdin.on('error', () => {});
        child.stdin.end(input ?? '');
      });
    },
  };
}
