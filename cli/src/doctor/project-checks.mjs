import fs from 'node:fs';
import path from 'node:path';
import { readJsonPreserving } from '../lib/fsx.mjs';
import { findProjectRoot, readActiveDossier } from '../../../plugins/aidevkit-core/hooks/lib/dossier.mjs';

const ok = (id, message) => ({ id, status: 'ok', message });
const warn = (id, message, fix) => ({ id, status: 'warn', message, fix });

const INIT_FIX = 'aidevkit init';
const GRAPH_MISSING_FIX = 'graphify extract . --code-only';
const GRAPH_STALE_FIX = 'graphify update .';

function initCheck(root) {
  const cfg = path.join(root, '.aidevkit', 'config.json');
  if (!fs.existsSync(cfg)) return warn('project:init', '.aidevkit/config.json ausente', INIT_FIX);
  try {
    readJsonPreserving(cfg);
    return ok('project:init', '.aidevkit/ presente');
  } catch {
    return warn('project:init', '.aidevkit/config.json inválido', 'corrija o JSON de .aidevkit/config.json');
  }
}

function serenaCheck(root) {
  const hasYaml = fs.existsSync(path.join(root, '.serena', 'project.yml'));
  let hasServer = false;
  try { hasServer = Boolean(readJsonPreserving(path.join(root, '.mcp.json')).data?.mcpServers?.serena); } catch { /* ausente ou inválido */ }
  if (hasYaml && hasServer) return ok('project:serena', '.mcp.json e .serena/project.yml configurados');
  const missing = [!hasServer && 'servidor serena no .mcp.json', !hasYaml && '.serena/project.yml'].filter(Boolean).join(' e ');
  return warn('project:serena', `${missing} ausente(s)`, INIT_FIX);
}

async function graphCheck(ctx, root) {
  const graph = path.join(root, 'graphify-out', 'graph.json');
  let mtime;
  try { mtime = fs.statSync(graph).mtimeMs / 1000; } catch {
    return warn('project:graph', 'graphify-out/graph.json ausente', GRAPH_MISSING_FIX);
  }
  const r = await ctx.runner.run('git', ['log', '-1', '--format=%ct'], { cwd: root, timeoutMs: 5000 });
  const head = Number(String(r.stdout ?? '').trim());
  if (r.notFound || r.code !== 0 || !Number.isFinite(head) || head <= 0) return ok('project:graph', 'grafo presente');
  return mtime < head
    ? warn('project:graph', 'grafo desatualizado em relação ao HEAD', GRAPH_STALE_FIX)
    : ok('project:graph', 'grafo atual');
}

function dossierCheck(root) {
  if (!fs.existsSync(path.join(root, '.aidevkit', 'active-dossier'))) return null;
  return readActiveDossier(root)
    ? ok('project:dossier', 'dossiê ativo presente')
    : warn('project:dossier', 'active-dossier aponta para dossiê inexistente ou inválido', 'aidevkit dossier <nome>');
}

// ctx = { runner, cwd }. Só avisa (warn); nunca fail.
export async function projectChecks(ctx) {
  const start = ctx.cwd ?? process.cwd();
  const root = findProjectRoot(start);
  if (!root) return [warn('project:init', 'projeto sem .aidevkit/', INIT_FIX)];
  const checks = [initCheck(root), serenaCheck(root), await graphCheck(ctx, root)];
  const dossier = dossierCheck(root);
  if (dossier) checks.push(dossier);
  return checks;
}
