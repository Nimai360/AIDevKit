import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { kitDir } from './paths.mjs';

export const DEFAULTS = {
  guards: {
    readLargeCodeLines: 300,
    maxReadBytes: 262144,
    binaryExtensions: ['.bin', '.docx', '.xlsx', '.pdf', '.zip', '.exe', '.dll'],
    syncedPaths: [],
  },
  impactBrief: { enabled: true, mode: 'denyOnce', minCallers: 1 },
  verifyGate: { enabled: true, timeoutSec: 180, maxRounds: 2, commands: {} },
  lessonNudge: {
    enabled: true,
    correctionPatterns: ['não é isso', 'errado', 'de novo', 'não funcionou', 'wrong', 'broke'],
  },
  dossier: { versioned: false },
  sessionBrief: { enabled: true, maxLines: 40, compactDossierMaxLines: 120 },
  updateCheck: { enabled: true, intervalHours: 24 },
  boundaries: {
    dotnet: { messagePatterns: [] },
    ts: { httpClients: ['fetch', 'axios', 'api.*'] },
  },
  index: { adapterTimeoutSec: 300 },
  docsIngest: { outDir: 'docs/_ingested', maxLines: 400, extensions: ['.docx', '.pdf', '.pptx', '.xlsx'] },
  mcpHygiene: { deny: [] },
  testmap: {
    enabled: true,
    staleAfterDays: 14,
    heuristicFallback: true,
    dotnet: { coverageTool: 'dotnet-coverage', maxFilterClasses: 50, coverageTimeoutSec: 900 },
    ts: { runner: 'auto', coverageTimeoutSec: 900 },
    python: { coverageTimeoutSec: 900 },
    go: { coverageTimeoutSec: 900 },
  },
};

const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
const isObj = (v) => kind(v) === 'object';

// Merge profundo de `layer` sobre `base`. Arrays substituem; tipo errado é descartado com erro.
function merge(base, layer, where, errors) {
  const out = { ...base };
  for (const [k, v] of Object.entries(layer)) {
    const at = `${where}${k}`;
    if (!(k in base)) { out[k] = v; continue; }
    if (kind(v) !== kind(base[k])) {
      errors.push(`${at}: esperado ${kind(base[k])}, recebido ${kind(v)}`);
      continue;
    }
    out[k] = isObj(v) ? merge(base[k], v, `${at}.`, errors) : v;
  }
  return out;
}

function readLayer(file, errors) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  try {
    const o = JSON.parse(text.replace(/^﻿/, ''));
    if (!isObj(o)) { errors.push(`${file}: raiz deve ser objeto`); return null; }
    return o;
  } catch (e) {
    errors.push(`${file}: JSON inválido (${e.message})`);
    return null;
  }
}

// Pastas de `root` até `dir`, da mais geral para a mais específica. `dir` fora de `root` → só `root`.
function configChain(root, dir) {
  const rel = path.relative(root, dir);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return [root];
  const chain = [root];
  for (const part of rel.split(path.sep)) chain.push(path.join(chain.at(-1), part));
  return chain;
}

// Config de um projeto dentro da raiz da sessão: projeto > pastas acima, até a raiz > global > defaults.
export function loadProjectConfig({ root, dir = root, home, configDir }) {
  return loadLayers(configChain(path.resolve(root), path.resolve(dir)), { home, configDir });
}

// Precedência: projeto > global > defaults.
export function loadConfig({ cwd, home, configDir } = {}) {
  return loadLayers(cwd ? [cwd] : [], { home, configDir });
}

function loadLayers(dirs, { home, configDir }) {
  const errors = [];
  let config = structuredClone(DEFAULTS);
  const files = [path.join(kitDir(configDir ?? path.join(home ?? os.homedir(), '.claude')), 'config.json')];
  for (const d of dirs) files.push(path.join(d, '.aidevkit', 'config.json'));
  for (const f of files) {
    const layer = readLayer(f, errors);
    if (layer) config = merge(config, layer, '', errors);
  }
  return { config, errors };
}
