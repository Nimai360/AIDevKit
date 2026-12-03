// Execução de comandos de verificação com orçamento (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md §run.mjs).
import { spawn, spawnSync } from 'node:child_process';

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

export function runCommand(cmd, { timeoutMs, maxBytes = 1048576, env } = {}) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd.argv[0], cmd.argv.slice(1), {
        cwd: cmd.cwd, env: childEnv(env), windowsHide: true, shell: false, detached: !IS_WIN,
        stdio: ['ignore', 'pipe', 'pipe'],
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
    child.on('close', (code) => finish({ code, skipped: false }));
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
