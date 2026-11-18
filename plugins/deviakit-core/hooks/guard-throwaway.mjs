#!/usr/bin/env node
// Pede confirmacao (ask) para a criacao de script descartavel fora de tests/ e do
// scratchpad. Porta do guard-throwaway-script.sh.
//
// Porque existe: a diretriz do CLAUDE.md diz que comportamento se prova com TESTE
// no projeto, nao com script manual. O modelo sabe a regra, mas no meio de um
// diagnostico escreve o script mesmo assim, porque e o proximo passo obvio. Uma
// regra em prosa depende da atencao dele; este hook nao.
//
// Nao pergunta: nada dentro de tests/, do scratchpad da sessao, de .claude/, e
// nenhum arquivo de codigo do projeto (so os seis sufixos de script abaixo).
// Decisao D3: mantem `ask` (comportamento atual), nao `deny`.
import { normPath } from './lib/paths.mjs';
import { runHook } from './lib/runtime.mjs';

const SCRIPT_EXT = /\.(mjs|cjs|js|py|sh|ps1)$/;
// Locais legitimos: suite de testes, scratchpad da sessao, config do Claude, e as
// pastas de ferramenta/script que o projeto ja mantem.
const OK_DIRS = /\/(tests|test|__tests__|scratchpad|tmp|\.claude|node_modules|scripts|tools|bin)\/|\/Temp\/claude\//;
// Arquivo de teste pelo nome tambem passa (ex.: foo.test.ts, test_foo.py).
const OK_NAMES = /\.test\.|\.spec\.|\/test_/;

const REASON =
  'Script fora de tests/. A diretriz do CLAUDE.md pede TESTE no projeto em vez de script descartavel: script roda uma vez e gasta token a cada iteracao; teste roda no CI e pega a regressao de quem vier depois. Se for mesmo verificacao manual que teste nao alcanca (servico externo real, comportamento visual, diagnostico exploratorio), use o scratchpad da sessao e converta o achado em teste antes de fechar.';

await runHook('guard-throwaway', (payload) => {
  const file = payload.tool_input?.file_path;
  if (!file) return { decision: 'allow' };
  const norm = normPath(file);
  if (!SCRIPT_EXT.test(norm)) return { decision: 'allow' };
  if (OK_DIRS.test(norm) || OK_NAMES.test(norm)) return { decision: 'allow' };
  return { decision: 'ask', reason: REASON };
}, { timeoutMs: 8000 });
