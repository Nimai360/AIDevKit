// Módulo de stack java do testmap. Interface documentada em ./common.mjs.
// Projeto = diretório do pom.xml/build.gradle(.kts) com testes. Sem coleta de cobertura: exigiria mudar o build do usuário
// (plugin/instrumentação), então cada teste entra com `source: "heuristic"` e um aviso.
import { MANIFESTS } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/java.mjs';
import { createFileStack, heuristicOnlyCollect } from './file-stack.mjs';

export const id = 'java';
const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;
export const collect = heuristicOnlyCollect(id);
export const toolVersions = () => ({});
