// Módulo de stack php do testmap. Interface documentada em ./common.mjs.
// Projeto = diretório do composer.json com testes. Sem coleta de cobertura: exigiria mudar o build do usuário
// (plugin/instrumentação), então cada teste entra com `source: "heuristic"` e um aviso.
import { MANIFESTS } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/php.mjs';
import { createFileStack, heuristicOnlyCollect } from './file-stack.mjs';

export const id = 'php';
const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;
export const collect = heuristicOnlyCollect(id);
export const toolVersions = () => ({});
