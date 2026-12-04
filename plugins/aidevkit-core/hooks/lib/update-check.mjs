// Aviso de versão nova do kit (H6) e cálculo da tag mais nova, compartilhado com `aidevkit update`.
// Nunca bloqueia o SessionStart: a consulta ao origin roda num worker destacado e só grava o cache;
// a sessão seguinte lê o cache. Fail-open: qualquer erro de fs/git vira "sem aviso".
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { kitDir } from './paths.mjs';

const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const HOUR_MS = 3600 * 1000;
const LS_REMOTE_TIMEOUT_MS = 15000;
const WORKER = fileURLToPath(new URL('../update-check-worker.mjs', import.meta.url));

export const cachePath = (configDir) => path.join(kitDir(configDir), 'update-check.json');
const statePath = (configDir) => path.join(kitDir(configDir), 'install-state.json');

const nums = (v) => String(v).replace(/^v/, '').split('.').map(Number);

export function cmpVersion(a, b) {
  const [x, y] = [nums(a), nums(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

// Saída de `git ls-remote --tags --refs` ou `git tag -l` → maior tag vX.Y.Z (pré-release ignorada) ou null.
export function latestTag(text) {
  let best = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const name = line.trim().split(/\s+/).pop()?.replace(/^refs\/tags\//, '');
    if (!name || !TAG.test(name)) continue;
    if (!best || cmpVersion(name, best) > 0) best = name;
  }
  return best ? { tag: best, version: best.slice(1) } : null;
}

function readJson(file) {
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

export const readCache = (configDir) => readJson(cachePath(configDir));

export function writeCache(configDir, data) {
  const file = cachePath(configDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

// Worker destacado: sobrevive ao hook, sem janela nem stdio herdado.
export function spawnDetachedWorker(configDir) {
  const child = spawn(process.execPath, [WORKER, configDir], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

// Linha do brief ou null. Cache velho (nem checagem nem tentativa dentro do intervalo) dispara o worker;
// a tentativa é gravada antes para que sessões seguidas offline não disparem um worker cada.
export function updateNotice({ configDir, now = Date.now, intervalHours = 24, spawnWorker = spawnDetachedWorker } = {}) {
  try {
    const installed = readJson(statePath(configDir))?.kitVersion;
    if (typeof installed !== 'string' || !TAG.test(`v${installed}`)) return null;
    const nowMs = now();
    const cache = readCache(configDir) ?? {};
    const last = Math.max(Number(cache.checkedAt) || 0, Number(cache.attemptAt) || 0);
    if (nowMs - last >= intervalHours * HOUR_MS) {
      writeCache(configDir, { ...cache, attemptAt: nowMs });
      spawnWorker(configDir);
    }
    const latest = typeof cache.latest === 'string' && TAG.test(cache.latest) ? cache.latest : null;
    if (!latest || cmpVersion(latest, installed) <= 0) return null;
    return `atualização: ${latest} disponível (instalada ${installed}) — \`aidevkit update\``;
  } catch {
    return null;
  }
}

// Tag mais nova do origin do clone, sem baixar objetos. Falha (sem rede, sem origin) → null.
export function checkRemote(kitRoot, { timeoutMs = LS_REMOTE_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    execFile('git', ['-C', kitRoot, 'ls-remote', '--tags', '--refs', 'origin'],
      { timeout: timeoutMs, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout) => resolve(err ? null : latestTag(stdout)));
  });
}

// Corpo do worker: consulta o origin do clone registrado no install-state e grava o cache.
export async function runWorker(configDir, { now = Date.now, check = checkRemote } = {}) {
  const kitRoot = readJson(statePath(configDir))?.kitRoot;
  if (typeof kitRoot !== 'string' || !kitRoot) return null;
  const found = await check(kitRoot);
  const prev = readCache(configDir) ?? {};
  // Falha de rede mantém o último `latest` conhecido; só a checagem bem-sucedida avança checkedAt.
  const next = found ? { ...prev, checkedAt: now(), latest: found.tag } : prev;
  writeCache(configDir, next);
  return found;
}
