# Várias contas do Claude Code

Quem usa várias contas roda o Claude Code com `CLAUDE_CONFIG_DIR=<pasta>` (ex.: `~/.claude-acme`, `~/.claude-acme-alt`). O kit instala, diagnostica e desfaz por conta.

## Qual pasta o kit usa

Precedência: `--config-dir <pasta>` > variável `CLAUDE_CONFIG_DIR` > `~/.claude`. Vale para `install`, `sync`, `uninstall`, `doctor`, `init` e `metrics` (`init` e `metrics` aceitam uma conta só). Os hooks e a statusline leem `CLAUDE_CONFIG_DIR` da sessão, então log, config e marcadores ficam na conta que está rodando.

```bash
deviakit install --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt
deviakit doctor  --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt
deviakit uninstall --config-dir ~/.claude-acme-alt
```

- Cada `--config-dir` é uma conta; repetições do mesmo caminho contam uma vez. Cada conta tem backup, `install-state.json`, `sync-state.json` e `deviakit/` próprios.
- Os subprocessos `claude` (plugins, marketplaces, MCP) rodam com `CLAUDE_CONFIG_DIR` da conta alvo.
- O `.claude.json` (estado da conta e MCP de escopo user) fica em `<pasta>/.claude.json` para conta explícita; só a conta padrão `~/.claude` usa `~/.claude.json`.

## O que NÃO compartilhar

Não compartilhar `.credentials.json` nem `.claude.json`: são o estado e a assinatura de cada conta. Também não linke `plugins/` inteiro (veja abaixo).

## Padrão recomendado: pasta base com links

Se quiser contas idênticas (só a assinatura muda, para continuar um projeto de onde parou), crie uma pasta base que não é pasta de config (ex.: `~/.claude-shared`) e linke estes itens de cada conta para ela (junction no Windows, symlink no Unix):

`settings.json`, `CLAUDE.md`, `RTK.md`, `hooks`, `skills`, `rules`, `agents`, `commands`, `projects`, `output-styles`, `statusline`.

O kit **não cria nem altera esses links**: você os monta. O install grava através do link (sem substituí-lo) e reporta `inalterado` quando o alvo real já é igual ao kit. Um `CLAUDE.md` diferente do kit é conflito: o arquivo é mantido e o diff é mostrado.

### Plugins

Não linke `plugins/`: o Claude Code mantém `plugins/synced` e estado por conta ali dentro. Para compartilhar a raiz de plugins, aponte todas as contas para a mesma pasta:

```bash
export CLAUDE_CODE_PLUGIN_CACHE_DIR=~/.claude-shared/plugins
```

Com a raiz compartilhada (esta variável igual nas contas, ou `plugins/` com o mesmo realpath), a segunda conta vê os plugins já instalados.

### MCP de escopo user

Fica em `.claude.json`, por conta. Replique com:

```bash
deviakit mcp sync --from ~/.claude-acme --to ~/.claude-acme-alt [--only <nome>] [--overwrite] [--dry-run]
```

- `--from` aceita uma conta; `--to` pode repetir; `default` é a conta `~/.claude`.
- Antes de escrever num destino salva o `mcpServers` atual em `<destino>/backups/mcp-sync-<timestamp>/`; nada é removido.
- Mesmo nome com definição diferente: mantém e avisa (`--overwrite` substitui). Igual: `inalterado`.
- Servidor com valor literal de segredo em `env`, `headers` ou `args` não é copiado (aviso cita servidor e campo, nunca o valor); use `${VAR}`.
- `managed-mcp.json` e `managedMcpServers` foram descartados: são exclusivos de admin, só HTTP e travam o escopo.

## Uninstall com itens compartilhados

`uninstall` de uma conta não restaura nem remove um item cujo caminho real outra conta instalada ainda usa: avisa `⚠ compartilhado` citando a outra. O restore acontece quando a última conta que usa o item é desinstalada. O mesmo vale para a raiz de plugins compartilhada: `plugin uninstall`, `marketplace remove` e `plugin enable` ficam para a última conta.

## doctor com 2+ contas

Roda os checks de cada conta e fecha com o bloco `contas:` (sempre `warn`, nunca `fail`):

- `shared-drift:<item>`: o item difere entre contas em realpath e em conteúdo (hash; `projects` só por realpath). `plugins/` não entra: cada conta tem o seu (veja acima) e a comparação é por nome, em `plugin-drift`. Mesmo conteúdo em caminhos diferentes aparece como `cópia, não link`.
- `plugin-drift:<id>`: plugin habilitado numa conta e ausente em outra.
- `mcp-drift:<nome>`: MCP de escopo user numa conta e ausente em outra (dica: `deviakit mcp sync`).
