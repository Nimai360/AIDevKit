# AIDevKit

[![Release](https://img.shields.io/github/v/release/Nimai360/AIDevKit)](https://github.com/Nimai360/AIDevKit/releases/latest) [![CI](https://github.com/Nimai360/AIDevKit/actions/workflows/ci.yml/badge.svg)](https://github.com/Nimai360/AIDevKit/actions/workflows/ci.yml) [![Licença: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

🇺🇸 [English](README.md)

Kit tudo-em-um para Claude Code: plugins, hooks, skills, MCPs e CLI (`aidevkit`) que instala, diagnostica e desfaz tudo. Node >= 20 (sem dependências npm) e Git >= 2.22.

**Release atual: [v2.0.1](https://github.com/Nimai360/AIDevKit/releases/tag/v2.0.1)**: corrige o verify-gate que bloqueava o fim do turno no Windows quando a letra do drive vinha em caixa diferente (`B:\` e `b:\`). O projeto passou de DevIAKit para AIDevKit na 2.0.0. Lista completa no [CHANGELOG](CHANGELOG.md).

Stacks suportados: .NET, TypeScript/Node, Python, Go, Rust, Java/Kotlin, PHP e Ruby. O `aidevkit init` detecta o stack, configura o Serena na linguagem e habilita o plugin `aidevkit-<stack>` (skill `<stack>-stack`: ferramental do projeto, comandos de build/teste/lint, armadilhas de falha silenciosa). Todo stack tem adapter de fronteiras para o `aidevkit index` (rotas HTTP com prefixo de grupo, chamadas de cliente, leitura de config/env; DI e mensageria no .NET, Spring e Celery/Kafka): Roslyn no .NET, ts-morph no TS e um motor léxico sem dependência nos demais, então um servidor Python e um cliente Go são ligados pela rota. O verify-gate e o mapa de testes funcionam em todos os stacks (cobertura real em .NET, TS, Python e Go; heurística por símbolo nos demais). Forçar: `aidevkit init --stack python,go`.

![aidevkit doctor e a statusline](docs/assets/doctor.svg)

## Instalação

```bash
git clone --branch v2.0.1 https://github.com/Nimai360/AIDevKit && cd AIDevKit
pwsh ./install.ps1        # Windows  (Linux/macOS: ./install.sh)
claude login
```

Opções do instalador: `--dry-run`, `--profile minimal|full`, `--skip-deps`, `--yes`.
Antes de qualquer escrita o install faz backup em `~/.claude/backups/aidevkit-<timestamp>/`. Rodar duas vezes não muda nada.
Sem `--branch v2.0.1` o clone acompanha a `main` (mudanças ainda não lançadas).

### Atualizar

```bash
aidevkit update            # tag mais nova + install + doctor; --check só informa, --dry-run mostra o plano
```

Depois rode `aidevkit init` de novo em cada projeto para habilitar ali os plugins de stack e as linguagens do Serena.

No máximo uma vez por dia o resumo de sessão consulta o `origin` do clone (em segundo plano, sem atrasar a sessão) e, havendo tag nova, mostra `atualização: vX.Y.Z disponível … \`aidevkit update\``. Nada é instalado sem o comando. Para desligar: `"updateCheck": { "enabled": false }` em `~/.claude/aidevkit/config.json`.

Equivalente manual:

```bash
git fetch --tags && git checkout vX.Y.Z   # a tag mais nova da página de releases
pwsh ./install.ps1                        # Windows  (Linux/macOS: ./install.sh); idempotente, faz backup antes
node cli/bin/aidevkit.mjs doctor
```

Várias contas (`CLAUDE_CONFIG_DIR`): `aidevkit install --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt` instala em cada uma; sem a flag vale a variável `CLAUDE_CONFIG_DIR`, senão `~/.claude`. `aidevkit mcp sync --from <conta> --to <conta>` replica os MCPs de escopo user. Guia completo, com o padrão de pasta base compartilhada: `docs/components/multi-account.md`.

## Aviso de segurança

Hooks, MCP servers e o instalador **executam código local** na sua máquina, com as suas permissões. Leia o que vai instalar (`aidevkit.manifest.json`, `plugins/`, `docs/components/hooks.md`) antes de rodar.

## Comandos

```bash
node cli/bin/aidevkit.mjs doctor      # diagnóstico (--json disponível)
node cli/bin/aidevkit.mjs uninstall   # restaura os arquivos a partir do backup
node cli/bin/aidevkit.mjs sync        # reaplica o manifest
node cli/bin/aidevkit.mjs metrics     # uso a partir de transcripts locais; nada sai da máquina
aidevkit init [--dry-run]             # prepara o projeto atual (Serena, graphify, .aidevkit/, .gitignore); idempotente
aidevkit dossier [nome] [--list]      # cria/ativa o dossiê da feature (estado vivo reinjetado a cada sessão)
aidevkit index | route | impl | flow | impact   # fronteiras (HTTP, filas, DI) e impacto; veja docs/components/boundaries.md
aidevkit index --tests                # gera .aidevkit/testmap.json (teste → código coberto); incremental
aidevkit tests-for <arquivo|símbolo>  # testes afetados pelo alvo e o comando para rodá-los (--json); veja docs/components/testmap.md
```

`init` e `dossier` rodam dentro do projeto; o comando curto `aidevkit` vem do shim do plugin (veja `docs/components/session-context.md`), ou use `node <clone>/cli/bin/aidevkit.mjs init`.

Dentro do Claude Code (plugin `aidevkit-core`):

- `/aidevkit-core:dk-lesson [o que deu errado]`: transforma a última correção em prevenção permanente (skill `lesson-loop`, registro em `.aidevkit/lessons.md`).
- `/aidevkit-core:dk-metrics [--since 7d]`: tokens, cache, retrabalho e rodadas do verify-gate (`aidevkit metrics`).
- verify-gate: ao fim de cada turno em que a IA editou código, roda typecheck e testes do projeto e devolve o erro para ela corrigir antes de você ver (até 2 rodadas). Detalhes em `docs/components/verify-gate.md`.

`uninstall` volta ao estado de antes do **primeiro** install (o primeiro backup), não ao do último. Edições feitas depois do install não se perdem: antes de restaurar, o uninstall copia o estado atual para `~/.claude/backups/pre-restore-<timestamp>/` e imprime esse caminho. Se algum passo do `claude` falhar (ex.: `claude` ausente), o uninstall sai com código 1, mantém `~/.claude/aidevkit/install-state.json` só com o que ficou pendente, e rodar de novo repete apenas isso, sem refazer o restore.

## GEMINI_API_KEY (MCP llm-bridge)

Defina a chave no ambiente, nunca em arquivo versionado:

```bash
export GEMINI_API_KEY=...                 # bash/zsh (coloque no perfil do shell)
setx GEMINI_API_KEY "..."                 # Windows (vale para novos terminais)
```

Atenção: se você colocar a chave inline em `mcpServers.<nome>.env` de `~/.claude.json`, ela entra nos backups feitos pelo install (`~/.claude/backups/aidevkit-<timestamp>/`). Prefira a variável de ambiente.

## Troubleshooting

- Guards do Serena (H2/H3/H4) atrapalhando, ou Serena fora do ar: crie o arquivo `~/.claude/aidevkit/serena-off` para desligá-los; apague para religar.
- Hooks em Node no Windows levam ~220 ms no p95 (desvio documentado do alvo de 300 ms).
- Hooks falham abertos: erro vira linha em `~/.claude/aidevkit/logs/hooks.log`, não bloqueio.
- Dúvida sobre o estado da instalação: `aidevkit doctor`.

## Ferramentas externas

- `aidevkit docs-ingest <arquivo|pasta>`: converte `.docx`, `.pdf`, `.pptx` e `.xlsx` em Markdown fatiado em `docs/_ingested/` (MarkItDown); idempotente, e o hook de leitura passa a apontar o `.md`.
- `aidevkit doctor`: uma linha por ferramenta e MCP (Spec Kit, MarkItDown, ast-grep, context7, Microsoft Learn, DBHub).
- Versões fixadas, MCPs, banco somente leitura e como desligar MCP por projeto: `docs/components/external-tools.md`.

## Estilo, statusline e CLAUDE.md enxuto

- O `install`/`sync` instala o output style `terse` e uma statusline (branch, contexto, custo, modelo, cache). Detalhes em `docs/components/output-style.md` e `docs/components/statusline.md`.
- Para voltar ao estilo padrão: `/output-style Default` ou remova `outputStyle` do `~/.claude/settings.json`. Um `outputStyle` ou `statusLine` seu nunca é sobrescrito; o install só avisa.
- O `CLAUDE.md` do kit é enxuto (máx. 120 linhas e 6144 bytes); o detalhe vive em skills. A tabela de rastreio está em `docs/components/claude-md-migration.md`.
- Conteúdo pessoal ou de máquina (conta, launcher, pastas) fica em `~/.claude/rules/personal.md`, fora do kit.

## Regras por caminho e skills ECC

- Regras por caminho: o `install`/`sync` grava `~/.claude/rules/aidevkit/` (cada regra carrega só ao ler arquivos que casam com `paths:`). Detalhes em `docs/components/rules.md`; `aidevkit uninstall` remove `rules/aidevkit`.
- Skills adaptadas do ECC (`affaan-m/ECC`, licença MIT; texto em `LICENSE-ECC` dentro de cada skill): `config-gc`, `inherit-legacy-style`, `loop-design-check`, `mcp-dependency-review` e `windows-desktop-e2e`.
- Guards de aviso (`guard-config-protection`, `guard-git-no-verify`): ver `docs/components/hooks.md`.

## Desenvolvimento

```bash
npm ci --prefix adapters/ts   # deps do adapter TS (uma vez)
npm test
```

Sem CI remoto: rode `npm test` antes de push. Contra segredo em commit, ative o pre-commit com gitleaks (uma vez por clone):

```bash
winget install Gitleaks.Gitleaks          # ou: brew install gitleaks
git config core.hooksPath .githooks       # .githooks/pre-commit barra commit com segredo (e sem gitleaks)
```

O teste `cli/test/repo-hygiene.test.mjs` impede caminhos de usuário e e-mails no repositório; fixtures usam `Acme`. Veja também [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md).

## Licença

MIT, veja [LICENSE](LICENSE).
