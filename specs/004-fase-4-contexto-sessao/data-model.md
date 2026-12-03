# Data model — Fase 4

## Dossiê (`.deviakit/dossiers/<slug>.md`)

Slug: `^[a-z0-9][a-z0-9._-]{0,63}$`, obtido por `slugifyDossier(nome)`: NFD sem acentos, minúsculas,
sequência de caracteres fora de `[a-z0-9._]` vira `-`, tira `-`/`.` das pontas, corta em 64. Vazio após
normalização é inválido. `..` nunca sobrevive (`.` isolado nas pontas é removido; `..` no meio é
colapsado para `-` — ver ACCEPT de T003).

Template criado por `dossierTemplate(slug)` (LF; comentários HTML marcam placeholders e são ignorados
pelo parser, então seção "vazia" não aparece no brief):

```markdown
# Dossiê: <slug>

<!-- Estado vivo da feature. Objetivo e requisitos ficam na spec do Spec Kit (link, não cópia). -->

## Spec
<!-- caminho da spec do Spec Kit, ex.: specs/004-fase-4-contexto-sessao/spec.md -->

## Tarefa atual
<!-- id e título da tarefa em tasks.md -->

## Próximo passo
<!-- uma ação concreta -->

## Pendências
<!-- bloqueios, dúvidas, itens adiados -->

## Decisões
<!-- decisão — porquê (data) -->

## Arquivos tocados
<!-- caminho — o que mudou -->

## Testes
<!-- testes criados/alterados e como rodar -->

## Premissas
<!-- premissa — como foi verificada -->
```

`parseDossier(text) → { title, sections: Map<nomeNormalizado, string[]> }`: seção = linhas após
`## <Nome>` até o próximo `## `; linhas dentro de `<!-- … -->` (inclusive multilinha) e linhas em branco
são descartadas; nome normalizado = minúsculas sem acento (`proximo passo`, `pendencias`,
`tarefa atual`, `spec`). `title` = texto após `# Dossiê: ` ou 1ª linha `# `.

## Ponteiro ativo

`.deviakit/active-dossier`: ver `contracts/active-dossier.md`. `readActiveDossier(root) → { slug,
file } | null` (null se ausente, vazio, slug inválido ou arquivo do dossiê inexistente).

## Marcador de grafo sujo

`.deviakit/state/graph-dirty`: ver `contracts/graph-dirty.md`.

## Config nova (`.deviakit/config.json`, default no código e no schema)

```json
{
  "dossier": { "versioned": false },
  "sessionBrief": { "enabled": true, "maxLines": 40, "compactDossierMaxLines": 120 }
}
```

`dossier.versioned` (boolean) controla só o bloco do `.gitignore`. `compactDossierMaxLines` (inteiro ≥ 1).

## Brief (saída de H6)

Ver `contracts/session-brief.md`. Estrutura interna: lista de blocos `{ priority, lines[] }`; o corte
por `maxLines` remove blocos de menor prioridade primeiro.

## Passo do init

```js
// cli/src/init/steps/<nome>.mjs
export const id = 'serena';      // [a-z0-9-]+, único
export const order = 30;         // inteiro; ver contracts/init-steps.md
export async function run(ctx) { /* → Outcome[] */ }
// Outcome = { level: 'ok'|'warn'|'fail', action: string, target: string, detail?: string }
```

`ctx` (criado pelo framework, T009): `{ root, flags: { dryRun, stack }, io, rep, manifest, kitRoot,
runner, stacks: string[], ignore: string[], suggestions: string[], config, shared: {} }`.
`stacks` é preenchido pelo passo `stacks` (order 10); `ignore` acumula linhas para o bloco do
`.gitignore`; `suggestions` acumula texto para o passo `suggest`.

## Install state (extensão)

`install-state.json` ganha `kitRoot: string` (caminho absoluto do kit; arquivo local em `~/.claude/`,
fora do repositório). `mergeState` mantém o valor mais recente.
