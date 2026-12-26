# verify-gate (H10)

Hook `Stop` do plugin `aidevkit-core`. Antes de o turno terminar, roda o verificador do stack
(typecheck + testes) sobre o que a IA alterou e, se falhar, devolve o erro para ela corrigir no mesmo turno.

## Fluxo

1. **H9 change-tracker** (PostToolUse `Edit|Write|MultiEdit`) acrescenta cada arquivo alterado a `~/.claude/aidevkit/state/<session_id>.changed`.
2. No `Stop`, H10 lê as linhas ainda não verificadas (cursor em `<session_id>.verify.json`), agrupa por projeto/stack e roda, por grupo, typecheck e depois testes. Se o typecheck do grupo falha, os testes dele não rodam.
3. Resultado:
   - aprovado: avanço o cursor, zero a rodada;
   - falha: `decision: block` com `reason` de no máximo 30 linhas (só erros, sem ANSI); a IA corrige e tenta terminar de novo;
   - falha além de `maxRounds`: libera com aviso (`systemMessage`); as alterações continuam pendentes e o próximo turno re-verifica;
   - estouro de tempo: libera com aviso, não conta rodada.
4. Rodada: `stop_hook_active !== true` inicia cadeia nova (rodada 0); cada falha incrementa. Sem o campo, o contador persistido decide.
5. Marcador `.aidevkit/state/graph-dirty` presente: apaga e dispara `graphify update .` em segundo plano (independe de `verifyGate.enabled`).
6. Cada execução com efeito grava em `hooks.log` (`~/.claude/aidevkit/logs/`) uma linha com `outcome` (`pass|fail|giveup|timeout`) e `round`; a rotação (1 MiB) mantém `hooks.log.1`, e `aidevkit metrics` lê os dois.

## Config (`verifyGate.*`, projeto > pastas acima > global > default)

Cada projeto alterado usa a própria config. As camadas somam, da raiz da sessão (`CLAUDE_PROJECT_DIR`) até a pasta do manifesto, e a mais próxima do projeto vence. Assim, uma sessão aberta numa pasta com vários projetos respeita o `.aidevkit/config.json` de cada um, e o de um não vale para o vizinho. `maxRounds` é da raiz; o prazo é o maior `timeoutSec` entre a raiz e os projetos alterados. `enabled: false` na raiz desliga tudo; num projeto, só ele.

| chave | default | efeito |
|---|---|---|
| `enabled` | `true` | `false` desliga o gate |
| `timeoutSec` | `180` | orçamento total do Stop, limitado a 570 (o hook declara 600 s) |
| `maxRounds` | `2` | falhas seguidas que bloqueiam antes de liberar com aviso |
| `commands` | `{}` | override por stack: `{ "<stack>": { "typecheck": [argv] \| null, "tests": [argv] \| null } }`; `null` desliga o passo; marcadores `{project}`, `{files}`, `{artifacts}` |

Formato inválido em `commands` (não é array de strings não vazio nem `null`): usa o passo autodetectado e deixa aviso (`systemMessage` e campo `warnings` do `hooks.log`). JSON de config quebrado: usa os defaults e loga o erro.

Comando de teste do projeto (ex.: testes que só rodam no Docker), em `.aidevkit/config.json`:

```json
{ "verifyGate": { "commands": { "php": { "tests": ["bash", "testes/rodar.sh"] } } } }
```

Substitui só o passo de testes daquele stack (typecheck/`php -l` e os outros stacks seguem como estão), roda sem shell na pasta do projeto do stack (o dir do manifesto), com prazo, resumo de saída (≤ 30 linhas), rodadas e log de sempre. Saída ≠ 0 bloqueia com a saída do comando. Comando que não executa (inexistente) não aprova: o hook libera com aviso, grava `outcome: unverified` e deixa as alterações pendentes para o próximo turno.

## Verificadores (resumo)

Módulos em `plugins/aidevkit-core/hooks/lib/verifiers/`, registrados em `index.mjs` na ordem `dotnet`, `node`, `python`, `go`, `rust`, `java`, `php`, `ruby` (a ordem desempata extensões). Cada um implementa `detect`, `typecheck`, `tests` e `failures`; o núcleo executa sem shell e sem conhecer o stack. Arquivo fora de um projeto do stack (sem manifesto acima dele, até a raiz) não forma grupo e não é verificado.

| stack (`commands.<stack>`) | extensões | projeto = dir do | typecheck | testes sem testmap (§8.2) |
|---|---|---|---|---|
| `dotnet` | `.cs .csproj .razor .cshtml` | `*.csproj` | `dotnet build <csproj>` | projeto de teste que referencia o csproj |
| `node` | `.js .mjs .cjs .jsx .ts .tsx .mts .cts` | `package.json` | `tsc --noEmit` (typescript local) ou `node --check` | vitest/jest local ou `scripts.test` com `node --test` |
| `python` | `.py` | `pyproject.toml`, `setup.py`, `setup.cfg`, `requirements*.txt` | `mypy <arquivos>` se houver config de mypy (`[tool.mypy]`, `mypy.ini`, `[mypy]` no setup.cfg); senão `python -m py_compile <arquivos>` | `uv run pytest -q` (com `uv.lock`), `poetry run pytest -q` (com `poetry.lock`) ou `python -m pytest -q`; só se houver `tests/`, `test/` ou `test_*.py`/`*_test.py` |
| `go` | `.go` | `go.mod` | `go vet <pacotes alterados>` | `go test <pacotes alterados>` |
| `rust` | `.rs` | `Cargo.toml` mais próximo (crate) | `cargo check --quiet` | `cargo test --quiet` |
| `java` | `.java .kt` | `pom.xml`, `build.gradle(.kts)` mais próximo (módulo) | maven `mvn -q compile`, gradle `gradle -q classes` | `mvn -q test` / `gradle -q test` |
| `php` | `.php` | `composer.json` | `php vendor/bin/phpstan analyse --no-progress <arquivos>` se instalado; senão `php -l` por arquivo | `php vendor/bin/phpunit` (sem phpunit no vendor, nenhum) |
| `ruby` | `.rb` | `Gemfile` | `ruby -wc` por arquivo | `bundle exec rspec` (com `spec/`) ou `bundle exec rake test` (com `test/`) |

- Java: o wrapper `mvnw`/`gradlew` (`mvnw.cmd`/`gradlew.bat` no Windows), procurado do módulo até a raiz, vence `mvn`/`gradle` e vai por caminho absoluto.
- Ferramenta ausente: o comando é pulado (`skipped`), não reprova o gate. No Windows o núcleo resolve o nome pelo `PATH`/`PATHEXT`; `.cmd`/`.bat` (`mvn`, `bundle`, wrappers) rodam via `cmd.exe /d /s /c` com os argumentos citados, e argumento com `%`, aspas ou quebra de linha é recusado. Saída 9009 (stub do Python da Microsoft Store, "não reconhecido") também vira `skipped`.
- Override: `verifyGate.commands.<stack>` aceita os ids acima, por exemplo `{ "python": { "typecheck": ["ruff", "check", "{files}"] }, "java": { "tests": null } }`. O override de `tests` vence também o testmap daquele stack.

## Limitações

- **Edição via shell não é rastreada**: H9 só vê `Edit`, `Write` e `MultiEdit`. `sed -i`, redirecionamento ou `git checkout` não entram na lista.
- **`CLAUDE_PLUGIN_ROOT` em marketplace remoto**: o comando `/aidevkit-core:dk-metrics` chama `../../cli/bin/aidevkit.mjs` a partir do plugin; vale só para marketplace local (plugin carregado no lugar). Em instalação por marketplace GitHub o plugin vai para o cache, o CLI não existe lá e o comando orienta rodar `node <clone>/cli/bin/aidevkit.mjs metrics`.
- Solução .NET grande: o build é só do csproj afetado, mas pode chegar ao `timeoutSec`; use `enabled: false` por projeto se necessário.
- Restore NuGet exige rede; sem `dotnet` o verificador .NET é ignorado.
- Python: `mypy`, `python` e `pytest` precisam estar no ambiente ativo (ou via `uv`/`poetry` pelo lockfile). Java: `mvn compile`/`gradle classes` num módulo de multi-módulo pode exigir os módulos irmãos instalados; Rust e Java sempre compilam o crate/módulo inteiro.
- Falha interna do hook: fail-open (libera e loga `decision: error`).
