#!/usr/bin/env node
// H12 (opcional, inerte por padrao): `dotnet build|test` dentro de pasta sincronizada
// (Google Drive, OneDrive...) gera bin/obj ali e o cliente de sync trava os arquivos.
// So age se `guards.syncedPaths` tiver entradas. Nega e sugere `--artifacts-path`
// apontando para o diretorio temporario.
import os from 'node:os';
import path from 'node:path';
import { normPath } from './lib/paths.mjs';
import { runHook } from './lib/runtime.mjs';

const ALLOW = { decision: 'allow' };
const CHECKED = new Set(['build', 'test']);
const WRAPPERS = new Set(['rtk', 'proxy', 'command', 'time']);

// Separa em comandos (&&, ||, ;, |, quebra de linha) fora de aspas, mantendo o texto cru.
function splitCommands(line) {
  const out = [];
  let cur = '';
  let quote = null;
  for (const c of line) {
    if (quote) {
      if (c === quote) quote = null;
      cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === '&' || c === '|' || c === ';' || c === '\n') {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

function tokenize(cmd) {
  const toks = [];
  let tok = '';
  let has = false;
  let quote = null;
  for (const c of cmd) {
    if (quote) {
      if (c === quote) quote = null;
      else tok += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (/\s/.test(c)) {
      if (has) toks.push(tok);
      tok = '';
      has = false;
    } else {
      tok += c;
      has = true;
    }
  }
  if (has) toks.push(tok);
  return toks;
}

const key = (p) => normPath(p).toLowerCase();
const inside = (p, root) => p === root || p.startsWith(root + '/');

function syncedRootOf(p, roots) {
  const k = key(p);
  return roots.find((r) => inside(k, key(r))) ?? null;
}

// Devolve a pasta sincronizada afetada (cwd ou argumento de caminho), ou null.
function findSyncedRoot(args, cwd, roots) {
  const fromCwd = cwd ? syncedRootOf(cwd, roots) : null;
  if (fromCwd) return fromCwd;
  for (const a of args) {
    if (a.startsWith('-')) continue;
    const abs = cwd || path.isAbsolute(a) ? path.resolve(cwd || '.', a) : null;
    const hit = syncedRootOf(a, roots) ?? (abs ? syncedRootOf(abs, roots) : null);
    if (hit) return hit;
  }
  return null;
}

function artifactsPath(root) {
  const name = path.basename(normPath(root));
  return `${os.tmpdir().replace(/\\/g, '/')}/${name}-artifacts`;
}

await runHook('guard-dotnet-gdrive', (payload, { config, cwd }) => {
  if (payload.tool_name !== 'Bash' && payload.tool_name !== 'PowerShell') return ALLOW;
  const roots = (config.guards.syncedPaths || []).filter((p) => typeof p === 'string' && p);
  if (!roots.length) return ALLOW;

  const command = String((payload.tool_input || {}).command || '');
  for (const cmd of splitCommands(command)) {
    let t = tokenize(cmd);
    while (t.length && WRAPPERS.has(t[0].toLowerCase())) t = t.slice(1);
    const exe = (t[0] || '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
    if (exe !== 'dotnet' || !CHECKED.has((t[1] || '').toLowerCase())) continue;
    const args = t.slice(2);
    if (args.some((a) => a === '--artifacts-path' || a.startsWith('--artifacts-path='))) continue;
    const root = findSyncedRoot(args, cwd, roots);
    if (!root) continue;
    return {
      decision: 'deny',
      reason: `dotnet ${t[1]} dentro de pasta sincronizada (${root}) gera bin/obj ali e o cliente de sync trava os arquivos. Redirecione a saida com --artifacts-path. Comando corrigido: ${cmd} --artifacts-path "${artifactsPath(root)}"`,
    };
  }
  return ALLOW;
}, { timeoutMs: 8000 });
