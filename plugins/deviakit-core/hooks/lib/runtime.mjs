import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { kitDir, sessionConfigDir } from './paths.mjs';

const MAX_LOG_BYTES = 1048576;

function appendLog(configDir, entry) {
  try {
    const dir = path.join(kitDir(configDir), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'hooks.log');
    try {
      if (fs.statSync(file).size > MAX_LOG_BYTES) fs.renameSync(file, file + '.1');
    } catch { /* sem log ainda */ }
    fs.appendFileSync(file, JSON.stringify(entry) + '\n');
  } catch { /* fail-open: log nunca quebra o hook */ }
}

async function readStdin() {
  let s = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

function withTimeout(promise, ms) {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timeout após ${ms}ms`)), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}

function write(s) {
  return new Promise((res) => process.stdout.write(s, () => res()));
}

export async function runHook(name, handler, { timeoutMs = 8000 } = {}) {
  const configDir = sessionConfigDir(process.env);
  const home = process.env.DEVIAKIT_HOME || os.homedir();
  let event;
  // `extra` (campo `log` da decisão) entra na linha sem sobrescrever os campos base.
  const log = (decision, reason, extra) => appendLog(configDir, {
    ...(extra && typeof extra === 'object' ? extra : {}),
    ts: new Date().toISOString(), hook: name, event, decision, ...(reason ? { reason } : {}),
  });
  // Watchdog cobre o corpo inteiro (stdin, config, handler): fail-open se algo travar.
  const watchdog = setTimeout(() => {
    log('error', `timeout após ${timeoutMs}ms (watchdog)`);
    process.exit(0);
  }, timeoutMs);
  try {
    let payload;
    try { payload = JSON.parse(await readStdin()); } catch (e) { throw new Error(`stdin JSON inválido: ${e.message}`); }
    event = payload?.hook_event_name;
    const cwd = payload?.cwd;
    const { config, errors } = loadConfig({ cwd, configDir });
    if (errors.length) log('error', `config: ${errors.join('; ')}`);
    const d = await withTimeout(Promise.resolve().then(() => handler(payload, { config, home, configDir, cwd })), timeoutMs);
    if (!d) return;
    if (d.decision === 'allow') {
      if (d.log) log('allow', undefined, d.log);
      if (d.message) await write(JSON.stringify({ systemMessage: d.message }));
      return;
    }
    if (d.decision === 'block') {
      log('block', d.reason, d.log);
      await write(JSON.stringify({ decision: 'block', reason: d.reason }));
    } else if (d.decision === 'deny' || d.decision === 'ask') {
      log(d.decision, d.reason, d.log);
      await write(JSON.stringify({ hookSpecificOutput: { hookEventName: event ?? 'PreToolUse', permissionDecision: d.decision, permissionDecisionReason: d.reason } }));
    } else if (d.decision === 'context') {
      log('context', undefined, d.log);
      await write(JSON.stringify({ hookSpecificOutput: { hookEventName: event ?? 'PreToolUse', additionalContext: d.text } }));
    } else if (d.decision === 'warn') {
      log('warn', d.reason, d.log);
      await write(JSON.stringify({ systemMessage: d.reason, hookSpecificOutput: { hookEventName: event ?? 'PreToolUse', additionalContext: d.reason } }));
    } else {
      throw new Error(`decision desconhecida: ${d.decision}`);
    }
  } catch (e) {
    log('error', String(e?.message ?? e));
  } finally {
    clearTimeout(watchdog);
    process.exit(0);
  }
}
