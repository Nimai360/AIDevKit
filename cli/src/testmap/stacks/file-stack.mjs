// Base dos módulos de stack por manifesto (python, go, rust, java, php, ruby). Interface em ./common.mjs.
// Projeto = diretório de um manifesto do stack que tenha testes; o teste pertence ao manifesto mais próximo
// (crate/módulo aninhado não é contado duas vezes). A convenção de arquivo de teste vem de
// `stackTestEntries` (hooks/lib/test-commands.mjs), a mesma que a seleção usa para testes novos.
import path from 'node:path';
import { stackTestEntries } from '../../../../plugins/aidevkit-core/hooks/lib/test-commands.mjs';
import { readText, toRel, walkFiles } from './common.mjs';

const matchesName = (name, manifests) => manifests.some((m) => (typeof m === 'string' ? m === name : m.test(name)));

// Manifesto mais representativo do diretório: a ordem de `manifests` é a prioridade.
function manifestIn(files, manifests) {
  for (const m of manifests) {
    const hit = files.find((f) => matchesName(path.basename(f), [m]));
    if (hit) return hit;
  }
  return null;
}

function manifestDirs(root, manifests) {
  const byDir = new Map();
  for (const file of walkFiles(root)) {
    if (!matchesName(path.basename(file), manifests)) continue;
    const dir = path.dirname(file);
    byDir.set(dir, [...(byDir.get(dir) ?? []), file]);
  }
  return byDir;
}

export function createFileStack({ id, manifests }) {
  // Testes sob `project.root` cujo manifesto mais próximo é o do próprio projeto.
  function discoverTests(project, root) {
    const top = path.resolve(root, project.root);
    const owners = manifestDirs(top, manifests);
    const ownerOf = (abs) => {
      let dir = path.dirname(abs);
      while (dir.length >= top.length) {
        if (owners.has(dir)) return dir;
        const up = path.dirname(dir);
        if (up === dir) break;
        dir = up;
      }
      return null;
    };
    const seen = new Map();
    for (const abs of walkFiles(top)) {
      if (ownerOf(abs) !== top) continue;
      const rel = toRel(root, abs);
      for (const entry of stackTestEntries(id, { rel, projectRoot: project.root, read: () => readText(abs) ?? '' })) {
        if (!seen.has(entry.id)) seen.set(entry.id, { id: entry.id, file: rel, files: [rel], filter: entry.filter });
      }
    }
    return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  function detect(root) {
    const projects = [];
    for (const [dir, files] of manifestDirs(root, manifests)) {
      const rel = toRel(root, dir) || '.';
      const project = {
        id: `${id}:${rel}`, stack: id, root: rel, manifest: toRel(root, manifestIn(files, manifests)), references: [], sourceRoots: [rel],
      };
      if (discoverTests(project, root).length > 0) projects.push(project);
    }
    return projects.sort((a, b) => a.id.localeCompare(b.id));
  }

  return { id, detect, discoverTests };
}

// Coleta para stacks sem cobertura sem mexer no build do usuário: todo teste vai para o heurístico.
export function heuristicOnlyCollect(id) {
  const warning = `cobertura de ${id} não suportada sem configurar o projeto; usando o heurístico`;
  return async ({ tests }) => new Map(tests.map((t) => [t.id, { covers: [], durationMs: 0, ok: false, warning }]));
}

// Primeira versão "x.y[.z]" de um texto, ou null.
export const versionIn = (text) => /(\d+\.\d+(?:\.\d+)?)/.exec(String(text ?? ''))?.[1] ?? null;
