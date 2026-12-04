// Módulo de stack rust do testmap. Interface documentada em ./common.mjs.
// Projeto = diretório do Cargo.toml com testes. Sem coleta de cobertura: exigiria mudar o build do usuário
// (plugin/instrumentação), então cada teste entra com `source: "heuristic"` e um aviso.
import { MANIFESTS } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/rust.mjs';
import { createFileStack, heuristicOnlyCollect } from './file-stack.mjs';

export const id = 'rust';
const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;
export const collect = heuristicOnlyCollect(id);
export const toolVersions = () => ({});
