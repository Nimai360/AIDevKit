import { spawn, spawnSync } from 'node:child_process';
import { planSpawn } from './exec.mjs';

// Só o necessário para achar executáveis; o resto do ambiente do filho vem de `env`.
const BASE_ENV_KEYS = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'ComSpec', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
const baseEnv = () => Object.fromEntries(BASE_ENV_KEYS.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));

// Une base + override sem chaves duplicadas por caixa (Windows: PATH e Path coexistindo); o override vence.
function mergeEnv(base, over) {
  const out = {};
  for (const src of [base, over]) {
    for (const [k, v] of Object.entries(src)) {
      for (const existing of Object.keys(out)) if (existing.toLowerCase() === k.toLowerCase()) delete out[existing];
      out[k] = v;
    }
  }
  return out;
}

// No Windows `child.kill()` mata só o processo direto (cmd.exe/npx), não os netos: taskkill encerra a árvore.
export function killTree(child) {
  if (!child || child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* já morto */ }
  }
  try { child.kill(); } catch { /* já morto */ }
}

const INIT_PARAMS = (protocolVersion) => ({ protocolVersion, capabilities: {}, clientInfo: { name: 'deviakit-doctor', version: '0' } });

// JSON-RPC `initialize` via stdio (newline-delimited). Mata o filho (e a árvore, no Windows) ao terminar.
export function mcpHandshake(command, args = [], env = {}, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve) => {
    let done = false;
    let child;
    let buf = '';
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r); // resolve antes de matar a árvore: o taskkill pode levar ~1 s sob carga e atrasar o resultado
      killTree(child);
    };
    const timer = setTimeout(() => finish({ ok: false, timedOut: true, error: `sem resposta em ${timeoutMs} ms` }), timeoutMs);
    try {
      const merged = mergeEnv(baseEnv(), env);
      let file = process.execPath;
      let spawnArgs = args;
      let opts = {};
      if (command !== 'node') {
        const p = planSpawn(command, args, merged);
        if (!p) return finish({ ok: false, error: /.(cmd|bat)$/i.test(command) ? 'comando não suportado no handshake' : 'comando não encontrado' });
        if (p.rejected) return finish({ ok: false, error: 'comando não suportado no handshake' });
        ({ file, args: spawnArgs, opts } = p);
      }
      child = spawn(file, spawnArgs, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: merged, ...opts });
    } catch (e) {
      return finish({ ok: false, error: e.message });
    }
    child.on('error', (e) => finish({ ok: false, error: e.code === 'ENOENT' ? 'comando não encontrado' : e.message }));
    child.on('close', (code) => finish({ ok: false, error: `processo encerrou (código ${code}) sem responder` }));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg?.id !== 1) continue;
        if (msg.error) return finish({ ok: false, error: String(msg.error.message ?? 'erro JSON-RPC') });
        if (msg.result) return finish({ ok: true, serverName: msg.result.serverInfo?.name });
      }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT_PARAMS('2024-11-05') }) + '\n');
  });
}

function fromMessage(msg) {
  if (msg?.error) return { ok: false, error: String(msg.error.message ?? 'erro JSON-RPC') };
  if (msg?.result) return { ok: true, serverName: msg.result.serverInfo?.name };
  return null;
}

// Extrai a primeira mensagem JSON-RPC com resposta de um texto SSE (`data: {...}`).
function parseSseData(text) {
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    try {
      const r = fromMessage(JSON.parse(line.slice(5).trim()));
      if (r) return r;
    } catch { /* linha parcial ou não JSON */ }
  }
  return null;
}

const isTimeout = (e) => e?.name === 'TimeoutError' || e?.name === 'AbortError';

// `initialize` sobre HTTP (Streamable HTTP): resposta JSON ou SSE.
export async function mcpHttpHandshake(url, { timeoutMs = 5000 } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT_PARAMS('2025-03-26') }),
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return { ok: false, error: `HTTP ${res.status}` };
    }
    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      return fromMessage(await res.json()) ?? { ok: false, error: 'resposta sem result' };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (value) text += decoder.decode(value, { stream: true });
        const r = parseSseData(text);
        if (r) return r;
        if (done) return { ok: false, error: 'resposta sem result' };
      }
    } finally {
      reader.cancel().catch(() => {});
    }
  } catch (e) {
    if (isTimeout(e)) return { ok: false, timedOut: true, error: `sem resposta em ${timeoutMs} ms` };
    return { ok: false, error: String(e?.cause?.code ?? e?.message ?? e) };
  }
}
