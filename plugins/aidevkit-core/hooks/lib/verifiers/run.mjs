// Execução de comandos de verificação com orçamento (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md §run.mjs).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const IS_WIN = process.platform === 'win32';
// Depois de matar a árvore, quanto esperar o 'close' (pipes herdados por netos) antes de desistir.
const CLOSE_GRACE_MS = 2000;

const clean = (s) => s.replace(ANSI_RE, '').replace(/\r/g, '');

function killTree(child) {
  if (!child.pid) return;
  try {
    if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    try { child.kill('SIGKILL'); } catch { /* já morreu */ }
  }
}

function capture(stream, maxBytes) {
  const chunks = [];
  let size = 0;
  stream?.on('data', (d) => {
    if (size >= maxBytes) return;
    const part = d.length > maxBytes - size ? d.subarray(0, maxBytes - size) : d;
    chunks.push(part);
    size += part.length;
  });
  return () => clean(Buffer.concat(chunks).toString('utf8')).slice(0, maxBytes);
}

// NODE_TEST_CONTEXT herdado (hook rodando sob `node --test`) faz o `node --test` do projeto
// falar o protocolo de subteste e sair 0 mesmo com falha: nunca repassar.
function childEnv(env) {
  const e = { ...(env ?? process.env) };
  delete e.NODE_TEST_CONTEXT;
  return e;
}

const DIRECT = new Set(['.exe', '.com']);
const VIA_CMD = new Set(['.cmd', '.bat']);
const BAD_CMD_ARG = /[%\r\n"]/;

// Alias de execução do WindowsApps: stat dá EACCES; lstat o vê como link.
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { /* cai no lstat */ }
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

// Windows: PATH + PATHEXT, só .exe/.com/.cmd/.bat (mesma regra de cli/src/lib/exec.mjs; o H10 roda do
// cache do plugin e não alcança o CLI). `mvn`, `bundle` e `gradlew.bat` são .cmd/.bat: sem isto o spawn
// sem shell dá ENOENT (nome simples) ou EINVAL (caminho de .bat).
export function resolveWindows(cmd, env = process.env) {
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    .map((e) => e.toLowerCase()).filter((e) => DIRECT.has(e) || VIA_CMD.has(e));
  const hasDir = path.isAbsolute(cmd) || /[\\/]/.test(cmd);
  const dirs = hasDir ? [''] : (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  const ext = path.extname(cmd).toLowerCase();
  const explicit = DIRECT.has(ext) || VIA_CMD.has(ext);
  for (const dir of dirs) {
    const base = dir ? path.join(dir, cmd) : cmd;
    if (explicit && isFile(base)) return base;
    for (const e of exts) if (isFile(base + e)) return base + e;
  }
  return null;
}

const quoteForCmd = (arg) => (arg !== '' && !/[\s"&|<>^%()=,;!]/.test(arg) ? arg : `"${arg}"`);

// { file, args, opts } | { missing: true } | { error }. Fora do Windows, o spawn resolve sozinho.
export function planSpawn(argv, env = process.env) {
  const [cmd, ...args] = argv;
  if (!IS_WIN) return { file: cmd, args, opts: {} };
  const resolved = resolveWindows(cmd, env);
  if (!resolved) return { missing: true };
  if (!VIA_CMD.has(path.extname(resolved).toLowerCase())) return { file: resolved, args, opts: {} };
  if ([resolved, ...args].some((a) => BAD_CMD_ARG.test(a))) {
    return { error: `argumento inválido para ${path.basename(resolved)} (contém %, aspas ou quebra de linha)` };
  }
  const line = [resolved, ...args].map(quoteForCmd).join(' ');
  return {
    file: env.ComSpec || process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${line}"`],
    opts: { windowsVerbatimArguments: true },
  };
}

// 9009 = "não reconhecido" do cmd.exe e do stub do WindowsApps (python da Store não instalado).
const NOT_FOUND_EXIT = 9009;

export function runCommand(cmd, { timeoutMs, maxBytes = 1048576, env } = {}) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const childEnvironment = childEnv(env);
    const plan = planSpawn(cmd.argv, childEnvironment);
    if (plan.missing) {
      resolve({ code: null, stdout: '', stderr: `${cmd.argv[0]}: não encontrado no PATH`, timedOut: false, skipped: true, durationMs: Date.now() - t0 });
      return;
    }
    if (plan.error) {
      resolve({ code: null, stdout: '', stderr: plan.error, timedOut: false, skipped: false, durationMs: Date.now() - t0 });
      return;
    }
    let child;
    try {
      child = spawn(plan.file, plan.args, {
        cwd: cmd.cwd, env: childEnvironment, windowsHide: true, shell: false, detached: !IS_WIN,
        stdio: ['ignore', 'pipe', 'pipe'], ...plan.opts,
      });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: String(e?.message ?? e), timedOut: false, skipped: e?.code === 'ENOENT', durationMs: Date.now() - t0 });
      return;
    }
    const out = capture(child.stdout, maxBytes);
    const err = capture(child.stderr, maxBytes);
    let timedOut = false;
    let done = false;
    let graceTimer;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      child.stdout?.destroy(); child.stderr?.destroy();
      resolve({ stdout: out(), stderr: err(), timedOut, durationMs: Date.now() - t0, ...r });
    };
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true;
      killTree(child);
      graceTimer = setTimeout(() => finish({ code: null, skipped: false }), CLOSE_GRACE_MS);
    }, timeoutMs) : null;
    child.on('error', (e) => {
      finish({ code: null, skipped: e?.code === 'ENOENT', stderr: String(e?.message ?? e) });
    });
    child.on('close', (code) => finish({ code, skipped: IS_WIN && code === NOT_FOUND_EXIT }));
  });
}

// header + blocos [{title, lines}] em ≤ max linhas no total; excedente vira "… +N linhas omitidas".
export function summarize(header, blocks, max = 30) {
  const all = [header];
  for (const b of blocks ?? []) all.push(b.title, ...(b.lines ?? []));
  if (all.length <= max) return all.join('\n');
  const kept = all.slice(0, max - 1);
  kept.push(`… +${all.length - kept.length} linhas omitidas`);
  return kept.join('\n');
}
