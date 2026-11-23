# Contrato — verificador de stack (H10)

Dono: Fase 3. Estendido por: Fase 5 (verificadores de adapter, comandos por stack), Fase 7
(seleção de testes afetados). Núcleo MUST NOT conhecer detalhes de stack.

## Arquivos

```
plugins/deviakit-core/hooks/lib/verifiers/
├─ index.mjs    # registro, resolveGroups, typecheckCommands, fallbackTestCommands, expandOverride
├─ run.mjs      # runCommand(cmd, {timeoutMs, maxBytes}) e summarize(lines, max)
├─ node.mjs     # verificador Node/TS
└─ dotnet.mjs   # verificador .NET
```

## Módulo verificador (`export default`)

```js
{
  id: 'node' | 'dotnet' | string,          // único; chave em verifyGate.commands
  extensions: ['.js', '.mjs', ...],        // minúsculas, com ponto
  // Diretório do projeto do arquivo (marcador mais próximo subindo até root), ou null.
  detect(file, { root }) -> string | null,
  // Comandos de typecheck para os arquivos de um projeto. [] = nada a checar.
  typecheck({ projectDir, files, root, artifactsDir }) -> Command[],
  // Comandos de teste do fallback §8.2 (sem testmap). [] = sem runner detectado.
  tests({ projectDir, files, root, artifactsDir }) -> Command[],
  // Só as linhas de erro da saída de um comando que falhou (sem truncar).
  failures(command, { stdout, stderr, code }) -> string[],
}
```

- `file`, `projectDir`, `root`: caminhos absolutos nativos (`path.resolve`).
- Funções síncronas, sem rede, sem escrever fora de `artifactsDir`. `detect`/`typecheck`/`tests`
  MUST NOT executar processo (só ler o disco); quem executa é o núcleo.

## Command

```js
{
  stack: 'node',                  // = verificador.id
  kind: 'typecheck' | 'tests',
  cwd: '<abs>',
  argv: ['<exe>', ...args],       // exe = process.execPath ou nome no PATH ('dotnet'); sem shell
  label: 'node --test',           // curto, pt-BR/neutro, vai para o cabeçalho do resumo
  reason: 'fallback: scripts.test usa node --test',
}
```

Mesma forma de `Selection.commands` da Fase 7 (`specs/007-fase-7-mapa-testes/research.md` D9),
mais `kind`/`label`.

## Núcleo (`index.mjs`)

```js
export const VERIFIERS;                                   // [dotnet, node] (ordem = desempate)
export function resolveGroups(files, { root, verifiers = VERIFIERS })
  -> [{ verifier, projectDir, files: [abs...] }]          // arquivos sem stack/fora do root saem
export function typecheckCommands(groups, ctx) -> Command[]
export function fallbackTestCommands(groups, ctx) -> Command[]  // Fase 7 troca por selectTests
export function expandOverride(argvTemplate, { projectDir, files, artifactsDir }) -> string[]
export function normalizeCommand(cmd) -> Command   // kind ausente → 'tests'; label ausente → argv[0..1]
export function artifactsDirFor(root) -> string    // os.tmpdir()/deviakit-artifacts/<sha1 12>
// Em verify-gate.mjs (não exportado): testCommandsFor(groups, ctx) = fallbackTestCommands(groups, ctx)
// H10 chama testCommandsFor com UM grupo por vez ([group]): "typecheck do grupo antes dos testes do grupo".
```

Helpers por stack exportados (contrato público; a Fase 7 monta o argv dos testes selecionados com
eles em vez de reimplementar resolução de binário ou flags):

```js
// verifiers/node.mjs
export function localBin(projectDir, pkgName) -> string | null
//   caminho absoluto do bin local (campo `bin` do package.json do pacote em node_modules); null se ausente
// verifiers/dotnet.mjs
export function testArgv(testProject, artifactsDir) -> string[]
//   ['dotnet','test',<testProject>,'-nologo','--artifacts-path',<artifactsDir>,'--logger','console;verbosity=minimal']
```

- `ctx = { root, artifactsDir, config }`. Override: `config.verifyGate.commands[stack].typecheck|
  tests` (array de strings) substitui os comandos daquele `kind`; `null` desliga; `{project}` →
  `projectDir`, `{artifacts}` → `artifactsDir`, `{files}` → expande para N argumentos.
- Ordem de execução no H10: todos os `typecheck` do grupo; se algum falhar, os `tests` do mesmo
  grupo não rodam; grupos independentes rodam em sequência (orçamento único).
- Executável ausente (`ENOENT`) → comando marcado `skipped` (log), não é falha.

## `run.mjs`

```js
runCommand(cmd, { timeoutMs, maxBytes = 1_048_576, env })
  -> { code, stdout, stderr, timedOut, skipped, durationMs }
summarize(header, blocks, max = 30) -> string   // ≤ max linhas no total, incluindo cabeçalho;
                                                // excedente vira "… +N linhas omitidas"
```

- `spawn(argv[0], argv.slice(1), { cwd, windowsHide: true, shell: false, detached: posix })`.
- Timeout → mata a árvore (Windows `taskkill /pid <pid> /T /F`; POSIX `process.kill(-pid,'SIGKILL')`).
- Remove sequências ANSI e `\r` antes de devolver.

## Alinhamento com a Fase 7 (`specs/007-fase-7-mapa-testes/research.md` D9)

- Ponto de troca: em `hooks/verify-gate.mjs`, os comandos de teste vêm de **uma** chamada,
  `testCommandsFor(groups, ctx)`, definida no próprio H10 e que hoje só devolve
  `fallbackTestCommands(groups, ctx)`. A Fase 7 troca o corpo dessa função por `selectTests({ root,
  changedFiles, config, testmap })` e usa `Selection.commands`.
- `Selection.commands` (`{stack, cwd, argv, reason, estimatedMs}`) é aceito como `Command`: `kind`
  ausente = `'tests'`; `label` ausente = `argv.slice(0, 2)` unido por espaço; `estimatedMs` ignorado.
- **Divergência resolvida (reconciliação 2026-11-23)**: a Fase 7 chamava a função de fallback de
  `fallbackCommands` e previa `test-fallback.mjs`. O nome fixado é `fallbackTestCommands` (exportado por
  `lib/verifiers/index.mjs`) e **não existe** `test-fallback.mjs`: o fallback vive em
  `verifiers/index.mjs` + módulos por stack. A Fase 7 já adotou este nome (`research.md` dela, D9).
- **Identificador de stack**: `Command.stack` é o `id` do verificador (`'node'`, `'dotnet'`), a chave de
  `verifyGate.commands` e o que o H10 usa para achar o `failures` certo. Quem monta `Command` fora de um
  verificador (Fase 7) MUST usar esses ids (TS → `'node'`), nunca rótulos próprios.
- **`cwd`**: sempre caminho absoluto.
- **Override do usuário vence**: `verifyGate.commands[stack].tests` (array ou `null`) substitui também a
  seleção por testmap daquele stack; a Fase 7 só atua quando não há override (`config` vai em `ctx`).

## Extensão pelas fases seguintes

- **Fase 5**: novo verificador = novo módulo + 1 linha em `VERIFIERS` (ou registro vindo do
  adapter); comandos de adapter via `verifyGate.commands`.
- **Fase 7**: o corpo de `testCommandsFor([group], ctx)` passa a chamar
  `selectTests({ root, changedFiles: group.files, config: ctx.config, artifactsDir: ctx.artifactsDir, testmap })`;
  em modo fallback devolve exatamente `fallbackTestCommands([group], ctx)`.
- MUST NOT mudar: forma de `Command`, assinatura de `failures`, limite de 30 linhas, protocolo do
  Stop (`contracts/hook-io.md`).
