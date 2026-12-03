# verify-gate (H10)

Hook `Stop` do plugin `deviakit-core`. Antes de o turno terminar, roda o verificador do stack
(typecheck + testes) sobre o que a IA alterou e, se falhar, devolve o erro para ela corrigir no mesmo turno.

## Fluxo

1. **H9 change-tracker** (PostToolUse `Edit|Write|MultiEdit`) acrescenta cada arquivo alterado a `~/.claude/deviakit/state/<session_id>.changed`.
2. No `Stop`, H10 lê as linhas ainda não verificadas (cursor em `<session_id>.verify.json`), agrupa por projeto/stack e roda, por grupo, typecheck e depois testes. Se o typecheck do grupo falha, os testes dele não rodam.
3. Resultado:
   - aprovado: avanço o cursor, zero a rodada;
   - falha: `decision: block` com `reason` de no máximo 30 linhas (só erros, sem ANSI); a IA corrige e tenta terminar de novo;
   - falha além de `maxRounds`: libera com aviso (`systemMessage`); as alterações continuam pendentes e o próximo turno re-verifica;
   - estouro de tempo: libera com aviso, não conta rodada.
4. Rodada: `stop_hook_active !== true` inicia cadeia nova (rodada 0); cada falha incrementa. Sem o campo, o contador persistido decide.
5. Marcador `.deviakit/state/graph-dirty` presente: apaga e dispara `graphify update .` em segundo plano (independe de `verifyGate.enabled`).
6. Cada execução com efeito grava em `hooks.log` (`~/.claude/deviakit/logs/`) uma linha com `outcome` (`pass|fail|giveup|timeout`) e `round`; a rotação (1 MiB) mantém `hooks.log.1`, e `deviakit metrics` lê os dois.

## Config (`verifyGate.*`, projeto > global > default)

| chave | default | efeito |
|---|---|---|
| `enabled` | `true` | `false` desliga o gate |
| `timeoutSec` | `180` | orçamento total do Stop, limitado a 570 (o hook declara 600 s) |
| `maxRounds` | `2` | falhas seguidas que bloqueiam antes de liberar com aviso |
| `commands` | `{}` | override por stack: `{ "<stack>": { "typecheck": [argv] \| null, "tests": [argv] \| null } }`; `null` desliga o passo; marcadores `{project}`, `{files}`, `{artifacts}` |

Formato inválido em `commands`: usa o passo default e loga o erro de config.

## Verificadores (resumo)

Módulos em `plugins/deviakit-core/hooks/lib/verifiers/` (`node`, `dotnet`), registrados em `index.mjs`. Cada um implementa `detect`, `typecheck`, `tests` e `failures`; o núcleo executa sem shell e sem conhecer o stack. Fallback de testes sem testmap (§8.2): Node usa `scripts.test` ou o runner local; .NET usa o projeto de teste que referencia o csproj. Contrato completo: `specs/003-fase-3-feedback-licao/contracts/verifier.md`.

## Limitações

- **Edição via shell não é rastreada**: H9 só vê `Edit`, `Write` e `MultiEdit`. `sed -i`, redirecionamento ou `git checkout` não entram na lista.
- **`CLAUDE_PLUGIN_ROOT` em marketplace remoto**: o comando `/deviakit-core:dk-metrics` chama `../../cli/bin/deviakit.mjs` a partir do plugin; vale só para marketplace local (plugin carregado no lugar). Em instalação por marketplace GitHub o plugin vai para o cache, o CLI não existe lá e o comando orienta rodar `node <clone>/cli/bin/deviakit.mjs metrics`.
- Solução .NET grande: o build é só do csproj afetado, mas pode chegar ao `timeoutSec`; use `enabled: false` por projeto se necessário.
- Restore NuGet exige rede; sem `dotnet` o verificador .NET é ignorado.
- Falha interna do hook: fail-open (libera e loga `decision: error`).
