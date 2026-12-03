# Data model — Fase 8

## GuardDecision (retorno do handler de `runHook`)

| decision | campos | saída stdout | log |
|---|---|---|---|
| `allow` | — | nada | só se `log` |
| `warn` (novo) | `reason: string` | ver [contracts/hook-warn-output.md](contracts/hook-warn-output.md) | `{decision:'warn', reason}` |

Os hooks desta fase MUST devolver só `allow` ou `warn`.

## Transcript (entrada de `lastHumanPrompt`)

JSONL; cada linha um objeto. Conta como humano: `type === 'user'` **e** `origin.kind === 'human'`.
`message.content`: string → texto; array → `parts.filter(p => p.type === 'text').map(p => p.text).join('\n')`; outro → `''`.
Não contam: `isMeta: true` sem origin humano, `content` com `tool_result`, `origin.kind === 'task-notification'`.

## Regra por caminho (`home/rules/deviakit/*.md`)

```markdown
---
paths:
  - "**/*.cs"
---
# título
...
```

| arquivo | paths |
|---|---|
| `review-focus.md` | `**/*.ts`, `**/*.tsx`, `**/*.js`, `**/*.jsx`, `**/*.mjs`, `**/*.py` |
| `csharp-review.md` | `**/*.cs` |

## Backup manifest (acréscimos, D6)

- `existed`/`missing` podem conter `rules/deviakit` (novo item em `ITEMS`).
- `rulesDirCreated: boolean` — `true` quando `~/.claude/rules` não existia no snapshot.
- Manifest sem `rules/deviakit` em nenhuma lista (backup legado) → tratado como `missing`.

## Skill ECC (pasta)

```
<plugin>/skills/<nome>/
├── SKILL.md      # frontmatter name/description; metadata.origin: affaan-m/ECC@4adeee67; rodapé de origem
└── LICENSE-ECC   # byte-idêntico ao LICENSE do ECC @4adeee67
```
