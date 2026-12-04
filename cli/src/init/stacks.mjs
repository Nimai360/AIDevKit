import fs from 'node:fs';
import path from 'node:path';
import { UsageError } from '../install.mjs';

// Fonte única dos stacks: marcador de detecção e linguagem do Serena (`serena project create --language`).
// Todo stack aqui tem plugin `plugins/aidevkit-<stack>`; adapter de fronteiras (adapters/<stack>) é opcional.
export const STACKS = Object.freeze({
  dotnet: { serena: 'csharp', files: (n) => /\.(sln|slnx|csproj)$/.test(n) },
  ts: { serena: 'typescript', dirs: (names) => names.has('package.json') && names.has('tsconfig.json') },
  python: { serena: 'python', files: (n) => n === 'pyproject.toml' || n === 'setup.py' || n === 'Pipfile' || /^requirements.*\.txt$/.test(n) },
  go: { serena: 'go', files: (n) => n === 'go.mod' },
  rust: { serena: 'rust', files: (n) => n === 'Cargo.toml' },
  java: { serena: 'java', files: (n) => n === 'pom.xml' || n === 'build.gradle' || n === 'build.gradle.kts' },
  php: { serena: 'php', files: (n) => n === 'composer.json' },
  ruby: { serena: 'ruby', files: (n) => n === 'Gemfile' },
});
export const STACK_ORDER = Object.freeze(Object.keys(STACKS));
// Mantido por compatibilidade: stacks com plugin = todos.
export const ADAPTER_STACKS = STACK_ORDER;

const SKIP_DIRS = new Set([
  'node_modules', 'bin', 'obj', '.git', 'graphify-out', '.serena', '.aidevkit',
  'vendor', 'target', '.venv', 'venv', '__pycache__', 'build', 'dist', '.gradle',
]);

// Procura marcadores de stack até `maxDepth` níveis de diretório (raiz = 0).
export function detectStacks(root, { maxDepth = 3 } = {}) {
  const found = new Set();
  const evidence = {};
  const mark = (stack, where) => { found.add(stack); evidence[stack] ??= where; };

  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const names = new Set(entries.filter((e) => e.isFile()).map((e) => e.name));
    for (const [stack, def] of Object.entries(STACKS)) {
      if (def.dirs?.(names)) mark(stack, dir);
      if (def.files) for (const name of names) if (def.files(name)) mark(stack, path.join(dir, name));
    }
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  return { stacks: STACK_ORDER.filter((s) => found.has(s)), evidence };
}

// Linguagens do Serena para os stacks, sem repetição; stack desconhecido é ignorado.
export function serenaLanguages(stacks) {
  return [...new Set(stacks.map((s) => STACKS[s]?.serena).filter(Boolean))];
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
