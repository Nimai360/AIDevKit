# Research — Fase 8 (guardrails, regras por caminho, skills ECC)

Conferido em 2026-12-03 no código do repo (Serena: `get_symbols_overview`/`find_symbol` em
`cli/src/install.mjs`, `cli/src/install/backup.mjs`, `plugins/deviakit-core/hooks/lib/guard-common.mjs`;
leitura de `runtime.mjs`, `home-sync.mjs`, `uninstall.mjs`, `state.mjs`, `hooks.json` e dos testes citados).
Clone do ECC conferido em `4adeee6732a12d1540f49a4d50a38ce8c97f9a53` (só leitura, nada executado).

## Origem (resumo do documento do usuário; o texto integral fica fora do repo)

- **R1 `lastHumanPrompt`/`warn`**: `warn` imprime `{"systemMessage":r,"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":r}}`
  e sai 0. `lastHumanPrompt` lê o JSONL do fim para o começo, pula linhas inválidas, aceita só
  `type==='user' && origin.kind==='human'`; `content` string → ela; array → partes `type:'text'` unidas por `\n`; outro → `''`.
- **R2 guard-config-protection** (comportamento a portar 1:1):
  - `SUPPRESSION_WORDS = /nowarn|pragma|suppress|supress|suprim|ts-ignore|ts-nocheck|ts-expect-error|eslint-disable|noqa|nullable|treatwarningsaserrors|analyzer/i`
  - `configStem(base)`: tira `.` inicial e extensão (`json|jsonc|js|cjs|mjs|ts|cts|mts|yml|yaml|props|targets`), mantém os 2
    primeiros segmentos por `.` (`tsconfig.json`→`tsconfig`; `.eslintrc.json`→`eslintrc`; `directory.build.props`→`directory.build`;
    `tsconfig.build.json`→`tsconfig.build` — o comentário de origem diz `tsconfig`, mas o código vence). Implementar exatamente a expressão de origem: `base.replace(/^\./,'').replace(/\.(json|jsonc|js|cjs|mjs|ts|cts|mts|yml|yaml|props|targets)$/,'').split('.').slice(0,2).join('.')`.
  - `CONFIG_FILES` (nome em minúsculas): `.editorconfig`, `.globalconfig`, `directory.build.(props|targets)`, `*.ruleset`,
    `stylecop.json`, `.eslintrc*`, `eslint.config.[cm]?[jt]s`, `.prettierrc*`, `prettier.config.[cm]?js`, `biome.json(c)`,
    `tsconfig*.json`, `.stylelintrc*`.
  - `PROJECT_FILE = /\.(csproj|vbproj|fsproj|props|targets)$/` com `PROJECT_SUPPRESSIONS` (`<NoWarn>`, `<WarningsNotAsErrors>`,
    `TreatWarningsAsErrors false`, `Nullable disable`, `RunAnalyzers false`, `EnableNETAnalyzers false`, `WarningLevel 0`, `AnalysisLevel none`).
  - Código (`isCodeFile`) com `CODE_SUPPRESSIONS` (`#pragma warning disable`, `[SuppressMessage(` com/sem `assembly:`, `eslint-disable`,
    `@ts-(ignore|nocheck|expect-error)`, `# noqa`, `# type: ignore`, `// ReSharper disable`, `// nolint`).
  - Fluxo: config existente → aviso salvo `prompt.includes(stem)`; config inexistente → allow. Projeto/código: conta supressões
    antes/depois (Edit/MultiEdit: trechos `old_string`/`new_string`; Write: arquivo atual × `content`); aumentou e prompt sem
    palavra de supressão → aviso.
  - Textos: `Edicao de config de lint/analyzer: <arquivo>.` / `A mudanca em <arquivo> adiciona supressao de aviso/lint/analyzer.` + HINT
    `Liberado (padrao do usuario), mas: se um check falhou, prefira corrigir o codigo a afrouxar a regra, e cite esta mudanca no relatorio final.`
- **R3 guard-git-no-verify**: `USER_AUTHORIZED = /no-verify|hookspath|pul(ar|e|a)\s+(o\s+|os\s+)?hooks?|skip\s+(the\s+)?hooks?|sem\s+(o\s+|os\s+)?hooks?/i`;
  `HOOK_SUBS = commit push merge rebase cherry-pick am revert pull`; `COMMIT_VALUE_FLAGS = m F C c t`; `stripQuoted`
  troca `"..."`/`'...'` por `""`; segmentos por `&&`, `||`, `;`, `|`, `\n`; pula opções globais (`-c`/`-C` consomem valor);
  `core.hookspath` em qualquer token após `git` → bypass. Mensagem: `Este comando pula os hooks do git (--no-verify, "commit -n" ou core.hooksPath). Liberado (padrao do usuario), mas: se o hook falhou, prefira corrigir a causa (lint, teste, formato) e rodar sem pular, e cite este bypass no relatorio final.`
- **R4 regras**: textos de `review-focus.md` e `rules/csharp/review-checklist.md` da origem (seções Falha silenciosa,
  Desenho de tipos; C#: Crítico segurança, Crítico erros que somem, Alto async/concorrência, Alto tipos/invariantes, Médio,
  Formato do achado). Copiar do documento de origem na implementação (T008), aplicando D5.
- **Casos de teste de origem**: config-protection 26 `test(...)`; git-no-verify 13 DENY + 10 ALLOW + 7 avulsos. Helper
  `writeTranscript(dir, prompt)` (string | array | `{human, injected}`; injetado = tool_result, isMeta e task-notification).

## Decisões

### D1 — `warn` como decisão do `runHook`, não `process.stdout.write` direto
- Decisão: `guard-common.mjs` exporta `warn(reason)` que **devolve** `{ decision: 'warn', reason }`; `runtime.mjs` ganha o ramo
  `warn` que grava `{ systemMessage: reason, hookSpecificOutput: { hookEventName: event ?? 'PreToolUse', additionalContext: reason } }`
  e registra `decision:'warn'` em `hooks.log`.
- Por quê: todos os guards do kit retornam decisão para `runHook` (fail-open, watchdog, log). Escrever e sair dentro do guard
  pularia o log e o watchdog. `context` atual não emite `systemMessage`; `allow`+`message` não emite `additionalContext`.
- Alternativa descartada: reusar `context` com campo extra (muda contrato de H8/H11).
- Arquivos compartilhados: `runtime.mjs` (+1 ramo) e `runtime.test.mjs` (+casos). Nenhuma assinatura existente muda.

### D2 — `lastHumanPrompt` em `guard-common.mjs`, preguiçoso
- Decisão: função síncrona, exportada; os hooks só a chamam quando já iam avisar (como na origem), então o custo de ler o
  transcript inteiro só existe no caminho raro. Sem limite de tamanho nesta fase.
- Alternativa descartada: ler só a cauda (o último prompt humano pode estar antes de centenas de tool_results).

### D3 — Hooks ESM no plugin, nomes `guard-config-protection.mjs` e `guard-git-no-verify.mjs`
- `runHook('guard-config-protection', handler, { timeoutMs: 8000 })`; payload inválido → `runHook` já faz fail-open (sem saída).
- Registro em `hooks.json` (PreToolUse, `timeout: 10`), **ao fim** da lista PreToolUse, na ordem: `Edit|MultiEdit|Write` →
  config-protection; `Bash|PowerShell` → git-no-verify. `plugin-manifest.test.mjs` ganha as 2 entradas no `expected`.
- Helper de teste `writeTranscript` em `plugins/deviakit-core/hooks/lib/test-transcript.mjs` (não é hook; usado pelos testes).
- Testes spawnam com `DEVIAKIT_HOME` temporário (padrão de `guard-throwaway.test.mjs`) e caminhos `Acme`.

### D4 — Regras em `home/rules/deviakit/`, copiadas pelo `syncHome` existente
- `syncHome` já copia toda a árvore `home/` para `~/.claude/` (exceto `settings.fragment.json`), com `fs.mkdirSync(recursive)` +
  `writeAtomic` no caminho `~/.claude/rules/deviakit/<f>`; através de junction/symlink isso grava na pasta-alvo e não toca o link.
  Conflito (usuário editou) usa o mecanismo de `sync-state.json` existente. **Sem mudança em `home-sync.mjs`**; só testes novos.
- Link quebrado (`rules` aponta para pasta inexistente): `mkdirSync` lança; decisão: `applyHome` não muda — o erro sobe como nos
  demais arquivos. Teste só documenta o caso válido (link para pasta existente). Registrado como risco no quickstart.

### D5 — Generalização do checklist C#
- Remover "para o legado daqui"; a linha de atribuição vira `Adaptado do csharp-reviewer do ECC (affaan-m/ECC@4adeee67, MIT).`
- A nota de legado: "`TargetFrameworkVersion v4.x` / `packages.config` = .NET Framework legado: siga o estilo do projeto
  (`.ai-style-rules.md` se existir; senão rode a skill `inherit-legacy-style`)". Mantém a lista do que não introduzir.
- `review-focus.md`: "Para C#, veja `csharp-review.md`" (mesma pasta).

### D6 — Uninstall de `rules/deviakit` via backup (item `rules/deviakit` em `ITEMS`)
- Fato: `uninstall` só restaura `ITEMS = ['CLAUDE.md','RTK.md','settings.json','output-styles','statusline']` do backup
  (`snapshot`/`restoreBackup`); `missing` → `rmSync`. Hoje `rules/` nunca seria removido.
- Decisão: acrescentar `'rules/deviakit'` a `ITEMS` (caminho de 2 segmentos; `path.join(claude, 'rules/deviakit')` atravessa o link).
  - Existia antes do install → é copiado e restaurado (`restoreItem` com destino-diretório real).
  - Não existia → vai para `missing` → `rmSync` remove a pasta pelo caminho do link; o link `rules` fica.
  - `snapshot` grava `manifest.rulesDirCreated = true` quando `~/.claude/rules` não existia (lstat ENOENT); `restoreBackup`,
    depois de remover `rules/deviakit`, remove `~/.claude/rules` **só** se `rulesDirCreated`, não for link e estiver vazio.
  - Backup legado (manifest sem `rules/deviakit` em `existed` nem `missing`): `restoreBackup` trata como `missing` (pasta do kit).
    A validação `ITEMS.includes(rel)` continua valendo.
- Alternativa descartada: `'rules'` inteiro em `ITEMS` (restore trocaria o conteúdo da pasta-alvo compartilhada inteira,
  apagando regras do usuário criadas depois do install).
- Arquivos: `cli/src/install/backup.mjs` (constante + 2 trechos), `cli/test/install/backup.test.mjs` (casos), `cli/test/install/e2e.test.mjs`
  (o teste "arvore identica a original" continua verde; caso novo com link).

### D7 — Skills ECC: cópia com ajuste mínimo
- Fonte: `skills/<nome>/SKILL.md` do clone fixado (todas só têm `SKILL.md`). Destino: core (4) e `plugins/deviakit-dotnet/skills/windows-desktop-e2e/`.
- Atribuição: em `metadata` do frontmatter trocar `origin: ECC|community` por `origin: affaan-m/ECC@4adeee67` + `license: MIT (ver LICENSE-ECC)`,
  e rodapé `---\nOrigem: affaan-m/ECC@4adeee67 (MIT, Copyright (c) 2026 Affaan Mustafa). Cópia com ajustes mínimos; não é autoria do DevIAKit.`
- Ajustes observados no clone: `loop-design-check` tem gatilhos em chinês na description e 3 menções a `autonomous-loops` (skill
  ausente no kit) → remover a frase CJK e reescrever as menções como texto sem link ("loops autônomos"). As demais: sem CJK
  nem link para skill ausente (verificado com node: 0 linhas CJK fora de loop-design-check). `config-gc` cita `skills/dead-skill`
  só como exemplo: manter.
- `deviakit-dotnet` hoje não tem `skills/`: Claude Code descobre `skills/` na raiz do plugin sem mudar `plugin.json`.
  `claude plugin validate` (teste existente, skip sem `claude`) cobre a validade.
- Hygiene: `LICENSE-ECC` não tem e-mail; skills sem `C:\Users`/home Unix/e-mail (conferir no teste novo e no `repo-hygiene`).

### D8 — CLAUDE.md: âncoras da migração preservadas
- `claude-md-migration.test.mjs` exige as âncoras `mature, maintained library`, `add no dependency whose cost exceeds` e
  `inspect the diff, run the smallest` em `home/CLAUDE.md`. As novas linhas mantêm essas expressões literalmente.
- Medida atual: 84 linhas / 4337 bytes; orçamento folgado (+~6 linhas, +~700 bytes).
- As regras novas entram em `docs/components/claude-md-migration.md` seção "Novas regras (sem origem no original)".

### D9 — Sem config nova
- Nenhuma chave em `DEFAULTS`/schema. Desligar os avisos = desabilitar o plugin. (Constituição VII: YAGNI.)
