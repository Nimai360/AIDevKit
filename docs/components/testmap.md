# Mapa de testes (testmap)

O testmap liga cada teste aos arquivos de código que ele exercita. Com ele, o verify-gate (H10) roda só os testes afetados pelo que a IA editou, em vez do projeto de teste inteiro.

## Comandos

| comando | o que faz |
|---|---|
| `aidevkit index --tests [--force] [--json]` | gera ou atualiza `.aidevkit/testmap.json`. É incremental (hash por arquivo): rodar de novo sem mudança não recoleta nada e não regrava o arquivo. `--force` ignora o cache |
| `aidevkit tests-for <arquivo\|símbolo> [--json] [--root <dir>]` | lista os testes afetados pelo alvo, a origem (`coverage`, `heuristic`, `new`, `changed`, `project`) e o comando para rodá-los. A saída tem até 25 linhas; `--json` devolve a `Selection` |

`tests-for`, o H10 e o impact brief (H8 e `aidevkit impact`) usam a mesma função de seleção (`selectTests`).

Sem testmap, `tests-for` avisa `testmap ausente; rode aidevkit index --tests` e usa o fallback da Fase 3 (o comando de testes do verificador do stack, ver [verify-gate](verify-gate.md)).

## Stacks

| stack (`projects[].stack`) | projeto | teste (id → filtro) | cobertura | comando dos testes selecionados |
|---|---|---|---|---|
| `dotnet` | csproj com `Microsoft.NET.Test.Sdk` | classe → `FullyQualifiedName~X` | `dotnet-coverage` por classe | `dotnet test --filter …` |
| `ts` | `package.json` com vitest/jest | arquivo `*.test.*`/`*.spec.*` | istanbul por arquivo | `vitest run <arquivos>` / `jest <arquivos>` |
| `python` | dir de `pyproject.toml`/`setup.py`/`setup.cfg`/`requirements*.txt` | `test_*.py`/`*_test.py` → arquivo | **real**: `coverage run -m pytest <arquivo>` + `coverage json` | `[uv run\|poetry run] pytest -q <arquivos>` (sem lockfile: `python -m pytest -q`) |
| `go` | dir do `go.mod` | `*_test.go` → pacote (`./a/b`) | **real**: `go test -coverprofile -coverpkg=./... <pacote>` | `go test <pacotes>` |
| `rust` | dir do `Cargo.toml` | `tests/*.rs` e arquivos com `#[cfg(test)]` | heurístico | `cargo test --quiet` (crate inteiro) |
| `java` | dir do `pom.xml`/`build.gradle(.kts)` | `*Test.java`, `*Tests.kt`… sob `src/test` → FQN (pacote + classe) | heurístico | maven `mvn -q test -Dtest=A,B`; gradle `<gradlew> -q test --tests A --tests B` |
| `php` | dir do `composer.json` | `*Test.php` → arquivo | heurístico | `php vendor/bin/phpunit <arquivo>` (1 arquivo; mais → suíte inteira) |
| `ruby` | dir do `Gemfile` | `*_spec.rb`/`*_test.rb` → arquivo | heurístico | `bundle exec rspec <arquivos>`; minitest: `bundle exec ruby -Itest <arquivo>` (1) ou `bundle exec rake test` (mais) |

- Projeto só entra se tiver testes. Manifesto aninhado (crate ou módulo dentro de outro) é um projeto à parte; o teste pertence ao manifesto mais próximo.
- A convenção de arquivo de teste é uma só (`stackTestEntries` em `hooks/lib/test-commands.mjs`): a descoberta do `index --tests` e os testes novos da seleção usam a mesma função.
- Filtro que começa com `-` (o runner leria como opção) é recusado e o comando cai no fallback. FQN Java fora de `[A-Za-z0-9_$.]` também.
- Alterar o manifesto/lockfile do stack (`pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle*`, `composer.json`, `Gemfile`, locks, `phpunit.xml`, `.rspec`, `Rakefile`…) roda o projeto inteiro.
- Projeto ruby que mistura rspec e minitest numa mesma seleção roda a suíte do `spec/` (limitação conhecida).

### Por que só Python e Go têm cobertura real

Python e Go medem cobertura sem mudar nada no projeto: `coverage` é um módulo do ambiente, e o `go test` tem `-coverprofile` nativo. Os dados (`--data-file`) e os relatórios vão para o tmp, e `-p no:cacheprovider` evita o `.pytest_cache`. Rust (`cargo-llvm-cov`/`tarpaulin`), Java (JaCoCo no pom/gradle), PHP (Xdebug/PCOV) e Ruby (SimpleCov no `spec_helper`) exigem instalar plugin ou mudar o build do usuário, o que o AIDevKit não faz. Nesses stacks o `index --tests` avisa `cobertura de <stack> não suportada sem configurar o projeto; usando o heurístico` e cada teste entra com `source: "heuristic"`.

## Ferramentas

- .NET: `dotnet-coverage` **18.12.0**, opcional no manifest, instalado com `dotnet tool install -g dotnet-coverage --version 18.12.0`. O `aidevkit doctor` acusa a falta dele no check `tool:dotnet-coverage`.
- TS: vitest, ou jest se não houver vitest, com o pacote de cobertura do próprio projeto (`@vitest/coverage-v8` na mesma versão do vitest). O AIDevKit não instala nada no projeto analisado.
- Python: `coverage` e `pytest` no ambiente do projeto (`uv run`/`poetry run` pelo lockfile, senão o `python` do PATH). Go: o `go` do PATH. As versões (`python`, `coverage`, `go`) vão em `tools` e invalidam o cache quando mudam.
- Sem a ferramenta, o teste entra no testmap com `source: "heuristic"` e o motivo aparece nos avisos do `index --tests`; nunca é erro.

## Decisões (decisões de design)

- **D1**: a cobertura é por classe de teste no .NET, por arquivo de teste no TS e no Python e por pacote no Go, não por método. Essa é a menor unidade que `--filter`, `vitest run <arquivo>`, `pytest <arquivo>` e `go test <pacote>` aceitam de forma estável.
- **D4**: o heurístico é uma regex em Node. Ele pega os símbolos declarados no arquivo de código (C#: tipos; TS: exports; Python: `def`/`class`; Go: `func`/`type`; Rust: `fn`/`struct`/`enum`/`trait`; Java/Kotlin: `class`/`interface`/`fun`/métodos; PHP: `function`/`class`; Ruby: `def`/`class`/`module`) e procura testes que os citam, ignorando comentários (`//`, `/* */`, `#`, `=begin`) e a linha `package`. Não usa Serena nem Roslyn. Selecionar testes a mais é aceitável; deixar de fora um teste afetado, não.
- **D8**: a leitura e a seleção ficam em `plugins/aidevkit-core/hooks/lib/` (o H10 roda do cache do plugin). A geração fica em `cli/src/testmap/`, com módulos de stack em `cli/src/testmap/stacks/{dotnet,ts,python,go,rust,java,php,ruby}.mjs`. Hooks nunca geram cobertura.

## Configuração (`.aidevkit/config.json`, seção `testmap`)

| chave | default | efeito |
|---|---|---|
| `testmap.enabled` | `true` | `false` volta ao comportamento da Fase 3 |
| `testmap.staleAfterDays` | `14` | a partir dessa idade, a seleção e o `doctor` (`project:testmap`) avisam que o testmap está velho |
| `testmap.heuristicFallback` | `true` | soma o heurístico à cobertura |
| `testmap.dotnet.maxFilterClasses` | `50` | acima disso, ou com filtro maior que 6.000 caracteres, roda o projeto de teste inteiro |
| `testmap.dotnet.coverageTimeoutSec` / `testmap.ts.coverageTimeoutSec` / `testmap.python.coverageTimeoutSec` / `testmap.go.coverageTimeoutSec` | `900` | tempo máximo de cada coleta |
| `testmap.ts.runner` | `auto` | `vitest`, `jest` ou `auto` |

A coleta de Python e de Go usa `testmap.python.coverageTimeoutSec` e `testmap.go.coverageTimeoutSec` (default 900 s por execução).

Um `verifyGate.commands.<stack>.tests` definido pelo usuário vence o testmap para aquele stack.

## Doctor

`project:testmap` só avisa (`warn`), nunca falha. Ele aparece em projeto com `*.csproj`/`*.sln`, com `package.json` e `tsconfig.json`, ou com manifesto de Python (`pyproject.toml`, `setup.py`, `requirements*.txt`), Go (`go.mod`), Rust (`Cargo.toml`), Java (`pom.xml`, `build.gradle(.kts)`), PHP (`composer.json`) ou Ruby (`Gemfile`), até 3 níveis de profundidade, quando:

- o testmap está ausente, inválido ou numa versão diferente de 1;
- o testmap tem mais de `staleAfterDays` dias.

A correção sugerida é `aidevkit index --tests`.
