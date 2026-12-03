# DevIAKit

Kit tudo-em-um para Claude Code: plugins, hooks, skills, MCPs e CLI (`deviakit`) que instala, diagnostica e desfaz tudo. Node >= 20, sem dependências npm.

## Instalação

```bash
git clone https://github.com/Nimai360/DevIAKit && cd DevIAKit
pwsh ./install.ps1        # Windows  (Linux/macOS: ./install.sh)
claude login
```

Opções do instalador: `--dry-run`, `--profile minimal|full`, `--skip-deps`, `--yes`.
Antes de qualquer escrita o install faz backup em `~/.claude/backups/deviakit-<timestamp>/`. Rodar duas vezes não muda nada.

Várias contas (`CLAUDE_CONFIG_DIR`): `deviakit install --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt` instala em cada uma; sem a flag vale a variável `CLAUDE_CONFIG_DIR`, senão `~/.claude`. `deviakit mcp sync --from <conta> --to <conta>` replica os MCPs de escopo user. Guia completo, com o padrão de pasta base compartilhada: `docs/components/multi-account.md`.

## Aviso de segurança

Hooks, MCP servers e o instalador **executam código local** na sua máquina, com as suas permissões. Leia o que vai instalar (`deviakit.manifest.json`, `plugins/`, `docs/components/hooks.md`) antes de rodar.

## Comandos

```bash
node cli/bin/deviakit.mjs doctor      # diagnóstico (--json disponível)
node cli/bin/deviakit.mjs uninstall   # restaura os arquivos a partir do backup
node cli/bin/deviakit.mjs sync        # reaplica o manifest
node cli/bin/deviakit.mjs metrics     # uso a partir de transcripts locais; nada sai da máquina
deviakit init [--dry-run]             # prepara o projeto atual (Serena, graphify, .deviakit/, .gitignore); idempotente
deviakit dossier [nome] [--list]      # cria/ativa o dossiê da feature (estado vivo reinjetado a cada sessão)
deviakit index | route | impl | flow | impact   # fronteiras (HTTP, filas, DI) e impacto; veja docs/components/boundaries.md
deviakit index --tests                # gera .deviakit/testmap.json (teste → código coberto); incremental
deviakit tests-for <arquivo|símbolo>  # testes afetados pelo alvo e o comando para rodá-los (--json); veja docs/components/testmap.md
```

`init` e `dossier` rodam dentro do projeto; o comando curto `deviakit` vem do shim do plugin (veja `docs/components/session-context.md`), ou use `node <clone>/cli/bin/deviakit.mjs init`.

Dentro do Claude Code (plugin `deviakit-core`):

- `/deviakit-core:dk-lesson [o que deu errado]`: transforma a última correção em prevenção permanente (skill `lesson-loop`, registro em `.deviakit/lessons.md`).
- `/deviakit-core:dk-metrics [--since 7d]`: tokens, cache, retrabalho e rodadas do verify-gate (`deviakit metrics`).
- verify-gate: ao fim de cada turno em que a IA editou código, roda typecheck e testes do projeto e devolve o erro para ela corrigir antes de você ver (até 2 rodadas). Detalhes em `docs/components/verify-gate.md`.

`uninstall` volta ao estado de antes do **primeiro** install (o primeiro backup), não ao do último. Edições feitas depois do install não se perdem: antes de restaurar, o uninstall copia o estado atual para `~/.claude/backups/pre-restore-<timestamp>/` e imprime esse caminho. Se algum passo do `claude` falhar (ex.: `claude` ausente), o uninstall sai com código 1, mantém `~/.claude/deviakit/install-state.json` só com o que ficou pendente, e rodar de novo repete apenas isso, sem refazer o restore.

## GEMINI_API_KEY (MCP llm-bridge)

Defina a chave no ambiente, nunca em arquivo versionado:

```bash
export GEMINI_API_KEY=...                 # bash/zsh (coloque no perfil do shell)
setx GEMINI_API_KEY "..."                 # Windows (vale para novos terminais)
```

Atenção: se você colocar a chave inline em `mcpServers.<nome>.env` de `~/.claude.json`, ela entra nos backups feitos pelo install (`~/.claude/backups/deviakit-<timestamp>/`). Prefira a variável de ambiente.

## Troubleshooting

- Guards do Serena (H2/H3/H4) atrapalhando, ou Serena fora do ar: crie o arquivo `~/.claude/deviakit/serena-off` para desligá-los; apague para religar.
- Hooks em Node no Windows levam ~220 ms no p95 (desvio documentado do alvo de 300 ms).
- Hooks falham abertos: erro vira linha em `~/.claude/deviakit/logs/hooks.log`, não bloqueio.
- Dúvida sobre o estado da instalação: `deviakit doctor`.

## Ferramentas externas

- `deviakit docs-ingest <arquivo|pasta>`: converte `.docx`, `.pdf`, `.pptx` e `.xlsx` em Markdown fatiado em `docs/_ingested/` (MarkItDown); idempotente, e o hook de leitura passa a apontar o `.md`.
- `deviakit doctor`: uma linha por ferramenta e MCP (Spec Kit, MarkItDown, ast-grep, context7, Microsoft Learn, DBHub).
- Versões fixadas, MCPs, banco somente leitura e como desligar MCP por projeto: `docs/components/external-tools.md`.

## Estilo, statusline e CLAUDE.md enxuto

- O `install`/`sync` instala o output style `terse` e uma statusline (branch, contexto, custo, modelo, cache). Detalhes em `docs/components/output-style.md` e `docs/components/statusline.md`.
- Para voltar ao estilo padrão: `/output-style Default` ou remova `outputStyle` do `~/.claude/settings.json`. Um `outputStyle` ou `statusLine` seu nunca é sobrescrito; o install só avisa.
- O `CLAUDE.md` do kit é enxuto (máx. 120 linhas e 6144 bytes); o detalhe vive em skills. A tabela de rastreio está em `docs/components/claude-md-migration.md`.
- Conteúdo pessoal ou de máquina (conta, launcher, pastas) fica em `~/.claude/rules/personal.md`, fora do kit.

## Regras por caminho e skills ECC

- Regras por caminho: o `install`/`sync` grava `~/.claude/rules/deviakit/` (cada regra carrega só ao ler arquivos que casam com `paths:`). Detalhes em `docs/components/rules.md`; `deviakit uninstall` remove `rules/deviakit`.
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

CI (GitHub Actions): `node --test` em Windows e Ubuntu, Node 20 e 22, mais `install --dry-run` e gitleaks. O teste `cli/test/repo-hygiene.test.mjs` impede caminhos de usuário e e-mails no repositório; fixtures usam `Acme`.

## Licença

MIT, veja [LICENSE](LICENSE).
