// Núcleo do contrato de verificador (specs/003-fase-3-feedback-licao/contracts/verifier.md §Núcleo).
// Agnóstico de stack: detalhes ficam nos módulos registrados em VERIFIERS.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normPath, canonPath } from '../paths.mjs';
import dotnet from './dotnet.mjs';
import node from './node.mjs';
import python from './python.mjs';
import go from './go.mjs';
import rust from './rust.mjs';
import java from './java.mjs';
import php from './php.mjs';
import ruby from './ruby.mjs';

// Ordem = desempate entre verificadores que aceitam a mesma extensão.
export const VERIFIERS = [dotnet, node, python, go, rust, java, php, ruby];

function isInside(root, file) {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

export function resolveGroups(files, { root, verifiers = VERIFIERS } = {}) {
  const rootAbs = canonPath(path.resolve(root));
  const win = process.platform === 'win32';
  const groups = new Map();
  const seen = new Set();
  for (const f of files ?? []) {
    if (typeof f !== 'string' || f.length === 0) continue;
    // Canônico já na entrada: projectDir, files e argv herdam o drive em maiúscula.
    const abs = canonPath(path.resolve(f));
    const key = win ? abs.toLowerCase() : abs;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isInside(rootAbs, abs) || !isFile(abs)) continue;
    const ext = path.extname(abs).toLowerCase();
    for (const v of verifiers) {
      if (!v.extensions.includes(ext)) continue;
      const projectDir = v.detect(abs, { root: rootAbs });
      if (!projectDir) continue;
      const gk = `${v.id}\0${win ? projectDir.toLowerCase() : projectDir}`;
      const g = groups.get(gk) ?? { verifier: v, projectDir, files: [] };
      g.files.push(abs);
      groups.set(gk, g);
      break;
    }
  }
  return [...groups.values()].map((g) => ({ ...g, files: g.files.sort() }));
}

export function expandOverride(argv, { projectDir, files = [], artifactsDir }) {
  const out = [];
  for (const a of argv) {
    if (a === '{files}') { out.push(...files); continue; }
    out.push(a.split('{project}').join(projectDir).split('{artifacts}').join(artifactsDir));
  }
  return out;
}

export function normalizeCommand(cmd) {
  return {
    ...cmd,
    kind: cmd.kind ?? 'tests',
    label: cmd.label ?? cmd.argv.slice(0, 2).join(' '),
  };
}

const isArgv = (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string');

function commandsFor(kind, groups, ctx) {
  const out = [];
  for (const g of groups) {
    const id = g.verifier.id;
    const stackCfg = ctx?.config?.verifyGate?.commands?.[id];
    const override = stackCfg && Object.hasOwn(stackCfg, kind) ? stackCfg[kind] : undefined;
    const input = { projectDir: g.projectDir, files: g.files, root: ctx?.root, artifactsDir: ctx?.artifactsDir };
    if (override === null) continue;
    if (isArgv(override)) {
      const argv = expandOverride(override, input);
      out.push(normalizeCommand({ stack: id, kind, cwd: g.projectDir, argv, reason: 'config' }));
      continue;
    }
    // Override ausente ou fora do formato → comandos do verificador (formato inválido deixa aviso).
    if (override !== undefined) {
      const w = `verifyGate.commands.${id}.${kind} inválido (esperado array de strings não vazio ou null); usando o comando autodetectado`;
      if (ctx?.warnings && !ctx.warnings.includes(w)) ctx.warnings.push(w);
    }
    const cmds = g.verifier[kind](input) ?? [];
    for (const c of cmds) out.push(normalizeCommand({ stack: id, kind, ...c }));
  }
  return out;
}

export function typecheckCommands(groups, ctx) {
  return commandsFor('typecheck', groups, ctx);
}

// Fallback §8.2 (sem testmap). A Fase 7 troca a chamada no H10 por selectTests.
export function fallbackTestCommands(groups, ctx) {
  return commandsFor('tests', groups, ctx);
}

export function artifactsDirFor(root) {
  const h = crypto.createHash('sha1').update(normPath(path.resolve(root))).digest('hex').slice(0, 12);
  return path.join(os.tmpdir(), 'aidevkit-artifacts', h);
}
