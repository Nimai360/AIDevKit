// Módulo de stack ruby do testmap. Interface documentada em ./common.mjs.
// Projeto = diretório do Gemfile com testes. Sem coleta de cobertura: exigiria mudar o build do usuário
// (plugin/instrumentação), então cada teste entra com `source: "heuristic"` e um aviso.
import { MANIFESTS } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/ruby.mjs';
import { createFileStack, heuristicOnlyCollect } from './file-stack.mjs';

export const id = 'ruby';
const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;
export const collect = heuristicOnlyCollect(id);
export const toolVersions = () => ({});
