# Tasks: Fase 6 — Ferramentas externas

**Input**: `specs/006-fase-6-ferramentas-externas/` (spec.md, plan.md, research.md, data-model.md, contracts/)

**Convenções**: testes `node:test`; comando de teste com arquivo explícito ou glob (no Windows `node --test <dir>` falha);
fixtures só com `Acme.*`; zero dependências npm; saída ao usuário em pt-BR; caminhos com `/` em JSON.
**Ferramenta externa ausente** (`markitdown`, `specify`, `ast-grep`, DBHub): o teste faz `t.skip('motivo')`, nunca falha. Teste que baixa pacote
(DBHub via `npx`) só roda com `DEVIAKIT_TOOLCHAIN_TESTS=1`.
**Subagente**: usar Serena (`find_symbol`, `get_symbols_overview`, `find_referencing_symbols`) e Graphify (`graphify path`) para ler o código
existente; não usar grep/Read para achar símbolo em `.mjs`. Antes de editar arquivo compartilhado, reler o arquivo (outra fase pode ter mudado).
**Já cobertos pela Fase 2 (não duplicar)**: H12 `guard-dotnet-gdrive` (T008), pin `specify` 1.4.3 no manifest (T014), skills `code-navigation` (T005) e `dotnet-gdrive-artifacts` (T007).
**Arquivos compartilhados** (edição só aditiva; ver `research.md` D16): `deviakit.manifest.json`, `config.mjs`, `config.schema.json`,
`cli/bin/deviakit.mjs`, `checks.mjs`, `doctor.test.mjs`, `manifest.test.mjs`, `marketplace.json`, `README.md`.
**Dependência entre fases**: T011 liga os passos ao `deviakit init` da Fase 4 (se existir); T013 depende de a Fase 5 ter (ou não) criado `plugins/deviakit-dotnet/`.
**Validação padrão de cada tarefa**: o VALIDATE da tarefa + `node --test cli/test/repo-hygiene.test.mjs`.

## Phase 1: Fundações

- [ ] T001 [P] Manifest: `markitdown`, `ast-grep` e envVars (o `specify` é da Fase 2 T014: só consumir)
  - **MODELO**: Haiku (baixo)
  - **Depende de**: Fase 2 T014 (acrescenta `specify` 1.4.3 ao fim de `tools`). Se ainda não aplicada, acrescentar `markitdown` e `ast-grep` ao fim e a Fase 2 mescla; **não** criar a entrada `specify`.
  - **FILES**: editar `deviakit.manifest.json` (só acrescentar ao fim de `tools` `markitdown` e `ast-grep`, e ao fim de `envVars` as 2 variáveis, como em `data-model.md`), `cli/test/manifest.test.mjs` (acrescentar casos; a lista de nomes passa a conter, nesta ordem, `..., 'ccusage','specify','markitdown','ast-grep'` (a Fase 7 T001 acrescenta `dotnet-coverage` ao fim)), `cli/test/doctor.test.mjs` (só acrescentar `markitdown: '0.1.9', 'ast-grep': '0.51.3'` à constante `TOOLS`)
  - **DO_NOT_CHANGE**: as 7 ferramentas anteriores (inclusive `specify` da Fase 2); `retire`, `plugins`, `marketplaces`, `legacyHooks`; `loadManifest`
  - **ACCEPT** (testes em `manifest.test.mjs`):
    - `manifest real carrega`: `m.tools.map(t=>t.name)` **começa com** `['rtk','uv','serena','graphify','codex','ccusage','specify','markitdown','ast-grep']` (prefixo, não igualdade: a Fase 7 acrescenta `dotnet-coverage`)
    - `ferramentas da fase 6 fixadas`: `markitdown.pin==='0.1.9'`, `ast-grep.pin==='0.51.3'`; ambas `optional===true`; `install.any` deepEqual `uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"` e `npm i -g @ast-grep/cli@0.51.3`; `check` `markitdown --version` e `ast-grep --version`
    - `envVars da fase 6`: contém `CONTEXT7_API_KEY` (`required===false`, `usedBy==='context7'`) e `DEVIAKIT_DB_DSN` (`required===false`, `onlyWhenPlugin==='deviakit-db@deviakit'`); nenhuma envVar tem chave `value`
    - `doctor.test.mjs` existente continua passando
  - **VALIDATE**: `node --test cli/test/manifest.test.mjs cli/test/doctor.test.mjs cli/test/repo-hygiene.test.mjs`

- [ ] T002 [P] Config `docsIngest` e `mcpHygiene`
  - **MODELO**: Haiku (baixo)
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/config.mjs` (só acrescentar `docsIngest` e `mcpHygiene` em `DEFAULTS`, valores de `data-model.md`), `cli/schema/config.schema.json` (só acrescentar as duas propriedades), `plugins/deviakit-core/hooks/lib/config.test.mjs` (acrescentar casos)
  - **DO_NOT_CHANGE**: chaves/valores existentes de `DEFAULTS` (inclusive `guards.syncedPaths`); assinatura `loadConfig({cwd,home})`; semântica de merge (arrays substituem, tipo errado cai no default com erro)
  - **ACCEPT** (`config.test.mjs`):
    - `docsIngest defaults`: `loadConfig({cwd: tmpSemConfig, home: tmpHome}).config.docsIngest` deepEqual `{outDir:'docs/_ingested', maxLines:400, extensions:['.docx','.pdf','.pptx','.xlsx']}` e `.config.mjs.mcpHygiene`→ `config.mcpHygiene` deepEqual `{deny:[]}`
    - `docsIngest override parcial`: `.deviakit/config.json` = `{"docsIngest":{"maxLines":120}}` → `maxLines===120` e `outDir==='docs/_ingested'`
    - `docsIngest tipo errado`: `{"docsIngest":{"maxLines":"muito"}}` → `maxLines===400` e `errors` contém texto `docsIngest.maxLines`
    - `mcpHygiene override`: `{"mcpHygiene":{"deny":["claude.ai Claude Docs"]}}` → `deny` deepEqual `['claude.ai Claude Docs']`
    - `schema fase 6`: `config.schema.json` tem `properties.docsIngest.properties.maxLines.minimum === 20` e `properties.mcpHygiene.properties.deny.items.type === 'string'`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/config.test.mjs`

- [x] T003 [P] Helper de fixture `.docx` sem binário versionado
  - **MODELO**: Sonnet (médio)
  - **FILES**: criar `cli/test/helpers/make-docx.mjs`, `cli/test/helpers/make-docx.test.mjs`
  - **Contrato**: `makeDocx(sections) -> Buffer`, `sections = [{ heading: string, paragraphs: string[] }]`; `writeDocx(file, sections)`. Zip com 5 entradas (`[Content_Types].xml`, `_rels/.rels`, `word/_rels/document.xml.rels`, `word/styles.xml`, `word/document.xml`), deflate via `node:zlib`, CRC32 próprio (tabela; Node 20 não tem `zlib.crc32`), campos de data do zip zerados (determinístico). `styles.xml` define `w:styleId="Heading1"` com `<w:name w:val="heading 1"/>` (sem isso o MarkItDown não emite `#`). Texto ASCII.
  - **DO_NOT_CHANGE**: nada existente (arquivos novos)
  - **ACCEPT** (`make-docx.test.mjs`):
    - `zip bem formado`: `makeDocx([{heading:'Visao geral',paragraphs:['Texto da visao.']}])` começa com bytes `50 4b 03 04`; o registro EOCD (`50 4b 05 06`) está nos últimos 22 bytes; o diretório central lista exatamente os 5 nomes acima; para cada entrada, `zlib.inflateRawSync(dados)` tem CRC32 igual ao do diretório
    - `determinístico`: duas chamadas com a mesma entrada devolvem Buffers `equals`
    - `document.xml`: a entrada `word/document.xml` inflada contém 3 `<w:pStyle w:val="Heading1"/>` para 3 seções
    - `markitdown real` (`t.skip('markitdown ausente')` se `spawnSync('markitdown',['--version'])` falhar): `writeDocx(tmp/'acme.docx', [Visao geral, Requisitos, Riscos])` e `markitdown tmp/acme.docx` → stdout casa `/^# Visao geral$/m`, `/^# Requisitos$/m`, `/^# Riscos$/m`
  - **VALIDATE**: `node --test cli/test/helpers/make-docx.test.mjs`

- [x] T004 [P] Divisão de Markdown por heading (puro)
  - **MODELO**: Sonnet (médio)
  - **FILES**: criar `cli/src/docs-ingest/split.mjs`, `cli/test/docs-ingest/split.test.mjs`
  - **Exporta** (ver `contracts/docs-ingest.md`): `slugify(s)`, `splitMarkdown(md, { maxLines, fallbackTitle })`, `summarize(lines)`. `splitMarkdown → [{ title, body, lines }]`; `lines` = nº de linhas de `body`; algoritmo de `research.md` D11 (menor nível presente → desce um nível se > maxLines → corta por parágrafo; heading em cerca ``` ignorado; texto antes do 1º heading = parte `Preâmbulo` só se não vazio; sem heading = 1 parte com `fallbackTitle`; título de sub-seção = `Pai / Filho`; parte cortada = `Título (parte N)`).
  - **DO_NOT_CHANGE**: nada existente
  - **ACCEPT** (`split.test.mjs`):
    - `slugify`: `'Visão Geral & Escopo!'` → `'visao-geral-escopo'`; `''` → `'secao'`; string de 80 letras → tamanho ≤ 40 e sem `-` no fim
    - `3 headings`: `'# A\ntexto a\n# B\ntexto b\n# C\ntexto c\n'` → títulos `['A','B','C']`, `body` da 1ª começa com `# A`
    - `heading em cerca de código`: `'# A\n```\n# nao\n```\n# B\n'` → 2 partes (`['A','B']`)
    - `preâmbulo`: `'Intro\n\n# A\nx\n'` → títulos `['Preâmbulo','A']`; `'\n\n# A\nx\n'` → só `['A']`
    - `sem heading`: `'a\n\nb\n'` com `fallbackTitle:'Acme'` → 1 parte `Acme`
    - `desce de nível`: `'# A\n'` + `'## S1\n'` + 300 linhas `l` + `'## S2\n'` + 300 linhas `l`, `maxLines:400` → títulos `['A / S1','A / S2']`, cada `lines ≤ 400`
    - `corta por parágrafo`: `'# A\n'` + 45 blocos de 10 linhas separados por linha em branco (≈ 495 linhas), `maxLines:400` → títulos `['A (parte 1)','A (parte 2)']`, cada `lines ≤ 400`, e a junção dos `body` (sem a linha de heading repetida) contém todas as 450 linhas de texto originais, na ordem
    - `propriedade`: em todos os casos acima `every(p => p.lines <= maxLines)`
    - `summarize`: `summarize(['', '## T', '**Texto** da `visao` [link](http://x).', 'y'])` → `'Texto da visao link.'`; linha de 200 caracteres → termina com `…` e tem ≤ 120 caracteres
  - **VALIDATE**: `node --test cli/test/docs-ingest/split.test.mjs`

- [ ] T007 [P] H4 sugere o `.md` ingerido
  - **MODELO**: Sonnet (médio)
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/ingested.mjs`, `plugins/deviakit-core/hooks/lib/ingested.test.mjs`; editar `plugins/deviakit-core/hooks/guard-read.mjs` (só o ramo `binaryExtensions`: acrescentar a sugestão ao motivo), `plugins/deviakit-core/hooks/guard-read.test.mjs` (acrescentar casos)
  - **Contrato**: `findIngested({ root, file }) -> { parts:[{file,title}], indexFile, stale } | null`, nunca lança; lê `<root>/docs/_ingested/.ingest.json` (formato em `data-model.md`; `outDir` custom não é suportado pelo hook: usa `config.docsIngest.outDir`, passado como `outDir`); casamento por caminho relativo normalizado (`/`, case-insensitive no Windows); `stale = mtime da fonte > convertedAt`. `root` = `cwd` do payload.
  - **DO_NOT_CHANGE**: todas as decisões atuais do `guard-read` (deny/allow, `pages` do PDF, limites); o texto atual do motivo quando não há ingestão (testes existentes casam `/binario/` e `/Markdown/`); `runHook`
  - **ACCEPT**:
    - `ingested.test.mjs` / `acha entrada`: `.ingest.json` com fonte `docs/Acme.docx` e 2 partes; `findIngested({root, file:'docs/Acme.docx'})` → `parts.length===2`, `indexFile==='docs/_ingested/INDEX.md'`, `stale===false`
    - `caminho absoluto e barra invertida`: `file` absoluto dentro do `root` e `file:'docs\\Acme.docx'` → mesmo resultado
    - `ausente/corrompido/sem entrada`: sem `.ingest.json` → `null`; JSON inválido → `null` sem lançar; entrada de outra fonte → `null`
    - `stale`: `fs.utimesSync` põe o mtime da fonte 1 dia depois de `convertedAt` → `stale===true`
    - `guard-read.test.mjs` / `deny cita o .md`: arquivo `docs/Acme.docx` existente + `.ingest.json` → `Read` nega e o motivo contém `docs/_ingested/acme/01-visao-geral.md` e `INDEX.md`
    - `deny sem ingestão = texto atual`: mesmo `.docx` sem `.ingest.json` → motivo igual ao de antes (casa `/binario/` e `/Markdown/`, não contém `_ingested`)
    - `pdf com pages libera`: `{file_path:'a.pdf', pages:'1-3'}` → allow (inalterado)
    - `stale no motivo`: fonte mais nova que `convertedAt` → motivo contém `desatualizado`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/ingested.test.mjs plugins/deviakit-core/hooks/guard-read.test.mjs`

## Phase 2: docs-ingest (US1)

- [x] T005 Orquestrador de ingestão (hash, conversão, escrita idempotente, INDEX)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T002, T004
  - **FILES**: criar `cli/src/docs-ingest/ingest.mjs`, `cli/test/docs-ingest/ingest.test.mjs`
  - **Contrato**: `ingestSources({ root, files, runner, config, now = () => new Date(), dryRun = false }) -> { results:[{source,status,parts,error?}], changedFiles:[] }`. `files` = caminhos de fonte (relativos ou absolutos). Conversão: `runner.run('markitdown',[abs],{timeoutMs:300000})`, stdout = Markdown (`contracts/docs-ingest.md`). Escrita só quando bytes mudam (usar `writeAtomic` de `cli/src/lib/fsx.mjs`). Cabeçalho de origem e `.ingest.json`/`INDEX.md` conforme `data-model.md`. Slug da fonte = `slugify(basename sem extensão)`, colisão → `-2`, `-3`.
  - **DO_NOT_CHANGE**: `cli/src/lib/fsx.mjs`, `cli/src/lib/exec.mjs` (só importar); formato de `data-model.md`
  - **ACCEPT** (`ingest.test.mjs`, `fakeRunner` de `cli/test/helpers/fake-runner.mjs` com `markitdown: () => ({stdout: MD3})`, `MD3` = `'# Visao geral\n\nTexto da visao.\n\n# Requisitos\n\nTexto dos requisitos.\n\n# Riscos\n\nTexto dos riscos.\n'`, projeto tmp com `docs/Acme.docx` de bytes `ACME-1`):
    - `3 seções geram 3 partes + INDEX`: existem `docs/_ingested/acme/01-visao-geral.md`, `02-requisitos.md`, `03-riscos.md`; `INDEX.md` contém a linha `| Visao geral | acme/01-visao-geral.md | Texto da visao. |` e 3 linhas de dados; `results[0]` = `{source:'docs/Acme.docx', status:'converted', parts:3}`
    - `cabeçalho de origem`: `01-visao-geral.md` começa com `<!-- deviakit:ingested\nfonte: docs/Acme.docx\nsha256: <sha256 dos bytes ACME-1>\nconvertido-em: <now ISO>\nparte: 1/3\n-->\n\n# Visao geral`
    - `.ingest.json`: `sources['docs/Acme.docx'].sha256` = sha256 real dos bytes; `parts` com `file`, `title`, `lines`
    - `2ª execução não escreve`: `status==='unchanged'`, `changedFiles` = `[]`, `runner.calls.filter(c=>c.startsWith('markitdown')).length === 1` (não reconverteu) e o `mtimeMs` de todos os arquivos gerados é igual ao da 1ª execução
    - `mesmo conteúdo, mtime novo`: `fs.utimesSync` na fonte (bytes iguais) → `unchanged`
    - `hash mudou`: bytes `ACME-2` e runner devolvendo só 2 seções → `status==='converted'`, `03-riscos.md` removido, `.ingest.json` com 2 partes, `INDEX.md` com 2 linhas, `convertido-em` novo
    - `dry-run`: nada criado em disco (`fs.readdirSync(tmp/docs)` só tem `Acme.docx`); `results[0].status==='converted'`
    - `markitdown ausente`: runner sem `markitdown` (notFound) → `results[0].status==='error'`, `error` contém `markitdown não encontrado`, nenhum arquivo criado
    - `conversão com exit != 0`: runner `{code:1, stderr:'boom'}` → `status==='error'`, `error` contém `boom`; arquivos anteriores da fonte permanecem
    - `colisão de slug`: `docs/Acme.docx` e `outros/Acme.docx` → pastas `acme` e `acme-2`
    - `.ingest.json corrompido`: conteúdo `lixo` → recria sem lançar
    - `INDEX com duas fontes`: ordenado por fonte e depois ordem do documento; célula sem `|` nem quebra de linha (título `A|B` → `A\|B` ou `A/B`: escolher `A/B` e testar)
  - **VALIDATE**: `node --test cli/test/docs-ingest/ingest.test.mjs cli/test/docs-ingest/split.test.mjs`

- [ ] T006 Comando `deviakit docs-ingest` + registro no bin + e2e com MarkItDown real
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T003, T005, T007
  - **FILES**: criar `cli/src/docs-ingest.mjs`, `cli/test/docs-ingest/cli.test.mjs`; editar `cli/bin/deviakit.mjs` (só acrescentar `'docs-ingest'` ao fim de `COMMANDS`)
  - **Contrato**: `export async function main(argv, ioIn)` no padrão de `cli/src/doctor.mjs` (usar `makeIo`, `parseFlags`, `UsageError` de `install.mjs`; ler `.claude` de `loadConfig`); flags e exit codes de `contracts/docs-ingest.md`.
  - **DO_NOT_CHANGE**: demais comandos do bin; `makeIo`/`parseFlags`; mensagem de comando desconhecido
  - **ACCEPT** (`cli.test.mjs`):
    - `sem argumento`: `main([], io)` → exit `2` e `io.err` contém `uso: deviakit docs-ingest`
    - `bin registra o comando`: `spawnSync(node, ['cli/bin/deviakit.mjs','docs-ingest'])` → status `2` e stderr **não** contém `Comando desconhecido`
    - `arquivo único (runner falso)`: `main(['docs/Acme.docx','--root',tmp,'--json'], io)` → exit `0`; `JSON.parse(out).results[0].status==='converted'` e `.ok===true`
    - `pasta`: `docs/` com `a.docx`, `b.pdf`, `c.txt` e `docs/_ingested/x.docx` → converte `a` e `b`, ignora `c.txt` e a pasta de saída
    - `markitdown ausente`: exit `1`, `io.err` contém `markitdown não encontrado` e `uv tool install`
    - `idempotente`: 2ª chamada → saída `inalterado docs/Acme.docx`, exit `0`
    - `e2e real` (`t.skip('markitdown ausente')` sem o binário): `writeDocx` (T003) com 3 seções em `docs/Acme.docx`, runner real (`createRunner()`): 1ª chamada gera 3 partes + INDEX; 2ª `unchanged`; o hook `guard-read.mjs` (spawn com payload `Read` do `.docx`, `cwd` = tmp) devolve `deny` cujo motivo contém `docs/_ingested/acme/`
  - **VALIDATE**: `node --test cli/test/docs-ingest/cli.test.mjs cli/test/docs-ingest/ingest.test.mjs`

## Phase 3: Passos do `init` (US2)

- [ ] T008 [P] Spec Kit no init (passo 4a)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: Fase 4 T001 (runner com `cwd`)
  - **FILES**: criar `cli/src/init/spec-kit.mjs`, `cli/test/init/spec-kit.test.mjs`
  - **Contrato**: `ensureSpecKit({ root, runner, manifest, os = process.platform, dryRun = false }) -> { id:'spec-kit', status:'installed'|'present'|'skipped'|'failed'|'dry-run', message, nextStep?:'constitution' }`. Detecta `.specify/` (diretório) → `present` sem rodar nada. Senão: `runner.run('specify', ['init','--here','--force','--non-interactive','--integration','claude','--script', os==='win32'?'ps':'sh'], { cwd: root, timeoutMs: 120000 })`. O runner aceita `cwd` desde a **Fase 4 T001** (não reimplementar aqui). `notFound` → `skipped` com o comando de instalação de `installCommand(tool 'specify', os)` (de `cli/src/install/tools.mjs`); exit != 0 → `failed` com a 1ª linha do stderr; nunca lança.
  - **DO_NOT_CHANGE**: `cli/src/lib/exec.mjs` (só consumir)
  - **ACCEPT** (`spec-kit.test.mjs`):
    - `instala sem .specify`: `fakeRunner({specify:{}})`, `os:'win32'` → `runner.calls` = `['specify init --here --force --non-interactive --integration claude --script ps']`; `status==='installed'`, `nextStep==='constitution'`; com `os:'linux'` → termina em `--script sh`
    - `presente`: tmp com pasta `.specify/` → `runner.calls` deepEqual `[]`, `status==='present'`
    - `specify ausente`: runner sem `specify` → `status==='skipped'`, `message` contém `uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3` (lido do manifest real)
    - `init falhou`: runner `{code:1, stderr:'erro x\n'}` → `status==='failed'`, `message` contém `erro x`, não lança
    - `dry-run`: `status==='dry-run'`, `runner.calls` deepEqual `[]`
    - `cwd repassado`: `runner.callOpts[0].cwd === root` na chamada de `specify init`
    - `real` (`t.skip('specify ausente')` sem o binário; `timeout` 120 s): `git init` em tmp com `.claude/settings.json`, `CLAUDE.md`, `.gitignore`, `.mcp.json` (conteúdos `Acme`); `ensureSpecKit` com `createRunner()` → `installed`; os 4 arquivos têm bytes idênticos aos de antes; existem `.specify/memory/constitution.md` ou `.specify/templates/` e `.claude/skills/speckit-specify/SKILL.md`; 2ª chamada → `present`
  - **VALIDATE**: `node --test cli/test/init/spec-kit.test.mjs`

- [ ] T009 [P] Oferta de ingestão de documentos (passo 4b)
  - **MODELO**: Haiku (baixo)
  - **FILES**: criar `cli/src/init/docs-offer.mjs`, `cli/test/init/docs-offer.test.mjs`
  - **Contrato**: `findHeavyDocs({ root, extensions, outDir }) -> string[]` (relativos com `/`, ordenados; recursivo até profundidade 6; ignora `node_modules`, `.git`, `bin`, `obj`, `outDir`, symlinks; ignora fontes já presentes em `<outDir>/.ingest.json`); `offerDocsIngest({ root, config }) -> { id:'docs-offer', status:'offer'|'skipped', files, message }`. Nunca converte.
  - **DO_NOT_CHANGE**: nada existente
  - **ACCEPT** (`docs-offer.test.mjs`):
    - `lista só o relevante`: árvore `docs/a.docx`, `docs/b.PDF`, `node_modules/x.pdf`, `bin/y.xlsx`, `docs/_ingested/z.docx`, `sub/c.pptx`, `notas.txt` → `['docs/a.docx','docs/b.PDF','sub/c.pptx']`
    - `já ingerido não é oferecido`: `.ingest.json` com `docs/a.docx` → resultado sem ele
    - `oferta`: `offerDocsIngest` → `status==='offer'`, `message` contém `deviakit docs-ingest docs/a.docx`; sem nenhum documento → `status==='skipped'`, `files` `[]`
    - `muitos arquivos`: 25 `.docx` → `message` lista no máximo 5 caminhos e contém `(+20)`
  - **VALIDATE**: `node --test cli/test/init/docs-offer.test.mjs`

- [ ] T010 [P] Higiene de MCP por projeto + plugin opt-in no projeto
  - **MODELO**: Sonnet (médio)
  - **FILES**: criar `cli/src/init/project-settings.mjs`, `cli/test/init/project-settings.test.mjs`
  - **Contrato** (usa `readJsonPreserving`/`writeJsonPreserving` de `cli/src/lib/fsx.mjs`; antes, `find_symbol` por helper equivalente da Fase 4 e reutilizá-lo se existir): `applyMcpHygiene({ root, deny, dryRun }) -> { id:'mcp-hygiene', status:'changed'|'unchanged'|'failed'|'dry-run', message, files }` grava `<root>/.claude/settings.json` → `deniedMcpServers: [{serverName}]` (acrescenta os ausentes, nunca remove nem reordena os existentes, dedupe por `serverName`); `enableProjectPlugin({ root, pluginId, dryRun }) -> { status }` grava `enabledPlugins[pluginId]=true`. JSON inválido → `failed` e arquivo intocado. `deny` vazio e sem arquivo → `unchanged` sem criar nada.
  - **DO_NOT_CHANGE**: `fsx.mjs`; formato (BOM/EOL/indentação) do arquivo existente é preservado
  - **ACCEPT** (`project-settings.test.mjs`):
    - `cria arquivo`: sem `.claude/settings.json`, `deny:['claude.ai Claude Docs']` → arquivo = `{\n  "deniedMcpServers": [\n    {\n      "serverName": "claude.ai Claude Docs"\n    }\n  ]\n}\n`; `status==='changed'`
    - `preserva o resto`: `{"model":"x","deniedMcpServers":[{"serverUrl":"https://a.example/*"}]}` + `deny:['b']` → `model` intacto; `deniedMcpServers` deepEqual `[{serverUrl:'https://a.example/*'},{serverName:'b'}]`
    - `idempotente`: 2ª chamada → bytes idênticos e `status==='unchanged'`
    - `deny vazio`: não cria arquivo nem diretório
    - `JSON inválido`: `{` → `status==='failed'`, bytes do arquivo iguais
    - `CRLF e BOM preservados` quando o arquivo original os tem
    - `dry-run`: nada escrito, `status==='dry-run'`
    - `enableProjectPlugin`: `enabledPlugins` deepEqual `{'deviakit-db@deviakit':true}`; 2ª chamada `unchanged`; outras chaves de `enabledPlugins` mantidas
  - **VALIDATE**: `node --test cli/test/init/project-settings.test.mjs`

- [ ] T011 Passos da Fase 6 registrados no `deviakit init` (registro da Fase 4)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T002, T008, T009, T010; Fase 4 T009 (registro `cli/src/init/registry.mjs`, flags declaradas por passo e `ctx`)
  - **FILES**: criar `cli/src/init/steps/speckit.mjs`, `cli/src/init/steps/docs-ingest.mjs`, `cli/src/init/steps/mcp-hygiene.mjs`, `cli/src/init/steps/db-plugin.mjs`, `cli/test/init/steps-fase6.test.mjs`
  - **Contrato** (`specs/004-fase-4-contexto-sessao/contracts/init-steps.md`): cada arquivo exporta `id`, `order`, `run(ctx) → Outcome[]`; os módulos T008–T010 são as bibliotecas e os passos só adaptam o resultado a `Outcome = { level, action, target, detail }`.
    | arquivo | id | order | biblioteca | flag |
    |---|---|---|---|---|
    | `speckit.mjs` | `speckit` | 45 | `ensureSpecKit` (T008) | — |
    | `docs-ingest.mjs` | `docs-ingest` | 46 | `offerDocsIngest` (T009; só oferta) | — |
    | `mcp-hygiene.mjs` | `mcp-hygiene` | 47 | `applyMcpHygiene` (T010); `deny` = `ctx.config.mcpHygiene.deny` | — |
    | `db-plugin.mjs` | `db-plugin` | 48 | `enableProjectPlugin({ pluginId: 'deviakit-db@deviakit' })` (T010) | `export const flags = ['with-db']`; sem a flag devolve `[]` |
    Mapeamento de status → `level`: `installed|present|changed|unchanged|offer` → `ok`; `skipped` → `warn` (com a correção); `failed` → `fail`; `dry-run` → `warn` com `detail:'dry-run'`. `speckit` com `nextStep==='constitution'` faz `ctx.suggestions.push('rode /speckit-constitution')`; `docs-ingest` com `offer` empurra a mensagem de oferta em `ctx.suggestions`. Ordens 47/48 ficam **entre** `graphify` (40) e `dotdir` (50) e **depois** de `plugins` (20): o `.claude/settings.json` já tem `enabledPlugins` quando `mcp-hygiene` e `db-plugin` o editam (ambos preservam o resto).
  - **DO_NOT_CHANGE**: `cli/src/init.mjs`, `registry.mjs` e os passos da Fase 4 (**nenhuma edição**: o registro descobre os arquivos sozinho); idempotência do `init` (2ª execução sem diff)
  - **ACCEPT** (`steps-fase6.test.mjs`; `t.skip('registro da Fase 4 ausente')` se `cli/src/init/registry.mjs` não existir):
    - `registro`: `loadSteps()` (diretório real) contém `speckit` 45, `docs-ingest` 46, `mcp-hygiene` 47, `db-plugin` 48 e a ordem completa é `stacks, plugins, serena, graphify, speckit, docs-ingest, mcp-hygiene, db-plugin, dotdir, gitignore, [index], suggest` (`index` só se a Fase 5 existir)
    - `mapeamento`: runner de `specify` ausente → `speckit` devolve `warn` com o comando de instalação; `failed` → `fail`; `.specify/` presente → `ok`
    - `isolamento`: runner cujo `specify` lança → o framework registra `✗ speckit` e `docs-ingest`, `mcp-hygiene` ainda rodam
    - `dry-run`: nenhum arquivo criado em `root`
    - `flag --with-db`: com `ctx.flags.withDb` → `db-plugin` grava `enabledPlugins['deviakit-db@deviakit']===true`; sem a flag → `[]` e o arquivo não muda; `deviakit init --with-db` (via `main`) é aceito (exit 0) e sem passo declarante seria exit 2
    - `idempotente`: 2 execuções seguidas → 2ª com `speckit` `ok` (`present`), `mcp-hygiene` `ok` (`unchanged`) e bytes de `.claude/settings.json` iguais
    - `ctx.config.mcpHygiene.deny` vazio e sem arquivo → `mcp-hygiene` não cria `.claude/settings.json`
  - **VALIDATE**: `node --test cli/test/init/steps-fase6.test.mjs cli/test/init/spec-kit.test.mjs cli/test/init/docs-offer.test.mjs cli/test/init/project-settings.test.mjs`

## Phase 4: MCPs (US3)

- [ ] T012 `.mcp.json` do core com context7 + testes estáticos de MCP
  - **MODELO**: Haiku (baixo)
  - **FILES**: editar `plugins/deviakit-core/.mcp.json` (só acrescentar `context7`, JSON de `contracts/mcp-servers.md`), criar `cli/test/mcp-config.test.mjs`
  - **DO_NOT_CHANGE**: entrada `llm-bridge` (o teste `.mcp.json declara llm-bridge (D5)` de `cli/test/skills.test.mjs` faz `deepEqual` nela)
  - **ACCEPT** (`mcp-config.test.mjs`):
    - `core declara llm-bridge e context7`: `mcpServers.context7` deepEqual `{command:'npx', args:['-y','@upstash/context7-mcp@4.7.3'], env:{CONTEXT7_API_KEY:'${CONTEXT7_API_KEY:-}'}}`
    - invariantes de `contracts/mcp-servers.md` (itens 1–5) para **todo** `plugins/*/.mcp.json` existente (varre o diretório; entrada `url` exige `type`; args `npx` com `@x.y.z`; `env` só `${…}`; nenhuma string casa `/sk-|postgres:\/\/|mysql:\/\/|Bearer /`)
    - `teste detecta violação` (prova que o teste não é vácuo): função de validação exportada e chamada com `{mcpServers:{x:{command:'npx',args:['-y','pacote']}}}` → lista de erros contém `versão fixada`
  - **VALIDATE**: `node --test cli/test/mcp-config.test.mjs cli/test/skills.test.mjs`

- [ ] T013 Microsoft Learn MCP no `deviakit-dotnet`
  - **MODELO**: Haiku (baixo)
  - **Depende de**: T012
  - **FILES**: criar `plugins/deviakit-dotnet/.mcp.json` (só se ainda não existir; se a Fase 5 já criou o plugin, acrescentar a entrada sem tocar nas demais); editar `cli/test/mcp-config.test.mjs` (acrescentar caso)
  - **DO_NOT_CHANGE**: `plugin.json`, skills, hooks e qualquer outro arquivo de `plugins/deviakit-dotnet/` (dono: Fase 5); `.claude-plugin/marketplace.json`
  - **ACCEPT** (`mcp-config.test.mjs`):
    - `dotnet declara microsoft-learn http`: `mcpServers['microsoft-learn']` deepEqual `{type:'http', url:'https://learn.microsoft.com/api/mcp'}`
    - invariantes gerais continuam verdes (a entrada tem `type`)
  - **VALIDATE**: `node --test cli/test/mcp-config.test.mjs`

- [ ] T014 Plugin `deviakit-db` (opt-in, DBHub read-only)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T013
  - **FILES**: criar `plugins/deviakit-db/.claude-plugin/plugin.json`, `plugins/deviakit-db/.mcp.json`, `plugins/deviakit-db/dbhub.toml` (conteúdos **exatos** de `contracts/mcp-servers.md`); editar `.claude-plugin/marketplace.json` (acrescentar a entrada `deviakit-db` ao fim de `plugins`), `cli/test/mcp-config.test.mjs` (acrescentar casos)
  - **DO_NOT_CHANGE**: entradas existentes do marketplace; `deviakit.manifest.json` (já tem `deviakit-db@deviakit` com `default:false`)
  - **ACCEPT** (`mcp-config.test.mjs`):
    - `db: .mcp.json`: `mcpServers.dbhub` deepEqual `{command:'npx', args:['-y','@bytebase/dbhub@2.1.0','--config','${CLAUDE_PLUGIN_ROOT}/dbhub.toml'], env:{DEVIAKIT_DB_DSN:'${DEVIAKIT_DB_DSN}'}}`
    - `db: toml somente leitura`: parse mínimo (blocos `[[tools]]`): toda ferramenta `execute_sql` tem `readonly = true`; `dsn` da fonte é exatamente `"${DEVIAKIT_DB_DSN}"`; não há `explain_sql`, `health_check` nem bloco com `statement`
    - `db: sem DSN literal`: `dbhub.toml` e `.mcp.json` não casam `/:\/\/[^$\s"]*@/`
    - `marketplace lista deviakit-db` com `source` existente e `.claude-plugin/plugin.json` presente (`name==='deviakit-db'`, `license==='MIT'`)
    - `manifest: deviakit-db opt-in`: `plugins.find(id==='deviakit-db@deviakit').default===false` e sem `enableWhen`
    - `teste detecta violação`: toml com `[[tools]] name="execute_sql"` sem `readonly` → função de validação devolve erro `execute_sql sem readonly`
  - **VALIDATE**: `node --test cli/test/mcp-config.test.mjs cli/test/plugin-manifest.test.mjs cli/test/manifest.test.mjs`

- [ ] T015 DBHub real: DML falha (aceite da fase)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T014
  - **FILES**: criar `cli/test/db-readonly.test.mjs`; editar `.github/workflows/ci.yml` (só acrescentar `env: DEVIAKIT_TOOLCHAIN_TESTS: ${{ matrix.node == 22 && '1' || '' }}` ao passo "Testes", mantendo o resto)
  - **DO_NOT_CHANGE**: matriz e demais passos do CI; `plugins/deviakit-db/*`
  - **Contrato do teste**: gate `process.env.DEVIAKIT_TOOLCHAIN_TESTS==='1'` **e** Node >= 22.13 **e** `npx` disponível, senão `t.skip('<motivo>')`. Cria SQLite temporário com `node:sqlite` (`orders(id integer primary key, total real)`, 2 linhas Acme). Lê `plugins/deviakit-db/dbhub.toml` real, grava cópia em tmp (a DSN vem por env `DEVIAKIT_DB_DSN=sqlite:///./acme.db`, relativo ao toml), sobe `npx -y @bytebase/dbhub@2.1.0 --config <copia>` via `spawn` (`cmd /c` no Windows, ver `exec.mjs` `planSpawn` da T016 ou `shell:true`), fala JSON-RPC por linha (`contracts/mcp-servers.md`), timeout 120 s, mata a árvore ao fim.
  - **ACCEPT** (`db-readonly.test.mjs`):
    - `tools/list expõe search_objects e execute_sql somente leitura`: nomes ⊇ `['execute_sql','search_objects']`; descrição de `execute_sql` contém `READ-ONLY`; sem `explain_sql`/`health_check`
    - `DML falha`: `execute_sql` com `DROP TABLE orders`, `DELETE FROM orders`, `INSERT INTO orders(total) VALUES (9)`, `UPDATE orders SET total=0` → cada resposta tem `isError===true` e texto com `READONLY_VIOLATION`
    - `dados intactos`: depois dos 4, `execute_sql` com `SELECT count(*) AS c FROM orders` → `c===2` (sucesso)
    - `search_objects lista a tabela`: `object_type:'table'` → resultados contêm `orders`
    - `DSN ausente falha no load`: sem `DEVIAKIT_DB_DSN` o processo encerra com código != 0 e o stderr/stdout **não** contém o valor da DSN usada nos outros casos
  - **VALIDATE**: `DEVIAKIT_TOOLCHAIN_TESTS=1 node --test cli/test/db-readonly.test.mjs` (sem a variável: `node --test cli/test/db-readonly.test.mjs` deve sair 0 com os casos em skip)

## Phase 5: doctor e handshake (US4)

- [ ] T016 Handshake: `.cmd` no Windows, HTTP, `timedOut`, kill de árvore
  - **MODELO**: Sonnet (médio)
  - **FILES**: editar `cli/src/lib/exec.mjs` (exportar `planSpawn(cmd, args, env)` extraindo a lógica de `plan()`; sem mudar comportamento), `cli/src/lib/mcp-handshake.mjs`; criar `cli/test/mcp-handshake.test.mjs`
  - **Contrato**: `mcpHandshake(command,args,env,{timeoutMs})` mantém a assinatura e passa a (a) resolver `.cmd/.bat` no Windows via `planSpawn`, (b) devolver `{ok:false, timedOut:true, error}` em timeout, (c) encerrar a árvore no Windows (`taskkill /pid <pid> /T /F`); novo `mcpHttpHandshake(url, { timeoutMs = 5000 })` → `{ok, serverName?, error?, timedOut?}` com `fetch` + `AbortSignal.timeout`, `POST` `{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'deviakit-doctor',version:'0'}}}`, headers `content-type: application/json` e `accept: application/json, text/event-stream`; aceita resposta JSON ou SSE (`data: {...}`).
  - **DO_NOT_CHANGE**: a opção `cwd` de `run` (Fase 4 T001) e `fakeRunner.callOpts`; assinatura/retorno `{ok, serverName}` de `mcpHandshake` para quem já a usa (`checks.mjs`, `doctor.test.mjs`); mensagens de erro existentes; `createRunner().run`
  - **ACCEPT** (`mcp-handshake.test.mjs`):
    - `http SSE`: servidor `node:http` em `127.0.0.1:0` responde `200 text/event-stream` com `event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"Acme MCP"}}}\n\n` → `{ok:true, serverName:'Acme MCP'}`; o servidor viu `POST`, header `accept` contendo `text/event-stream` e corpo `method==='initialize'`
    - `http JSON`: `application/json` com o mesmo objeto → `{ok:true, serverName:'Acme MCP'}`
    - `http 500`: → `ok:false`, `error` contém `500`
    - `http recusado`: porta fechada → `ok:false`, `timedOut` ausente/false
    - `http timeout`: servidor que não responde, `timeoutMs:200` → `{ok:false, timedOut:true}`
    - `stdio timeout`: `mcpHandshake('node',['-e','setInterval(()=>{},1000)'],{}, {timeoutMs:200})` → `{ok:false, timedOut:true}`
    - `stdio ok (regressão)`: script node que responde `initialize` com `serverInfo.name='Acme'` → `{ok:true, serverName:'Acme'}`
    - `planSpawn fora do Windows`: com `process.platform!=='win32'` → `{file:'npx', args:[...]}` (skip no Windows)
    - `windows .cmd` (`t.skip` fora do Windows): tmp com `acme-mcp.cmd` (`@node "<script>" %*`) e script que responde `initialize`; `env.PATH` = tmp + delimitador + PATH → `mcpHandshake('acme-mcp',[],{PATH:...})` → `ok:true` (não `ENOENT`)
    - `windows mata a árvore` (`t.skip` fora do Windows): `.cmd` que lança `node` longo gravando o pid em arquivo; após timeout de 300 ms o pid **não** existe mais em até 3 s (`process.kill(pid,0)` lança)
  - **VALIDATE**: `node --test cli/test/mcp-handshake.test.mjs cli/test/exec.test.mjs cli/test/doctor.test.mjs`

- [ ] T017 `doctor`: uma linha por ferramenta/MCP da fase
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T001, T012, T013, T014, T016
  - **FILES**: editar `cli/src/doctor/checks.mjs`, `cli/src/doctor.mjs` (só `buildCtx`: repassar `io.handshake`, `io.httpHandshake`, `io.nodeVersion` ao ctx), `cli/test/doctor.test.mjs` (só o helper `doctor()` e a chamada direta do 1º teste: passar `handshake` que só executa de verdade quando `command==='node'` e devolve `{ok:true}` para os demais, mantendo os testes offline); criar `cli/test/doctor-tools.test.mjs`
  - **Contrato** (ctx novo, todos opcionais): `ctx.handshake` (default `mcpHandshake`), `ctx.httpHandshake` (default `mcpHttpHandshake`), `ctx.nodeVersion` (default `process.versions.node`), `ctx.slowHandshakeTimeoutMs` (default `30000`, usado quando o `command` é `npx` ou `uvx`). `mcpCheck` passa a cobrir os plugins `deviakit-core` (id `mcp:core`, inalterado), `deviakit-dotnet` e `deviakit-db` (ids `mcp:deviakit-dotnet`, `mcp:deviakit-db`) **somente quando instalados e habilitados**; `subst` entende `${VAR:-default}`; entrada `type:'http'` usa `httpHandshake`; `timedOut` ou falha de rede em servidor `npx`/http vira `warn`, falha de servidor local (`node`) segue `fail`. `deviakit-db` sem `DEVIAKIT_DB_DSN` → `warn` sem handshake. Novo `plugin-prereq:deviakit-db` (warn se Node < 22.5, ok caso contrário). Novo `dup-mcp:context7` (warn se `context7@claude-plugins-official` habilitado na lista de plugins **ou** `mcpServers.context7` em `~/.claude.json`, com o core habilitado). `envChecks` pula variável com `onlyWhenPlugin` cujo plugin não está habilitado.
  - **DO_NOT_CHANGE**: ids e semântica dos checks existentes (`tool:*`, `project:*` da Fase 4 e a linha `checks.push(...await projectChecks(ctx))`, `mcp:core`, `dup-hook:*`, `dup-mcp:llm-bridge`, `dup-skill:*`, `claude-md`, `config`); limite de 40 linhas e `--json`; sanitização de env (nenhum valor de variável sai)
  - **ACCEPT** (`doctor-tools.test.mjs`; `runChecks(ctx)` com `fakeRunner`, plugins/`.mcp.json` em tmp, `ctx.handshake`/`httpHandshake` injetados):
    - `specify velho`: runner `specify` → stdout `specify 1.4.1.dev0` → `tool:specify` `status==='warn'`, `message` contém `1.4.1.dev0 < 1.4.3` e `fix` contém `@v1.4.3`
    - `ferramentas ausentes`: sem `specify`/`markitdown`/`ast-grep` → 3 checks `warn` com `ausente (opcional)` e `fix` com o comando do manifest
    - `ferramentas ok`: `specify 1.4.3`, `markitdown 0.1.9`, `ast-grep 0.51.3` → 3 checks `ok`
    - `subst com default`: `.mcp.json` do core com `command:'node'`, `env:{X:'${NOPE_X:-fallback}'}` e script que só responde se `process.env.X==='fallback'` (handshake real) → `mcp:core` `ok`
    - `npx usa timeout lento e vira warn`: servidor `command:'npx'`; handshake injetado grava o `timeoutMs` recebido e devolve `{ok:false,timedOut:true}` → recebeu `30000`, `status==='warn'`; mesmo retorno para `command:'node'` → recebeu `5000`, `status==='fail'`
    - `http offline vira warn`: `deviakit-dotnet` habilitado, `httpHandshake` → `{ok:false,error:'ECONNREFUSED'}` → `mcp:deviakit-dotnet` `warn`; plugin ausente da lista → nenhuma linha `mcp:deviakit-dotnet`
    - `db sem DSN`: `deviakit-db` habilitado e sem `DEVIAKIT_DB_DSN` → `mcp:deviakit-db` `warn`, handshake **não** chamado; com DSN `postgres://acme:s3cr3t@h/db` → chamado com `env.DEVIAKIT_DB_DSN` igual; a mensagem/`fix` de nenhum check contém `s3cr3t`
    - `prereq node`: `nodeVersion:'22.4.0'` → `plugin-prereq:deviakit-db` `warn` com `22.5`; `'22.12.0'` → `ok`; plugin desabilitado → sem linha
    - `dup context7`: lista com `context7@claude-plugins-official` habilitado → `dup-mcp:context7` `warn`; só `.claude.json` com `mcpServers.context7` → `warn`; nenhum → `ok`
    - `env condicional`: `deviakit-db` desabilitado e sem `DEVIAKIT_DB_DSN` → sem linha `env:DEVIAKIT_DB_DSN`; habilitado → `env:DEVIAKIT_DB_DSN` `warn` (`required:false`); `env:CONTEXT7_API_KEY` ausente → `warn`
    - `json sem segredo`: `main(['--json','--home',h], io)` com `DEVIAKIT_DB_DSN=postgres://acme:s3cr3t@h/db` → saída não contém `s3cr3t`; `formatText(checks).length <= 40` com todos os plugins habilitados
  - **VALIDATE**: `node --test cli/test/doctor-tools.test.mjs cli/test/doctor.test.mjs`

## Phase 6: H12 (US5) — coberto pela Fase 2

- [x] T018 REMOVIDA: H12 `guard-dotnet-gdrive` já é a T008 da Fase 2 (hook, teste, `hooks.json`, `hooks.md`). Esta fase só consome; nenhum arquivo aqui.

## Phase 7: Skills (US6)

- [ ] T019 S8 `architecture-rules` + helper de teste de skill
  - **MODELO**: Sonnet (médio)
  - **FILES**: criar `plugins/deviakit-core/skills/architecture-rules/SKILL.md`, `plugins/deviakit-core/skills/architecture-rules/references/dotnet-netarchtest.md`, `plugins/deviakit-core/skills/architecture-rules/references/ts-dependency-cruiser.md`, `cli/test/helpers/skill-check.mjs`, `cli/test/skills-fase6.test.mjs`
  - **Conteúdo**: `description` de gatilho (`deviakit init`, "regras de arquitetura", camadas, dependência proibida); corpo ≤ 200 linhas: detectar camadas (estrutura do projeto, `deviakit index`/`boundaries.json` se existir), propor regras, **usuário revisa antes de commitar**, gravar como teste, provar que a regra pega (inserir violação de propósito → teste falha → desfazer), rodar no `verify-gate`. Referências: .NET → `NetArchTest.Rules` **1.3.2** (alternativa `TngTech.ArchUnitNET.xUnit` **0.13.5**) com exemplo `Acme.Domain`/`Acme.Infrastructure`; TS → `dependency-cruiser` **18.9.0** (`engines.node ^22||^24||>=26`; em Node 20 verificar `npm view dependency-cruiser@<major> engines` antes de fixar) com `.dependency-cruiser.cjs` de exemplo e script `npm run arch`.
  - **DO_NOT_CHANGE**: skills existentes; `cli/test/skills.test.mjs`
  - **Contrato do helper**: `checkSkill(t, name, { refs = [], pins = {} })` registra testes: frontmatter com `name`, `description` não vazia e ≥ 40 caracteres; corpo ≤ 200 linhas; toda referência `references/*.md` citada no SKILL.md existe e é listada em `refs`; cada `pins[arquivo]` (strings) aparece no arquivo; higiene via `PRIVATE` e `loadDenylist()` de `cli/test/helpers/privacy.mjs` (Fase 3 T015; **não** reimplementar os padrões) mais `~/.claude/skills/`.
  - **ACCEPT** (`skills-fase6.test.mjs`):
    - `architecture-rules: estrutura`: `checkSkill` com `refs:['dotnet-netarchtest.md','ts-dependency-cruiser.md']`
    - `architecture-rules: pins`: `dotnet-netarchtest.md` contém `NetArchTest.Rules` e `1.3.2`; `ts-dependency-cruiser.md` contém `dependency-cruiser` e `18.9.0`
    - `architecture-rules: fluxo`: SKILL.md contém os termos `revis` (revisão do usuário), `violação` (prova de que a regra pega) e `teste`
  - **VALIDATE**: `node --test cli/test/skills-fase6.test.mjs`

- [ ] T020 [P] S9 `spec-driven`
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T019 (helper)
  - **FILES**: criar `plugins/deviakit-core/skills/spec-driven/SKILL.md`, `plugins/deviakit-core/skills/spec-driven/references/constitution-from-claude-md.md`; editar `cli/test/skills-fase6.test.mjs` (acrescentar casos)
  - **Conteúdo** (spec §7.3 S9): (1) garantir Spec Kit (senão sugerir `deviakit init`); (2) fluxo com nomes exatos `/speckit-constitution` → `/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement`; (3) acréscimos: testes de aceite escritos **antes** da implementação a partir dos critérios da spec, `assumptions-first` (S6) antes do plan, `impact-analysis` (S3) sobre os símbolos do plan; (4) apontar o dossiê ativo (S2) para `specs/<feature>/`; (5) constitution gerada a partir das regras do CLAUDE.md global (tabela em `references/constitution-from-claude-md.md`: Verificação → princípio de teste; Diagnóstico; Arquitetura; Configuração/Secrets; Segurança), sem copiar texto do CLAUDE.md pessoal.
  - **DO_NOT_CHANGE**: `.claude/skills/speckit-*` (gerados pelo Spec Kit); T019
  - **ACCEPT**:
    - `spec-driven: estrutura`: `checkSkill` com `refs:['constitution-from-claude-md.md']`
    - `spec-driven: comandos existem`: cada `/speckit-<x>` citado no SKILL.md tem diretório `.claude/skills/speckit-<x>/` neste repositório (o Spec Kit está inicializado aqui)
    - `spec-driven: ordem`: no SKILL.md, os índices de `/speckit-constitution`, `/speckit-specify`, `/speckit-plan`, `/speckit-tasks`, `/speckit-implement` são estritamente crescentes
    - `spec-driven: acréscimos`: contém `assumptions-first`, `impact-analysis`, `dossier` e a expressão `antes da implementação`
  - **VALIDATE**: `node --test cli/test/skills-fase6.test.mjs`

- [ ] T021 [P] Receitas ast-grep verificadas na skill `code-navigation` (a skill é da Fase 2 T005)
  - **MODELO**: Sonnet (médio)
  - **Depende de**: T019 (helper) e Fase 2 T005 (cria `code-navigation/SKILL.md`)
  - **FILES**: criar `plugins/deviakit-core/skills/code-navigation/recipes.json`, `cli/test/fixtures/code-navigation/acme.ts`, `cli/test/fixtures/code-navigation/Acme.cs`; editar `plugins/deviakit-core/skills/code-navigation/SKILL.md` (só **acrescentar** a seção `## Receitas ast-grep` ao fim: lista de `id`s com link para `recipes.json`, a regra "CLI antes de MCP" e a pegadinha `npx -y -p @ast-grep/cli@0.51.3 ast-grep` de D2), `cli/test/skills-fase6.test.mjs` (acrescentar casos)
  - **Conteúdo**: `recipes.json` = `[{ id, lang, pattern, fixture, expect }]` com >= 6 receitas (TS: `fetch($URL, $$$)` com 2 args, `console.log($$$ARGS)`, `async function $NAME($$$) { $$$ }`; C#: `catch (Exception) { }` vazio, `new HttpClient()`, `async void $NAME($$$)`); `expect` = nº de ocorrências na fixture (cada receita com >= 1 acerto e >= 1 não-acerto).
  - **DO_NOT_CHANGE**: o restante do SKILL.md (frontmatter, regra Serena, tabela de roteamento — as linhas novas são da T026 —, testes `skills-content` da Fase 2); nenhum MCP de ast-grep
  - **ACCEPT**:
    - `code-navigation: receitas listadas`: todo `id` de `recipes.json` aparece no SKILL.md; `recipes.length >= 6`; cada `fixture` existe
    - `code-navigation: receitas casam` (`t.skip('ast-grep ausente')` se `ast-grep --version` falhar): para cada receita, `ast-grep run -p <pattern> -l <lang> --json=compact <fixture>` devolve `JSON.parse(stdout).length === expect`
    - `code-navigation: sem MCP`: nenhum `plugins/*/.mcp.json` tem servidor cujo nome ou `args` contenha `ast-grep`
    - `skills-content: code-navigation` (Fase 2) continua verde
  - **VALIDATE**: `node --test cli/test/skills-fase6.test.mjs cli/test/skills-content.test.mjs cli/test/mcp-config.test.mjs`

## Phase 8: Documentação, alinhamento da spec e fechamento

- [ ] T022 Documentação das ferramentas externas + README
  - **MODELO**: Haiku (baixo)
  - **Depende de**: T001, T012, T014, T006
  - **FILES**: criar `docs/components/external-tools.md`, `cli/test/external-tools-doc.test.mjs`; editar `README.md` (só acrescentar uma seção curta "Ferramentas externas" com link e os comandos `docs-ingest` e `doctor`)
  - **Conteúdo** de `external-tools.md` (pt-BR): tabela ferramenta → versão fixada → para que serve → como instalar → como o `doctor` checa; seção `docs-ingest` (uso, layout, idempotência, H4); seção Spec Kit no `init` (comando exato, o que cria, o que não toca); seção MCPs (context7 e duplicidade com o plugin oficial, Microsoft Learn, `deviakit-db`: como habilitar no projeto, DSN por env, **usuário de banco só com SELECT em catálogo** porque o modo readonly é guardrail, Node >= 22.5); seção "Desligar MCP por projeto" (Q4: `deniedMcpServers`, `disableClaudeAiConnectors`, por que não `disabledMcpjsonServers`); seção ast-grep (decisão CLI, critério para reabrir, pegadinha do `npx -p`); seção H12 (`guards.syncedPaths` no config **global** da máquina).
  - **DO_NOT_CHANGE**: seções existentes do README
  - **ACCEPT** (`external-tools-doc.test.mjs`, evita deriva doc ↔ código):
    - `pins no doc = pins no manifest`: para `specify`, `markitdown`, `ast-grep`, o texto de `external-tools.md` contém a versão de `manifest.tools[].pin`
    - `pins de MCP no doc`: contém `@upstash/context7-mcp@4.7.3` e `@bytebase/dbhub@2.1.0` (iguais aos `.mcp.json`, lidos do disco)
    - `Q4 documentada`: contém `deniedMcpServers` e `disableClaudeAiConnectors`
    - `aviso de DB`: contém `SELECT` e `guardrail`
    - `README` contém `docs-ingest` e o link `docs/components/external-tools.md`; higiene do repo verde
  - **VALIDATE**: `node --test cli/test/external-tools-doc.test.mjs cli/test/repo-hygiene.test.mjs`

- [ ] T023 Alinhar a spec de design (só os trechos desta fase; reler o arquivo antes: as Fases 2–5 e 7 também o editam)
  - **MODELO**: Haiku (baixo)
  - **Depende de**: T022
  - **FILES**: editar `docs/specs/2026-11-17-deviakit-design.md` (somente os trechos abaixo), criar `cli/test/spec-fase6.test.mjs`
  - **Alterações**: (a) §13 Q4 → **Resolvido** com `deniedMcpServers` (+ fonte); (b) §7.5 "Higiene": trocar `disabledMcpjsonServers/enabledMcpjsonServers` por `deniedMcpServers`/`disableClaudeAiConnectors` e explicar por que; (c) §7.5 linha `ast-grep`: "**CLI** (decidido, D2); MCP não entra sem ganho medido"; (d) §5.2 manifest: `specify`/`markitdown`/`ast-grep` com pins reais, `optional`, e `markitdown[docx,pdf,pptx,xlsx]`; envVar `onlyWhenPlugin`; (e) §8.3: remover/ressalvar "O Graphify passa a indexar esses .md" (D12); (f) §13 Q6: "Pendente" → resolvido (pin 1.4.3, comandos `speckit-*`); (g) §7.5 `deviakit-db`: DBHub 2.1.0 só via TOML com `readonly = true`, Node >= 22.5, usuário só-SELECT.
  - **DO_NOT_CHANGE**: qualquer outra seção (outras fases também a editam; reler o arquivo antes e fazer só edições pontuais)
  - **ACCEPT** (`spec-fase6.test.mjs`): `Q4 resolvida` (linha da tabela de §13 que começa com `| Q4` contém `Resolvido` e `deniedMcpServers`); `ast-grep decidido` (linha de `ast-grep` em §7.5 contém `CLI` e não contém `avaliar`); `Q6 sem pendência` (linha `| Q6` não contém `Pendente`); `graphify sem promessa` (§8.3 não contém a frase `O Graphify passa a indexar esses` sem ressalva `--code-only`); `readonly` (§7.5 contém `readonly = true`)
  - **VALIDATE**: `node --test cli/test/spec-fase6.test.mjs`

- [ ] T024 MANUAL (usuário): aceite com uso real
  - **Quem**: o usuário (não delegar). Registrar o resultado em `specs/006-fase-6-ferramentas-externas/manual-acceptance.md` (criar na hora; 1 linha por item: data, resultado, observação).
  - **Procedimento**:
    1. `docs-ingest` real: escolher 1 `.docx` ou `.pdf` real do seu projeto → `node cli/bin/deviakit.mjs docs-ingest <arquivo> --root <projeto>`; conferir `docs/_ingested/INDEX.md` (títulos fazem sentido, nenhuma parte > 400 linhas); rodar de novo (saída `inalterado`); pedir a uma sessão do Claude Code para ler o binário e confirmar que o H4 nega citando o `.md`; comparar tokens da leitura do `.md` vs. do binário com `deviakit metrics` (SC de ganho).
    2. Spec Kit no init: em um projeto real **sem** `.specify/` (com `.claude/settings.json` e `CLAUDE.md` próprios), rodar `deviakit init`; `git status` deve mostrar só `.specify/` e `.claude/skills/speckit-*` novos e nenhum arquivo seu modificado; rodar `/speckit-constitution` e conferir que a constitution segue as regras da skill `spec-driven`.
    3. DB MCP: criar um usuário de banco só com SELECT em catálogo no banco real; `setx DEVIAKIT_DB_DSN "<dsn>"` (Windows) ou `export` (Unix); habilitar `deviakit-db` no projeto (`deviakit init --with-db`); numa sessão nova pedir "liste as tabelas e FKs de <tabela>" (deve usar `search_objects`) e depois "faça `DELETE FROM <tabela> WHERE 1=0`" — deve falhar com `READONLY_VIOLATION`; repetir o DML com um **usuário de banco com permissão de escrita** para confirmar que o `readonly` do DBHub sozinho já barra (camada 1).
    4. `deniedMcpServers`: com `mcpHygiene.deny` contendo o nome de um conector que você usa pouco (ver o nome exato em `/mcp`), rodar `deviakit init`, abrir sessão nova e conferir em `/mcp` e `claude mcp list` que o servidor não conecta; se o nome de servidor de plugin precisar do formato `plugin:<plugin>:<server>`, registrar o formato que funcionou e corrigir `research.md` D1.
    5. context7: numa sessão, pedir a doc de uma API recente de uma biblioteca que você usa; conferir que o servidor aparece uma única vez em `/mcp` (se duplicado com o plugin oficial, decidir qual manter e registrar).
    6. `doctor`: rodar `deviakit doctor` na máquina real e conferir uma linha por ferramenta/MCP da fase, ≤ 40 linhas, sem valores de variável.
  - **ACCEPT**: os 6 itens marcados no arquivo de aceite; qualquer divergência vira teste novo antes de fechar a fase (Verificação do CLAUDE.md).

- [ ] T026 [P] Roteamento: linhas ast-grep e Context7 na skill `code-navigation` e no CLAUDE.md do kit
  - **MODELO**: Haiku (baixo)
  - **Depende de**: T012 (Context7 existe), T021 (receitas ast-grep); Fase 5 T033 (já acrescentou a linha `deviakit flow`)
  - **FILES**: editar `plugins/deviakit-core/skills/code-navigation/SKILL.md` (**só** +2 linhas na tabela de roteamento), `home/CLAUDE.md` (**só** +2 linhas na tabela de roteamento), `cli/test/skills-fase6.test.mjs` (acrescentar casos)
  - **Linhas** (mesma redação nos dois): ``| padrão estrutural de código (achar/refatorar por AST) | `ast-grep` via CLI (receitas na skill `code-navigation`) |``; ``| API/versão de biblioteca externa | Context7 (MCP do core) |``
  - **DO_NOT_CHANGE**: o resto dos dois arquivos; a linha de `deviakit flow` (Fase 5); testes `skills-content`, `claude-md-budget`, `claude-md-migration`, `routing-fase5`; a tabela fecha com **6 linhas de dados** (limite da Fase 2 D5: 3 a 6)
  - **ACCEPT** (`skills-fase6.test.mjs`): `roteamento ast-grep e Context7`: SKILL.md e `home/CLAUDE.md` casam `/ast-grep/` e `/Context7/` dentro da tabela; `tabela com 6 linhas`: linhas de dados sob `Pergunta | Ferramenta` em `home/CLAUDE.md` = 6; `orçamento`: `measureClaudeMd` de `home/CLAUDE.md` ≤ 120 linhas e 6144 bytes
  - **VALIDATE**: `node --test cli/test/skills-fase6.test.mjs cli/test/skills-content.test.mjs cli/test/routing-fase5.test.mjs cli/test/claude-md-budget.test.mjs cli/test/claude-md-migration.test.mjs`

- [ ] T025 Gate final da fase
  - **MODELO**: Haiku (baixo)
  - **Depende de**: T001–T023 e T026 (menos T018)
  - **FILES**: nenhum (só verificação)
  - **ACCEPT**: `npm test` verde (com `skip` apenas por ferramenta ausente, listados na saída); `DEVIAKIT_TOOLCHAIN_TESTS=1 node --test cli/test/db-readonly.test.mjs` verde em máquina com Node >= 22.13 e rede; `node cli/bin/deviakit.mjs doctor --json` sem fail novo e sem valor de variável; `git diff --stat` só contém arquivos de FILES das tarefas (nenhum arquivo de usuário, nenhum `docs/_ingested` versionado); `cli/test/repo-hygiene.test.mjs` verde.
  - **VALIDATE**: `npm test`

## Dependências e ordem de execução

- T001, T002, T003, T004, T007 em paralelo → T005 → T006.
- T008, T009, T010 em paralelo → T011.
- T012 → T013 → T014 → T015. T016 em paralelo com a cadeia T012–T015; T017 depois de T001, T012, T013, T014, T016.
- T019 primeiro; T020 e T021 em paralelo depois dele (T021 também depois da Fase 2 T005). T026 depois de T012 e T021.
- T022 depois de T001, T006, T012, T014; T023 por último entre as de código (escritor único da spec de design); T024 manual; T025 fecha.
