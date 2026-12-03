# DevIAKit Fases 0 e 1 — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `deviakit metrics` com baseline (Fase 0) e esqueleto portátil instalável — manifest, install/sync/uninstall/doctor, merge de settings, plugin `deviakit-core` com H1–H5, skills e llm-bridge migrados (Fase 1).

**Architecture:** Toda a lógica vive no CLI Node (`cli/`); `install.ps1`/`install.sh` são bootstraps finos que checam Node e chamam `node cli/bin/deviakit.mjs install`. O plugin `deviakit-core` é autocontido (o Claude Code o copia para `~/.claude/plugins/cache/...`), então config e runtime de hook ficam em `plugins/deviakit-core/hooks/lib/` e o CLI importa de lá — nunca o contrário. Toda chamada a processo externo (`claude`, `rtk`, `uv`...) passa por um runner injetável, para os testes rodarem com `claude` falso e HOME temporário.

**Tech Stack:** Node ≥ 20, ESM, zero dependências npm em runtime (`node:test`, `node:util.parseArgs`, `node:crypto`); GitHub Actions; gitleaks.

**Spec:** `docs/specs/2026-11-17-deviakit-design.md` (§4, §5, §7.1 H1–H5, §7.5, §7.6, §9, §10, §11 Fases 0–1, §13 Q5/Q7/Q9/Q10).

## Global Constraints

- Node `>=20`, ESM, **sem dependências npm** em hooks e CLI (só stdlib). Testes: `node --test`.
- Hooks: entrada por stdin, saída pelo protocolo (`hookSpecificOutput.permissionDecision`), **fail-open** em binário ausente / JSON inválido / timeout / exceção, com linha em `~/.claude/deviakit/logs/hooks.log` (rotação em 1 MB = 1048576 bytes).
- Timeout próprio do hook < timeout declarado no `hooks.json` (declarado: 10 s; próprio: 8 s).
- Latência p95 dos hooks Pre/Post ≤ 300 ms.
- Config: `.deviakit/config.json` (projeto) > `~/.claude/deviakit/config.json` (global) > defaults no código. Defaults: `readLargeCodeLines: 300`, `maxReadBytes: 262144`, `binaryExtensions: [".bin",".docx",".xlsx",".pdf",".zip",".exe",".dll"]`, `syncedPaths: []`, `lessonNudge.correctionPatterns: ["não é isso","errado","de novo","não funcionou","wrong","broke"]`.
- `home/` é **copiado**, nunca symlink.
- Backup em `~/.claude/backups/deviakit-<timestamp>/` antes de qualquer escrita.
- `install` 2× → `settings.json` byte-idêntico; `uninstall` → original byte-idêntico.
- Kit grava em `settings.json` só chaves de `settings.fragment.json` + marcador `"_deviakit": { "version", "owned" }`. Nunca toca hooks alheios (curl localhost, `_launch`).
- Nenhum valor de segredo em manifest, config, log ou saída de `doctor` (só presença).
- Repo público: exemplos com `Acme.*`; sem caminho absoluto de usuário (perfil de usuário Windows, `/home/`) nem e-mail.
- Versões fixadas (verificadas nesta máquina em 2026-11-17): rtk `0.42.3`, uv `0.11.21`, graphifyy `0.9.63`, serena-agent `1.6.2.dev0`, codex-cli `0.149.1`, Claude Code `>=2.1.278`, Node local `22.13.0`.
- `doctor`: ≤ 40 linhas; `--json`. `metrics`: transcripts locais, nada sai da máquina.

## Review Focus

1. **`settings.json` inválido, com BOM ou CRLF** → install aborta antes de escrever; com BOM/CRLF válido, preserva BOM e EOL (byte-idêntico). Teste em Task 12.
2. **HOME com espaço e separador `\`** (`C:\Users\Acme User\`) em payload de hook e no instalador → hooks casam caminhos normalizados; install funciona. Testes em Tasks 7, 9 e 16.
3. **Transcript sendo escrito (última linha truncada) ou linha não-JSON** → linha ignorada e contada em `skippedLines`, sem crash. Teste em Task 1.
4. **`claude` ausente ou não logado** → passo de plugins vira ✗ no relatório, o resto do install completa, exit code ≠ 0 só no fim. Teste em Task 15.
5. **`uninstall` sem backup** ou **`install` interrompido no meio** → uninstall sem backup sai com mensagem e não altera nada; escrita de arquivo é atômica (tmp + rename), então não há `settings.json` meio escrito. Testes em Tasks 12 e 16.

## Decisões tomadas neste plano (lacunas da spec)

Ver o resumo entregue junto com o plano. Cada uma é aplicada na task indicada:

- D1 (T1): dedupe de uso por `message.id + ":" + requestId` — o transcript grava 1 linha por bloco de conteúdo (medido: 497 linhas `assistant`, 266 ids únicos). Inclui `*/subagents/*.jsonl`.
- D2 (T6): `.serena-off` sai do diretório do hook (cache do plugin é sobrescrito no update) para `~/.claude/deviakit/serena-off`; caminho legado `~/.claude/hooks/.serena-off` continua aceito.
- D3 (T8): H5 mantém `permissionDecision: "ask"` (comportamento atual), não `deny` como a tabela §7.1 diz — Fase 1 é migração sem mudança de comportamento.
- D4 (T9): ordem "H12 → H3 → H1" não é garantível: o Claude Code roda hooks que casam em paralelo; `deny` de qualquer um prevalece. Ordem é irrelevante para a correção.
- D5 (T10): llm-bridge vai para `plugins/deviakit-core/mcp-servers/llm-bridge/`, não para `mcp-servers/` na raiz: plugin instalado é copiado para o cache e `${CLAUDE_PLUGIN_ROOT}/../../` não existe lá.
- D6 (T11): remoção de hooks legados por **tabela explícita** `legacyHooks` no manifest; "comando idêntico" nunca casaria (`node "$HOME/.claude/hooks/x.js"` ≠ `node ${CLAUDE_PLUGIN_ROOT}/hooks/x.mjs`).
- D7 (T11): `settings.fragment.json` da Fase 1 = `{}` (só o marcador). `model`, `theme`, `effortLevel` são preferência pessoal, não do kit público. `statusLine`/`outputStyle` entram na Fase 2.
- D8 (T11): manifest ganha `retire: ["prompt-caching@ercan-ermis"]` → `claude plugin disable` (reversível), não uninstall.
- D9 (T15): skills migradas: originais em `~/.claude/skills/<nome>/` são movidas para o backup (senão aparecem duplicadas: `codex-collaboration` e `deviakit-core:codex-collaboration`).
- D10 (T15): `llm-bridge` user-scope em `~/.claude.json` só é removido se `GEMINI_API_KEY` existir no ambiente do processo; hoje a chave está inline no `env` dessa entrada, e removê-la quebraria o MCP. `doctor` acusa a duplicata até lá.
- D11 (T16): uninstall = `claude plugin uninstall`/`marketplace remove` do que o kit instalou (registrado em `~/.claude/deviakit/install-state.json`), **depois** restaura bytes do backup. Arquivos legados em `~/.claude/hooks/` ficam onde estão (inertes sem a entrada no settings).
- D12 (T17): `doctor` na Fase 1 reporta orçamento do CLAUDE.md como `⚠` (não `✗`): o CLAUDE.md enxuto é Fase 2; o aceite "doctor todo ✓" da Fase 1 considera `⚠` aprovado.
- D13 (T5): baseline usa sessões já existentes em `~/.claude/projects` (124 transcripts na máquina) via `--since`, não exige esperar 5 sessões novas.

---

## Fase 0 — Medição

### Task 1: Scaffold do CLI + leitor de transcripts

**Files:**
- Create: `package.json`, `.gitignore`, `cli/bin/deviakit.mjs`, `cli/src/metrics/transcripts.mjs`
- Test: `cli/test/metrics/transcripts.test.mjs`, `cli/test/fixtures/transcripts/` (projeto `c--Acme-App` com `s1.jsonl` e `s1/subagents/agent-x.jsonl`)

**Interfaces:**
- Produces:
  - `listTranscripts(projectsDir: string, opts?: { since?: Date, project?: string }) -> string[]` (inclui `subagents/`, filtra por mtime ≥ since e por nome de pasta contendo `project` normalizado)
  - `parseTranscript(file: string) -> Session` onde `Session = { sessionId, project, isSubagent, skippedLines, usage: Usage[], events: Event[] }`; `Usage = { key, model, ts, input, output, cacheRead, cacheWrite }`; `Event = { kind: 'prompt'|'tool_use'|'tool_result', ts, toolName?, toolUseId?, input?, text?, bytes? }`
  - `cli/bin/deviakit.mjs`: dispatcher `deviakit <cmd> [...]` → `import('../src/<cmd>.mjs').then(m => m.main(argv))`; comando desconhecido → exit 2 com lista.
  - `package.json`: `"type": "module"`, `"engines": { "node": ">=20" }`, `"bin": { "deviakit": "cli/bin/deviakit.mjs" }`, `"scripts": { "test": "node --test" }`, sem `dependencies`.

- [ ] **Step 1: Montar fixture.** Copie a forma (não o conteúdo) de um transcript real: 3 linhas `assistant` com o mesmo `message.id`/`requestId` e `usage {input_tokens:2, cache_creation_input_tokens:100, cache_read_input_tokens:1000, output_tokens:50}`; 1 segunda mensagem com `{10, 0, 2000, 20}`; 1 linha `user` prompt string; 1 `user` com `tool_result`; 1 linha truncada no fim; tipos irrelevantes (`attachment`, `queue-operation`). Subagente: 1 mensagem `{1, 0, 500, 5}`.
- [ ] **Step 2: Testes que falham**

```js
test('dedupe por message.id+requestId', () => {
  const s = parseTranscript(F('c--Acme-App/s1.jsonl'));
  assert.equal(s.usage.length, 2);
  assert.deepEqual(sum(s.usage), { input: 12, output: 70, cacheRead: 3000, cacheWrite: 100 });
});
test('linha truncada é ignorada e contada', () => assert.equal(parseTranscript(F('c--Acme-App/s1.jsonl')).skippedLines, 1));
test('lista inclui subagentes', () => assert.equal(listTranscripts(ROOT).length, 2));
test('prompt vs tool_result', () => { const k = parseTranscript(F('c--Acme-App/s1.jsonl')).events.map(e => e.kind); assert.ok(k.includes('prompt') && k.includes('tool_result')); });
```

- [ ] **Step 3:** `node --test cli/test/metrics/` → FAIL (módulo inexistente).
- [ ] **Step 4: Implementar.** Prompt = `type:"user"` com `message.content` string, ou array sem bloco `tool_result`, e `isMeta !== true`. `bytes` de `tool_result` = `Buffer.byteLength` do texto concatenado.
- [ ] **Step 5:** `node --test cli/test/metrics/` → PASS.
- [ ] **Step 6:** `git add package.json .gitignore cli && git commit -m "feat(metrics): leitor de transcripts com dedupe"`

### Task 2: Agregações de métricas

**Files:**
- Create: `cli/src/metrics/aggregate.mjs`
- Test: `cli/test/metrics/aggregate.test.mjs` (fixture `c--Acme-App/s2.jsonl`)

**Interfaces:**
- Consumes: `Session` (Task 1).
- Produces: `aggregate(sessions: Session[], opts: { correctionPatterns: string[], hookLog?: string, groupBy: 'session'|'project'|'day' }) -> Report` com `Report = { totals: { input, output, cacheRead, cacheWrite, cacheHitRate }, toolCalls: Record<string, number>, largeReadsNoOffset: number, bashBytes: number, guardBlocks: number|null, rework: { corrections, promptsAfterEdit, rate }, verifyRounds: null, groups: Array<{ key, ...totals }>, skippedLines }`.

- [ ] **Step 1: Fixture `s2.jsonl`:** `Read` sem `offset` com `tool_result` de 400 linhas; `Read` com `offset`; `Read` sem offset de 100 linhas; `Bash` com resultado de 1234 bytes; prompt "errado" **antes** de qualquer edição; `Edit`; prompt "isso está errado de novo"; prompt "ok, segue".
- [ ] **Step 2: Testes**

```js
test('cacheHitRate = cacheRead/(input+cacheRead)', () => assert.equal(r.totals.cacheHitRate, 3000 / 3012));
test('Read > 300 linhas sem offset conta 1', () => assert.equal(r.largeReadsNoOffset, 1));
test('bytes de Bash', () => assert.equal(r.bashBytes, 1234));
test('retrabalho só após edição', () => assert.deepEqual(r.rework, { corrections: 1, promptsAfterEdit: 2, rate: 0.5 }));
test('sem hooks.log → guardBlocks null', () => assert.equal(aggregate([s], { ...o, hookLog: undefined }).guardBlocks, null));
test('hooks.log conta decision=deny', () => assert.equal(aggregate([s], { ...o, hookLog: F('hooks.log') }).guardBlocks, 2));
```

- [ ] **Step 3:** rodar → FAIL. **Step 4:** implementar. Casamento de padrão: `toLowerCase().includes(p)`. Formato do `hooks.log` (definido aqui, produzido na Task 6): JSONL `{ "ts", "hook", "event", "decision": "allow"|"deny"|"ask"|"error", "reason"? }`. **Step 5:** PASS. **Step 6:** commit `feat(metrics): agregações`.

### Task 3: Comando `deviakit metrics` + baseline

**Files:**
- Create: `cli/src/metrics.mjs`, `cli/src/metrics/format.mjs`
- Test: `cli/test/metrics/cli.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `main(argv: string[]) -> Promise<number>`; flags `--since <Nd|Nh|ISO>` (default `7d`), `--project <path>`, `--json`, `--baseline`, `--home <dir>` (default `os.homedir()`, só para teste). Baseline em `<home>/.claude/deviakit/baseline.json` = `{ createdAt, since, report }`. Com baseline existente, texto mostra delta `cacheHitRate`, `rework.rate`, `largeReadsNoOffset`, tokens/sessão.

- [ ] **Step 1: Testes** (HOME temporário com a fixture copiada para `.claude/projects`):

```js
test('--json bate com aggregate', async () => assert.deepEqual(JSON.parse(await run(['--json','--since','3650d'])).totals, expectedTotals));
test('--baseline grava arquivo', async () => { await run(['--baseline','--since','3650d']); assert.ok(existsSync(join(home,'.claude/deviakit/baseline.json'))); });
test('texto ≤ 40 linhas e mostra delta', async () => { const out = await run(['--since','3650d']); assert.ok(out.split('\n').length <= 40); assert.match(out, /Δ/); });
test('--since inválido → exit 2', async () => assert.equal(await code(['--since','x']), 2));
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(metrics): comando metrics e baseline`.

### Task 4: Conferência contra ccusage (manual — serviço externo)

- [ ] **Step 1:** `npm view ccusage version` → fixe a versão (`<pin>`) no manifest da Task 11 (`tools[].name = "ccusage"`).
- [ ] **Step 2:** `npx -y ccusage@<pin> daily --json --since <AAAAMMDD>` e `node cli/bin/deviakit.mjs metrics --json --since <mesma data>`.
- [ ] **Step 3:** Compare `input`, `output`, `cacheRead`, `cacheWrite`. Aceite: diferença ≤ 2% em cada. Se > 2%: hipótese escrita primeiro (ex.: "ccusage não deduplica subagente → diferença some ao excluir `subagents/`"), depois converta a causa num caso de fixture da Task 1.
- [ ] **Step 4:** Registre números e versão em `docs/components/metrics.md` e commit `docs(metrics): conferência com ccusage`.

### Task 5: Baseline real

- [ ] **Step 1:** `node cli/bin/deviakit.mjs metrics --since 30d` — confira que há ≥ 5 sessões não-subagente (D13).
- [ ] **Step 2:** `node cli/bin/deviakit.mjs metrics --baseline --since 30d` → `~/.claude/deviakit/baseline.json` existe.
- [ ] **Step 3:** Aceite da Fase 0: baseline gravado + Task 4 ≤ 2%. Sem commit (arquivo local).

---

## Fase 1 — Esqueleto portátil

### Task 6: Runtime de hook + config

**Files:**
- Create: `plugins/deviakit-core/hooks/lib/runtime.mjs`, `plugins/deviakit-core/hooks/lib/config.mjs`, `plugins/deviakit-core/hooks/lib/paths.mjs`, `cli/schema/config.schema.json`
- Test: `plugins/deviakit-core/hooks/lib/runtime.test.mjs`, `plugins/deviakit-core/hooks/lib/config.test.mjs`

**Interfaces:**
- Produces:
  - `paths.mjs`: `kitHome(home = os.homedir()) -> <home>/.claude/deviakit`; `normPath(p: string) -> string` (`\`→`/`, minúsculas no drive, sem `/` final).
  - `config.mjs`: `DEFAULTS` (valores de Global Constraints + `impactBrief`, `verifyGate`, `sessionBrief`, `boundaries` de §9); `loadConfig({ cwd, home }) -> { config, errors: string[] }` — merge profundo projeto > global > defaults; arrays substituem; valor de tipo errado é descartado com erro e cai no default.
  - `runtime.mjs`: `runHook(name: string, handler: (payload, ctx) => Decision|Promise<Decision>, opts?: { timeoutMs = 8000 })` onde `Decision = { decision: 'allow' } | { decision: 'deny'|'ask', reason: string } | { decision: 'context', text: string }`; escreve no stdout o JSON do protocolo (`allow` → nada); sempre `exit 0`; loga JSONL em `kitHome()/logs/hooks.log`, rotaciona para `hooks.log.1` ao passar de 1048576 bytes. `ctx = { config, home, cwd: payload.cwd }`. Env `DEVIAKIT_HOME` sobrescreve `home` (testes).

- [ ] **Step 1: Testes**

```js
test('JSON inválido → allow (stdout vazio) + log error', ...);
test('handler lança → allow + log error', ...);
test('handler excede timeoutMs → allow', ...);           // timeoutMs: 50, handler dorme 200
test('deny → permissionDecision deny com reason', ...);
test('log > 1 MB rotaciona', ...);
test('projeto sobrescreve global; global sobrescreve default', ...);
test('readLargeCodeLines:"x" → default 300 + 1 erro', ...);
test('chaves do schema == chaves de DEFAULTS', ...);    // mantém schema e código em sincronia
test('normPath("C:\\Users\\Acme User\\x\\") === "c:/Users/Acme User/x"', ...);
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(core): runtime de hook fail-open e config`.

### Task 7: H2 guard-grep-symbol e H3 guard-shell-grep (migração)

**Files:**
- Create: `plugins/deviakit-core/hooks/lib/guard-common.mjs`, `plugins/deviakit-core/hooks/guard-grep-symbol.mjs`, `plugins/deviakit-core/hooks/guard-shell-grep.mjs`
- Test: `plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs`, `plugins/deviakit-core/hooks/guard-shell-grep.test.mjs`, `plugins/deviakit-core/hooks/fixtures/`
- Fonte: `~/.claude/hooks/guard-common.js`, `guard-grep-serena.js`, `guard-shell-grep-serena.js` e seus `.test.js`

**Interfaces:**
- Consumes: `runHook`, `kitHome`, `normPath` (Task 6).
- Produces: `guard-common.mjs` exporta o mesmo conjunto do original (`CODE_EXT, CODE_TYPE, isCodeFile, extsOf, hasGraph, looksLikeSymbol, serenaReason`) + `serenaOff(home) -> boolean` (D2: `kitHome()/serena-off` **ou** `<home>/.claude/hooks/.serena-off`). `allow/deny/readPayload` somem (substituídos por `runHook`).

- [ ] **Step 1:** Porte os `.test.js` para `.test.mjs` **sem mudar nenhuma asserção** de allow/deny; troque só o import, o caminho do hook e o marcador (`DEVIAKIT_HOME` temporário). Payloads dos testes viram arquivos em `fixtures/` (§7.1).
- [ ] **Step 2: Testes novos:** `serena-off em kitHome libera`; `marcador legado libera`; `file_path com "C:\\Users\\Acme User\\src\\Foo.cs" é código`; `JSON inválido → allow`.
- [ ] **Step 3:** FAIL. **Step 4:** porte CJS→ESM, lógica idêntica. **Step 5:** `node --test plugins/deviakit-core/hooks/` → PASS. Rode também os testes antigos contra os originais (`node --test ~/.claude/hooks/`) para provar que a suíte portada e a original concordam nos mesmos casos.
- [ ] **Step 6:** commit `feat(core): migra H2 e H3`.

### Task 8: H4 guard-read (migração + ampliação) e H5 guard-throwaway (porte)

**Files:**
- Create: `plugins/deviakit-core/hooks/guard-read.mjs`, `plugins/deviakit-core/hooks/guard-throwaway.mjs`
- Test: `plugins/deviakit-core/hooks/guard-read.test.mjs`, `plugins/deviakit-core/hooks/guard-throwaway.test.mjs`
- Fonte: `~/.claude/hooks/guard-read-large-code.js(+test)`, `guard-throwaway-script.sh`

**Interfaces:**
- Consumes: Tasks 6–7.
- Produces: dois hooks PreToolUse executáveis.

- [ ] **Step 1: H4 (a)** — porte o teste antigo sem mudar asserções; `readLargeCodeLines` vem do config.
- [ ] **Step 2: H4 (b), testes novos:**

```js
test('.docx sem pages → deny citando o motivo', ...);
test('.pdf com pages → allow', ...);
test('imagem .png > 1 MB → deny; .png 10 KB → allow', ...);
test('arquivo texto > maxReadBytes sem offset/limit → deny', ...);
test('mesmo arquivo com offset → allow', ...);
test('binaryExtensions do config do projeto substitui o default', ...);
test('arquivo inexistente → allow (o Read reporta o erro)', ...);
```

- [ ] **Step 3: H5, testes** (um por regra do `.sh`, decisão `ask` — D3): `.md` → allow; `scripts/x.py` → allow; `tests/`, `test/`, `__tests__/`, `*.test.*`, `*.spec.*`, `test_*` → allow; `scratchpad/`, `Temp/claude/`, `tmp/`, `.claude/`, `node_modules/`, `tools/`, `bin/` → allow; `src/check.py` → `ask` com a mensagem original; caminho com `\` → normalizado.
- [ ] **Step 4:** FAIL. **Step 5:** implementar. Exceção "pedido explícito do usuário" de §7.1 = parâmetro `pages` (PDF) ou `offset`/`limit`; não há outro sinal no payload. **Step 6:** PASS. **Step 7:** commit `feat(core): migra H4 (ampliado) e porta H5`.

### Task 9: H1 rtk-rewrite + manifesto do plugin + marketplace

**Files:**
- Create: `plugins/deviakit-core/hooks/rtk-rewrite.mjs`, `plugins/deviakit-core/hooks/hooks.json`, `plugins/deviakit-core/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`
- Test: `plugins/deviakit-core/hooks/rtk-rewrite.test.mjs`, `cli/test/plugin-manifest.test.mjs`

**Interfaces:**
- Produces:
  - `rtk-rewrite.mjs`: repassa stdin para `rtk hook claude` e devolve o stdout dele; `rtk` ausente (ENOENT) → saída vazia; binário via env `DEVIAKIT_RTK_BIN` (teste) ou `rtk`.
  - `hooks.json`: PreToolUse `Bash` → rtk-rewrite; `Bash|PowerShell` → guard-shell-grep; `Grep` → guard-grep-symbol; `Read` → guard-read; `Write` → guard-throwaway. Comando: `node "${CLAUDE_PLUGIN_ROOT}/hooks/<arquivo>.mjs"`, `timeout: 10`.
  - `marketplace.json`: `name: "deviakit"`, plugin `deviakit-core` com `source: "./plugins/deviakit-core"`.

- [ ] **Step 1: Testes:** rtk falso (script node que ecoa um `updatedInput`) → stdout repassado; `DEVIAKIT_RTK_BIN` inexistente → stdout vazio, exit 0; todo arquivo citado em `hooks.json` existe; todo matcher do `hooks.json` é um dos 4 acima; payload com `C:\\Users\\Acme User` não quebra.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS e `claude plugin validate plugins/deviakit-core` e `claude plugin validate .` sem erro.
- [ ] **Step 5:** Medir latência: rode cada hook 50× com fixture e anote p95 em `docs/components/hooks.md`; aceite ≤ 300 ms.
- [ ] **Step 6:** commit `feat(core): H1, hooks.json e marketplace`.

### Task 10: Skills e llm-bridge no plugin

**Files:**
- Create: `plugins/deviakit-core/skills/{codex-collaboration,codex-review-gate,parallel-worktrees,pentest-protection}/` (cópia de `~/.claude/skills/`), `plugins/deviakit-core/mcp-servers/llm-bridge/server.mjs` (cópia), `plugins/deviakit-core/.mcp.json`
- Test: `cli/test/skills.test.mjs`

**Interfaces:**
- Produces: `.mcp.json` = `{ "mcpServers": { "llm-bridge": { "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/mcp-servers/llm-bridge/server.mjs"], "env": { "GEMINI_API_KEY": "${GEMINI_API_KEY}" } } } }` (D5).

- [ ] **Step 1: Testes:** cada skill tem `SKILL.md` com frontmatter `name` e `description`; nenhuma skill contém caminho absoluto de usuário nem referência a `~/.claude/skills/` que deixe de existir; `server.mjs` responde `initialize` via stdio (spawn, envia JSON-RPC, espera `result.serverInfo`) sem `GEMINI_API_KEY`.
- [ ] **Step 2:** FAIL. **Step 3:** copiar; corrigir só caminhos/dados pessoais que o teste apontar (registrar cada mudança na mensagem de commit). **Step 4:** PASS. **Step 5:** commit `feat(core): migra skills e llm-bridge`.

### Task 11: Manifest + runner de processos + checagem de ferramentas

**Files:**
- Create: `deviakit.manifest.json`, `home/settings.fragment.json`, `cli/src/lib/exec.mjs`, `cli/src/lib/manifest.mjs`, `cli/src/install/tools.mjs`
- Test: `cli/test/manifest.test.mjs`, `cli/test/install/tools.test.mjs`, `cli/test/helpers/fake-runner.mjs`

**Interfaces:**
- Produces:
  - `exec.mjs`: `createRunner() -> Runner`; `Runner.run(cmd: string, args: string[], opts?: { timeoutMs = 60000, input?: string }) -> Promise<{ code: number|null, stdout, stderr, notFound: boolean }>` (sem `shell: true`; no Windows resolve `.cmd`/`.exe` via `PATHEXT`).
  - `fake-runner.mjs`: `fakeRunner(table: Record<string, Result | (args) => Result>) -> Runner & { calls: string[] }`.
  - `manifest.mjs`: `loadManifest(kitRoot) -> Manifest` (valida campos obrigatórios, lança com caminho do campo).
  - `tools.mjs`: `checkTools(manifest, runner, { os }) -> Array<{ name, ok, version?, expected?, optional, installCmd? }>`; `installTool(tool, runner, { confirm }) -> boolean`.
  - Manifest = §5.2 com: `prereqs.claudeCode: ">=2.1.278"`; `tools` só rtk, uv, serena, graphify, codex (optional), ccusage (check-only) com os pins de Global Constraints; `marketplaces`; `plugins` (§5.2, sem `ercan-ermis`); `retire: ["prompt-caching@ercan-ermis"]` (D8); `envVars` (só `GEMINI_API_KEY` na Fase 1); `skillsMigrated: [4 nomes]`; `legacyHooks` (D6):

```json
[
  { "id": "H1", "event": "PreToolUse", "matcher": "Bash", "command": "rtk hook claude" },
  { "id": "H3", "event": "PreToolUse", "matcher": "Bash|PowerShell", "command": "node \"$HOME/.claude/hooks/guard-shell-grep-serena.js\"" },
  { "id": "H5", "event": "PreToolUse", "matcher": "Write", "command": "bash \"$HOME/.claude/hooks/guard-throwaway-script.sh\"" },
  { "id": "H2", "event": "PreToolUse", "matcher": "Grep", "command": "node \"$HOME/.claude/hooks/guard-grep-serena.js\"" },
  { "id": "H4", "event": "PreToolUse", "matcher": "Read", "command": "node \"$HOME/.claude/hooks/guard-read-large-code.js\"" }
]
```

  - `settings.fragment.json` = `{}` (D7).
- [ ] **Step 1: Testes:** manifest carrega; `retire` ∩ `plugins` = ∅; `tool` com `check` ok → `ok:true` e versão extraída; `notFound` → `ok:false` com `installCmd` do SO; opcional ausente → `ok:false, optional:true`; versão abaixo do pin → `ok:false` com `expected`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(install): manifest, runner e checagem de ferramentas`.

### Task 12: Merge de `settings.json` + escrita atômica

**Files:**
- Create: `cli/src/install/settings-merge.mjs`, `cli/src/lib/fsx.mjs`
- Test: `cli/test/install/settings-merge.test.mjs`, `cli/test/fixtures/settings/` (cópia **anonimizada** do settings.json real: hooks curl com `127.0.0.1:47823`, `_launch`, legados)

**Interfaces:**
- Produces:
  - `fsx.mjs`: `readJsonPreserving(file) -> { data, bom: boolean, eol: '\n'|'\r\n', indent: string }` (lança `InvalidJsonError` com o arquivo); `writeJsonPreserving(file, data, fmt)` atômico (tmp no mesmo dir + `rename`); `writeAtomic(file, bytes)`.
  - `normalizeCommand(cmd: string) -> string` (exportada; reusada pelo doctor na Task 17).
  - `mergeSettings(current: object, { fragment, legacyHooks, kitVersion }) -> { next: object, removedHooks: Array<{ id, event, matcher }>, changed: boolean }`. Normalização de comando para comparar legado: colapsa espaços, remove aspas, `$HOME`/`~`/`%USERPROFILE%`/`${HOME}` → `~`, `\` → `/`. Grupo de matcher que fica sem hooks é removido; evento sem grupos é removido. Ordem de chaves existentes preservada; `_deviakit` acrescentado no fim.

- [ ] **Step 1: Testes**

```js
test('remove os 5 legados e mantém curl/_launch intactos', ...);
test('2ª aplicação: changed=false e bytes idênticos', ...);
test('comando legado com %USERPROFILE% e barras invertidas também casa', ...);
test('comando parecido mas diferente (outro arquivo) NÃO é removido', ...);
test('BOM e CRLF preservados no round-trip', ...);
test('JSON inválido → InvalidJsonError, arquivo não muda', ...);
test('_deviakit.owned lista só chaves do fragment', ...);
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(install): merge estruturado de settings.json`.

### Task 13: Backup e restauração

**Files:**
- Create: `cli/src/install/backup.mjs`
- Test: `cli/test/install/backup.test.mjs`

**Interfaces:**
- Produces:
  - `createBackup(home, { skills: string[], now = new Date() }) -> string` (dir `<home>/.claude/backups/deviakit-<YYYYMMDD-HHMMSS>/`): copia `CLAUDE.md, RTK.md, settings.json, output-styles/, statusline/` se existirem; `claude.json.mcpServers.json` = só a chave `mcpServers` de `~/.claude.json`; **move** `~/.claude/skills/<s>/` para `skills/<s>/` (D9); grava `manifest.json` do backup com lista do que existia e do que não existia.
  - `restoreLatest(home) -> { dir, restored: string[] } | null` (null = sem backup): arquivo que não existia antes é **apagado**; `mcpServers` regravado em `~/.claude.json` preservando o resto do arquivo; skills movidas de volta.

- [ ] **Step 1: Testes:** backup→mutação→restore = árvore byte-idêntica (hash de todos os arquivos); arquivo inexistente antes é removido no restore; `~/.claude.json` com outras chaves alteradas depois do backup mantém essas alterações e só `mcpServers` volta; sem backup → `null` e nada muda; dois backups → restaura o mais recente.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(install): backup e restore`.

### Task 14: `home/` + sync com detecção de divergência

**Files:**
- Create: `home/CLAUDE.md` (cópia do `~/.claude/CLAUDE.md` atual), `home/RTK.md` (cópia), `cli/src/install/home-sync.mjs`
- Test: `cli/test/install/home-sync.test.mjs`

**Interfaces:**
- Produces: `syncHome(kitRoot, home, { dryRun }) -> { copied: string[], unchanged: string[], conflicts: Array<{ file, diff }> }`. Estado em `kitHome()/sync-state.json` = `{ [relPath]: sha256 do último conteúdo sincronizado }`. Regra: destino ausente → copia; destino == kit → unchanged; destino == último sync → copia; destino ≠ último sync e ≠ kit → conflito, não sobrescreve. Primeira execução sem estado e destino ≠ kit → conflito (protege o arquivo do usuário). `settings.fragment.json` não é copiado.

- [ ] **Step 1: Testes:** as 5 regras acima, uma por teste; `dryRun` não escreve nada; diff do conflito ≤ 40 linhas.
- [ ] **Step 2:** FAIL. **Step 3:** implementar (diff de linhas simples, sem dependência). **Step 4:** PASS. **Step 5:** commit `feat(install): sync de home/`.

### Task 15: Plugins, marketplaces, MCP legado (via CLI `claude`)

**Files:**
- Create: `cli/src/install/plugins.mjs`
- Test: `cli/test/install/plugins.test.mjs`

**Interfaces:**
- Consumes: `Runner` (Task 11), `Manifest`.
- Produces: `applyPlugins(manifest, runner, { kitRoot, profile: 'minimal'|'full', env, dryRun }) -> { steps: Array<{ action, target, ok, detail? }>, installed: string[], marketplacesAdded: string[] }`. Sequência (Q5):
  1. `claude --version` → ausente/abaixo de `prereqs.claudeCode` → um step ✗ e retorna (Review Focus 4).
  2. `claude plugin marketplace list --json`; para cada marketplace ausente: `claude plugin marketplace add <src> --scope user` (`builtin` pula; `local:${KIT_ROOT}` → caminho absoluto do kit; `github:o/r` → `o/r`).
  3. `claude plugin marketplace update deviakit` (pega mudança local após `git pull`).
  4. `claude plugin list --json`; plugins com `default:true` (`full`) ou só `deviakit-core` + `superpowers` (`minimal`) e sem `enableWhen`: ausente → `claude plugin install <id> --scope user --json` (sem `-y`); presente e `enabled:false` → `claude plugin enable <id>`; `deviakit-core` presente → `claude plugin update deviakit-core@deviakit`.
  5. `retire[]` instalado e habilitado → `claude plugin disable <id>`.
  6. `llm-bridge` user-scope existe em `~/.claude.json` **e** `env.GEMINI_API_KEY` definido → `claude mcp remove llm-bridge --scope user`; senão step `⚠` "defina GEMINI_API_KEY e rode deviakit sync" (D10).
- `dryRun` → só os steps de leitura (`list`) rodam; os de escrita aparecem com `ok: null`.

- [ ] **Step 1: Testes** com `fakeRunner`: idempotência (2ª rodada só faz `list`/`update`, zero `install`/`add`); `claude` notFound → 1 step ✗, nenhum outro comando; `install` falha num plugin → step ✗, os demais continuam; `retire` desabilita; nenhuma chamada contém `-y`; D10 nos dois ramos; `minimal` não instala `codex@openai-codex`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(install): plugins e marketplaces via CLI claude`.

### Task 16: Orquestração `install` / `sync` / `uninstall` + bootstraps

**Files:**
- Create: `cli/src/install.mjs`, `cli/src/sync.mjs`, `cli/src/uninstall.mjs`, `cli/src/install/state.mjs`, `install.ps1`, `install.sh`
- Test: `cli/test/install/e2e.test.mjs`, `cli/test/install/bootstrap.test.mjs`

**Interfaces:**
- Consumes: Tasks 11–15.
- Produces:
  - `install.main(argv)`: flags `--dry-run --profile minimal|full (default full) --skip-deps --yes --home <dir>`. Ordem §5.3: prereqs → backup → tools → home → settings → plugins → env vars (lista ausentes; Windows: `setx NOME valor` ou gerenciador de credenciais; Unix: profile; nunca grava valor) → doctor. Erro de prereq obrigatório ou `InvalidJsonError` → aborta **antes** do backup/escrita, exit 1. Falha em step de plugin → continua, exit 1 no fim.
  - `state.mjs`: `kitHome()/install-state.json` = `{ kitVersion, installedAt, backupDir, pluginsInstalled: string[], marketplacesAdded: string[], retired: string[] }` (acumula entre installs: une listas).
  - `sync.main(argv)` = home + settings + plugins (sem tools, sem backup novo se nada muda).
  - `uninstall.main(argv)` (D11): sem `install-state.json` e sem backup → mensagem, exit 1, nada muda; senão `claude plugin uninstall` de `pluginsInstalled`, `marketplace remove` de `marketplacesAdded`, `enable` de `retired`, depois `restoreLatest`; remove `install-state.json` e `sync-state.json`.
  - `install.ps1`: `param([switch]$DryRun, [ValidateSet('minimal','full')]$Profile='full', [switch]$SkipDeps, [switch]$Yes)`; exige PowerShell 7+; checa `node --version` ≥ 20 (senão instrui `winget install OpenJS.NodeJS.LTS` e sai 1); repassa como `--dry-run --profile ... --skip-deps --yes` para `node "$PSScriptRoot/cli/bin/deviakit.mjs" install`. `install.sh`: equivalente POSIX, `set -eu`.

- [ ] **Step 1: Testes e2e** (HOME temporário **com espaço no nome**, settings da fixture da Task 12, `~/.claude.json` fake, `fakeRunner`):

```js
test('install 2× → settings.json byte-idêntico', ...);
test('install → uninstall → ~/.claude byte-idêntico ao original', ...);   // hash de árvore, exclui backups/ e deviakit/
test('--dry-run não altera nenhum byte', ...);
test('settings.json inválido → exit 1 e nenhum backup criado', ...);
test('uninstall sem estado → exit 1, nada muda', ...);
test('claude ausente → home e settings aplicados, exit 1, relatório cita claude', ...);
test('saída nunca contém valor de env var', ...);                         // define GEMINI_API_KEY=sekret-123 e procura
```

- [ ] **Step 2: Testes de bootstrap:** `install.sh --dry-run` e `pwsh install.ps1 -DryRun` (pula se `pwsh` ausente) chamam o CLI com as flags traduzidas (CLI substituído por `DEVIAKIT_CLI` apontando para um eco).
- [ ] **Step 3:** FAIL. **Step 4:** implementar. **Step 5:** PASS. **Step 6:** commit `feat(install): install, sync, uninstall e bootstraps`.

### Task 17: `deviakit doctor`

**Files:**
- Create: `cli/src/doctor.mjs`, `cli/src/doctor/checks.mjs`, `cli/src/lib/mcp-handshake.mjs`
- Test: `cli/test/doctor.test.mjs`

**Interfaces:**
- Consumes: `checkTools`, `Runner`, `loadManifest`, `loadConfig`, `normalizeCommand` (Task 12).
- Produces:
  - `mcpHandshake(command, args, env, { timeoutMs = 5000 }) -> { ok, serverName?, error? }` (JSON-RPC `initialize` via stdio).
  - `runChecks(ctx) -> Check[]`, `Check = { id, status: 'ok'|'warn'|'fail', message, fix? }`. Checks Fase 1: ferramentas vs manifest; Claude Code ≥ mínimo; marketplaces e plugins habilitados (`list --json`); `retire` desabilitado; MCP do core responde (handshake no `.mcp.json` do plugin instalado); env vars (presença); hook duplicado (comando legado ainda em settings.json **e** plugin habilitado); `llm-bridge` duplicado (user-scope + plugin); skill duplicada (`~/.claude/skills/<s>` e plugin); CLAUDE.md global > 120 linhas ou > 6144 bytes → `warn` (D12); config inválida → `fail`.
  - `doctor.main(argv)`: `--json`; texto ≤ 40 linhas, `✓/⚠/✗` + correção; exit 1 se houver `fail`. Não escreve nada.

- [ ] **Step 1: Testes:** máquina "limpa pós-install" (fake) → só `ok`/`warn`, exit 0; cada check isolado em `fail` com sua correção; saída ≤ 40 linhas com todos falhando; `--json` parseável; handshake contra o `server.mjs` real do llm-bridge → ok; handshake contra processo que não responde → `fail` em ≤ 6 s; env var com valor nunca aparece na saída.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit `feat(doctor): diagnóstico da Fase 1`.

### Task 18: CI, higiene de repo público, licença, README

**Files:**
- Create: `.github/workflows/ci.yml`, `cli/test/repo-hygiene.test.mjs`, `LICENSE`, `README.md`, `docs/components/hooks.md` (se ainda não existir)

**Interfaces:**
- Produces: CI em matriz `windows-latest` + `ubuntu-latest`, Node 20 e 22: `node --test`, `node cli/bin/deviakit.mjs install --dry-run --home $RUNNER_TEMP/h` com `fakeRunner` via `DEVIAKIT_FAKE_CLAUDE=1`; job `gitleaks` (`gitleaks/gitleaks-action` fixado por SHA) em push e PR, bloqueante.

- [ ] **Step 1: Teste de higiene:** nenhum arquivo versionado (`git ls-files`) contém caminho de perfil de usuário Windows (unidade C, pasta Users), `/home/<algo>/`, regex de e-mail (exceto `noreply@`), nem os termos de `~/.claude/deviakit/denylist.txt` se o arquivo existir (local, nunca versionado; teste pula essa parte sem ele). Fixtures usam `Acme`.
- [ ] **Step 2:** FAIL se houver vazamento; corrija o arquivo apontado. **Step 3:** PASS.
- [ ] **Step 4:** `LICENSE` MIT (Q10 resolvido: MIT), titular `DevIAKit contributors`. README: instalação em 3 comandos (`git clone`, `pwsh ./install.ps1` ou `./install.sh`, `claude login`), aviso de que hooks executam código local, como definir `GEMINI_API_KEY`, `deviakit doctor`/`uninstall`, troubleshooting de `serena-off`.
- [ ] **Step 5:** push em branch e CI verde nas duas plataformas. **Step 6:** commit `ci: matriz, gitleaks e higiene de repo público`.

### Task 19: Aceite da Fase 1 em usuário Windows limpo (manual)

- [x] **Step 1:** Criar usuário local Windows novo (ou VM) com Node 22, git, PowerShell 7.
  - 2026-12-03: Windows Sandbox limpo (Node 22.23.5, Git 2.56.1, pwsh 7.6.10, winget 1.29.380, Claude Code 2.1.335) e container Linux `node:22-trixie` (git 2.47.3, sem Python do sistema).
- [x] **Step 2:** `git clone <repo>`, `pwsh ./install.ps1 -Yes`, `claude login`, `node cli/bin/deviakit.mjs doctor` → só ✓/⚠ (D12).
  - 2026-12-03 (`0f74ea9`): install exit 0 e doctor exit 0 nos dois, só ⚠ (opcionais ausentes, env, `project:init`). Sem `claude login`: os plugins e o marketplace funcionam sem login.
  - Achados que viraram teste e fix, com o commit:
    - `install.sh` sem bit executável (`1ccdc92`);
    - `claude-plugins-official` não vem embutido no Claude Code 2.1.335 (`8e97fb2`);
    - rtk no Unix exigia cargo (`8e97fb2`);
    - winget, alias do WindowsApps, dava notFound no runner (`cfc7cf6`);
    - winget sem as flags de acordo (`0890ced`);
    - PATH não recarregado depois de instalar ferramenta (`0890ced`);
    - serena não compila no CPython 3.15 (`8c21a56`);
    - `uv tool update-shell` no Windows (`0f74ea9`).
  - Aberto: `prereqs.git >=2.40` barra Debian 12 (2.39.5) e Ubuntu 22.04 (2.34).
- [x] **Step 3:** Rodar `install` de novo → `settings.json` com mesmo hash.
  - 2026-12-03: mesmo hash nos dois ambientes; o 2º install também sai com exit 0.
- [ ] **Step 4:** Abrir sessão Claude: um `Grep` por símbolo em `.cs` é negado pelo H2 do plugin; `rtk` reescreve um `git status`.
- [ ] **Step 5:** Na máquina de origem: `install`, conferir que hooks curl/`_launch` seguem no settings, que os 5 legados saíram, `doctor` sem duplicatas; `uninstall` → hash de `settings.json`, `CLAUDE.md`, `~/.claude.json#mcpServers` igual ao de antes.
- [ ] **Step 6:** `deviakit metrics` comparado ao baseline (regra de §11); registrar em `docs/components/metrics.md`. Qualquer achado manual vira teste antes de fechar a fase.
