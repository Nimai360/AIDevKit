import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs');

// Sem GEMINI_API_KEY: nenhuma chamada de rede acontece em nenhum caminho deste teste.
function call(args) {
  const env = { ...process.env };
  delete env.GEMINI_API_KEY;
  const child = spawn(process.execPath, [SERVER], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      out += d;
      const i = out.indexOf('\n');
      if (i !== -1) { child.kill(); resolve(JSON.parse(out.slice(0, i))); }
    });
    child.on('error', reject);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ask_gemini', arguments: args } }) + '\n');
  });
}

test('model com caractere fora de [\\w.-] -> erro da tool, sem chegar na URL', async () => {
  for (const model of ['../evil', 'a/b', 'x?key=1', 'm#f', 'gemini 3', { id: 'x' }]) {
    const r = await call({ prompt: 'oi', model });
    assert.equal(r.result?.isError, true, JSON.stringify(r));
    assert.match(r.result.content[0].text, /Invalid model id/, `${model}: ${r.result.content[0].text}`);
  }
});

test('model valido segue para a checagem da chave', async () => {
  const r = await call({ prompt: 'oi', model: 'gemini-3.5-flash' });
  assert.equal(r.result?.isError, true);
  assert.match(r.result.content[0].text, /GEMINI_API_KEY is not set/);
});
