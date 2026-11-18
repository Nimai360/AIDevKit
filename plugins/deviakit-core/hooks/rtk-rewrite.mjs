#!/usr/bin/env node
// H1: repassa o payload para `rtk hook claude` e devolve o stdout dele verbatim.
// Fail-open: rtk ausente, erro de spawn, exit != 0 ou timeout -> saida vazia, exit 0, log.
// DEVIAKIT_RTK_BIN sobrescreve o binario; se terminar em .mjs roda via node (testes).
import { spawn } from 'node:child_process';
import { logEvent } from './lib/runtime.mjs';

const NAME = 'rtk-rewrite';
const TIMEOUT_MS = 8000;

async function readStdin() {
  let s = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`timeout apos ${TIMEOUT_MS}ms`)); }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out) : reject(new Error(`rtk saiu com codigo ${code}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function relay(input) {
  const bin = process.env.DEVIAKIT_RTK_BIN || 'rtk';
  const args = ['hook', 'claude'];
  if (bin.endsWith('.mjs')) return run(process.execPath, [bin, ...args], input);
  try {
    return await run(bin, args, input);
  } catch (e) {
    if (e?.code === 'ENOENT' && process.platform === 'win32' && bin === 'rtk') return run('rtk.exe', args, input);
    throw e;
  }
}

let event;
try {
  const input = await readStdin();
  try { event = JSON.parse(input)?.hook_event_name; } catch { /* rtk decide */ }
  const out = await relay(input);
  if (out) await new Promise((res) => process.stdout.write(out, () => res()));
} catch (e) {
  logEvent(NAME, event, 'error', String(e?.message ?? e));
}
process.exit(0);
