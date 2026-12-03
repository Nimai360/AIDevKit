import fs from 'node:fs';
import path from 'node:path';
import { UsageError } from '../install.mjs';

export const STACK_ORDER = ['dotnet', 'ts', 'python'];
// Stacks com plugin de adapter (python é detectado, mas ainda sem plugin).
export const ADAPTER_STACKS = ['dotnet', 'ts'];
const SKIP_DIRS = new Set(['node_modules', 'bin', 'obj', '.git', 'graphify-out', '.serena', '.deviakit']);

// Procura marcadores de stack até `maxDepth` níveis de diretório (raiz = 0).
export function detectStacks(root, { maxDepth = 3 } = {}) {
  const found = new Set();
  const evidence = {};
  const mark = (stack, where) => { found.add(stack); evidence[stack] ??= where; };

  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const names = new Set(entries.filter((e) => e.isFile()).map((e) => e.name));
    for (const name of names) {
      if (name.endsWith('.sln') || name.endsWith('.csproj')) mark('dotnet', path.join(dir, name));
      if (name === 'pyproject.toml') mark('python', path.join(dir, name));
    }
    if (names.has('package.json') && names.has('tsconfig.json')) mark('ts', dir);
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  return { stacks: STACK_ORDER.filter((s) => found.has(s)), evidence };
}

// 'auto'/ausente → null (detectar); 'dotnet,ts' → ['dotnet','ts']; inválido → UsageError.
export function parseStackFlag(value) {
  if (value === undefined || value === null || value === 'auto') return null;
  const list = String(value).split(',').map((s) => s.trim()).filter(Boolean);
  const bad = list.filter((s) => !ADAPTER_STACKS.includes(s));
  if (!list.length || bad.length) {
    throw new UsageError(`--stack inválido: ${bad.length ? bad.join(', ') : String(value)} (use auto ou uma lista de: ${ADAPTER_STACKS.join(', ')})`);
  }
  return [...new Set(list)];
}
