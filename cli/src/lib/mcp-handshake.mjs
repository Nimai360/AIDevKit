import { spawn } from 'node:child_process';

// Só o necessário para achar executáveis; o resto do ambiente do filho vem de `env`.
const BASE_ENV_KEYS = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'ComSpec', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
const baseEnv = () => Object.fromEntries(BASE_ENV_KEYS.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));

// JSON-RPC `initialize` via stdio (newline-delimited). Mata o filho ao terminar.
export function mcpHandshake(command, args = [], env = {}, { timeoutMs = 5000 } = {}) {
  if (command !== 'node' && /\.(cmd|bat)$/i.test(command)) return Promise.resolve({ ok: false, error: 'comando não suportado no handshake' });
  return new Promise((resolve) => {
    let done = false;
    let child;
    let buf = '';
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child?.kill(); } catch { /* já morto */ }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, error: `sem resposta em ${timeoutMs} ms` }), timeoutMs);
    try {
      const cmd = command === 'node' ? process.execPath : command;
      child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { ...baseEnv(), ...env } });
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
    child.stdin.write(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'deviakit-doctor', version: '0' } },
    }) + '\n');
  });
}
