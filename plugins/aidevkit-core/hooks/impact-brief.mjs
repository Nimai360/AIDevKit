#!/usr/bin/env node
// H8 impact-brief (PreToolUse Edit|MultiEdit): na 1ª edição de um arquivo com impacto na sessão, entrega o
// resumo (§7.4). Modo default denyOnce (research D1): nega uma vez com o resumo; a próxima tentativa passa.
// Contrato: specs/005-fase-5-fronteiras/contracts/h8-hook.md. Estado: <kitHome>/state/<sid>.impact.json.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runHook } from './lib/runtime.mjs';
import { kitDir } from './lib/paths.mjs';
import { validSessionId } from './lib/session-state.mjs';
import { defaultRun } from './lib/graphify.mjs';
import { buildImpactBrief, formatImpactBrief, impactKey, graphSource } from './lib/impact-brief.mjs';

export const DENY_TAIL = 'Resumo de impacto entregue uma vez; a próxima tentativa de edição deste arquivo passa.';
const BUDGET_MS = 1200;

function findRoot(cwd) {
  if (typeof cwd !== 'string' || !cwd) return null;
  let dir = path.resolve(cwd);
  for (;;) {
    try { if (fs.statSync(path.join(dir, '.aidevkit')).isDirectory()) return dir; } catch { /* segue subindo */ }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

function writeAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

// Cache por arquivo (data-model §6), invalidado por mudança no grafo mesclado, lessons.md ou testmap.json.
function cacheStamp(root) {
  return {
    mergedMtimeMs: mtime(path.join(root, '.aidevkit', 'graph.merged.json')),
    lessonsMtimeMs: mtime(path.join(root, '.aidevkit', 'lessons.md')),
    testmapMtimeMs: mtime(path.join(root, '.aidevkit', 'testmap.json')),
  };
}

async function briefFor(root, file, key, run) {
  const cacheFile = path.join(root, '.aidevkit', 'state', 'impact-cache.json');
  const stamp = cacheStamp(root);
  let cache = readJson(cacheFile);
  const valid = cache?.version === 1 && Object.entries(stamp).every(([k, v]) => cache[k] === v);
  if (!valid) cache = { version: 1, ...stamp, files: {} };
  if (cache.files?.[key]) return cache.files[key];
  const brief = await buildImpactBrief({ root, target: file, run, budgetMs: BUDGET_MS });
  const entry = { lines: formatImpactBrief(brief).split('\n'), callers: brief.callers?.total ?? 0, boundaryEdges: brief.boundaries.length };
  cache.files[key] = entry;
  try { writeAtomic(cacheFile, cache); } catch { /* cache é otimização */ }
  return entry;
}

export async function handler(payload, { config, home, configDir, cwd }, { run = defaultRun } = {}) {
  const cfg = config?.impactBrief ?? {};
  if (cfg.enabled === false) return undefined;
  const file = payload?.tool_input?.file_path;
  if (typeof file !== 'string' || !file) return undefined;
  const root = findRoot(cwd ?? payload?.cwd);
  if (!root) return undefined;
  const sid = payload?.session_id;
  if (!validSessionId(sid)) throw new Error('session_id inválido');
  const abs = path.resolve(root, file);
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
  if (!graphSource(root) && !fs.existsSync(path.join(root, '.aidevkit', 'boundaries.json'))) return undefined;

  const key = impactKey(root, abs);
  const stateFile = path.join(kitDir(configDir ?? path.join(home, '.claude')), 'state', `${sid}.impact.json`);
  const state = readJson(stateFile);
  const seen = state?.version === 1 && Array.isArray(state.seen) ? state.seen : [];
  if (seen.includes(key)) return undefined;

  const entry = await briefFor(root, abs, key, run);
  writeAtomic(stateFile, { version: 1, seen: [...seen, key] }); // antes de responder: nunca nega 2× o mesmo arquivo

  const minCallers = Number.isInteger(cfg.minCallers) ? cfg.minCallers : 1;
  if (entry.callers < minCallers && entry.boundaryEdges === 0) return undefined;
  const text = entry.lines.join('\n');
  const log = { file: key, callers: entry.callers, boundaryEdges: entry.boundaryEdges };
  if (cfg.mode === 'additionalContext') return { decision: 'context', text, log };
  return { decision: 'deny', reason: `${text}\n${DENY_TAIL}`, log };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runHook('impact-brief', (payload, ctx) => handler(payload, ctx), { timeoutMs: 3000 });
}
