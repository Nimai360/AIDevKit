// Configuração por projeto em .claude/settings.json: higiene de MCP e plugin opt-in.
// Nunca remove nem reordena o que já existe; formato (BOM/EOL/indentação) é preservado.
import fs from 'node:fs';
import path from 'node:path';
import { readJsonPreserving, writeJsonPreserving } from '../lib/fsx.mjs';

const DEFAULT_FORMAT = { data: {}, bom: false, eol: '\n', indent: '  ', finalNewline: true };
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// mutate(data) -> true (alterou) | false (nada a fazer) | string (motivo de falha, sem alterar)
function update(root, mutate, dryRun) {
  const file = path.join(root, '.claude', 'settings.json');
  let parsed;
  try {
    parsed = fs.existsSync(file) ? readJsonPreserving(file) : structuredClone(DEFAULT_FORMAT);
  } catch (e) {
    return { status: 'failed', files: [], reason: e.message };
  }
  if (!isObject(parsed.data)) return { status: 'failed', files: [], reason: 'settings.json não é um objeto JSON' };

  const outcome = mutate(parsed.data);
  if (typeof outcome === 'string') return { status: 'failed', files: [], reason: outcome };
  if (!outcome) return { status: 'unchanged', files: [] };
  if (dryRun) return { status: 'dry-run', files: [file] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonPreserving(file, parsed.data, parsed);
  return { status: 'changed', files: [file] };
}

export function applyMcpHygiene({ root, deny = [], dryRun = false }) {
  const base = { id: 'mcp-hygiene' };
  if (!deny.length && !fs.existsSync(path.join(root, '.claude', 'settings.json'))) {
    return { ...base, status: 'unchanged', message: 'Nenhum servidor MCP a negar.', files: [] };
  }
  const r = update(root, (data) => {
    const current = data.deniedMcpServers;
    if (current !== undefined && !Array.isArray(current)) return 'deniedMcpServers não é uma lista';
    const list = current ?? [];
    if (list.some((x) => !isObject(x))) return 'deniedMcpServers tem entrada inválida';
    const have = new Set(list.map((x) => x.serverName).filter(Boolean));
    const added = [];
    for (const serverName of deny) {
      if (have.has(serverName)) continue;
      have.add(serverName);
      added.push({ serverName });
    }
    if (!added.length) return false;
    data.deniedMcpServers = [...list, ...added];
    return true;
  }, dryRun);
  const messages = {
    changed: 'Servidores MCP negados no projeto (.claude/settings.json).',
    unchanged: 'Higiene de MCP já aplicada.',
    'dry-run': 'Negaria servidores MCP em .claude/settings.json.',
    failed: `Não alterei .claude/settings.json: ${r.reason}`,
  };
  return { ...base, status: r.status, message: messages[r.status], files: r.files };
}

export function enableProjectPlugin({ root, pluginId, dryRun = false }) {
  const r = update(root, (data) => {
    if (data.enabledPlugins !== undefined && !isObject(data.enabledPlugins)) return 'enabledPlugins não é um objeto';
    if (data.enabledPlugins?.[pluginId] === true) return false;
    data.enabledPlugins = { ...(data.enabledPlugins ?? {}), [pluginId]: true };
    return true;
  }, dryRun);
  return { status: r.status, files: r.files, ...(r.reason ? { message: `Não alterei .claude/settings.json: ${r.reason}` } : {}) };
}
