# Quickstart — validar a Fase 9

Pré-requisito: Node ≥ 20; para o aceite manual, Claude Code instalado e duas contas logadas.

## Automático

```bash
npm test
node --test plugins/deviakit-core/hooks/lib/paths.test.mjs cli/test/install/multi-account.test.mjs \
  cli/test/install/uninstall-shared.test.mjs cli/test/doctor-multi.test.mjs cli/test/mcp-sync.test.mjs
```

Esperado: verde; casos de link pulam (skip) só sem permissão de link.

## Manual (T-final, usuário)

1. Montar os links do adendo (o kit não faz isso; ver `docs/components/multi-account.md`) e definir
   `CLAUDE_CODE_PLUGIN_CACHE_DIR` nas duas contas (R5).
2. `deviakit install --config-dir ~/.claude-personal --config-dir ~/.claude-alt` → bloco por conta; segunda conta
   `inalterado` nos compartilhados; `CLAUDE.md` diferente do kit = conflito avisado, mantido.
3. `deviakit doctor --config-dir ~/.claude-personal --config-dir ~/.claude-alt` → verde nas duas; sem `shared-drift`/`plugin-drift`.
4. `CLAUDE_CONFIG_DIR=<conta> claude auth status` em cada conta e conferir se `<conta>/.claude.json` existe (R2, borda não
   explicada).
5. Adicionar um MCP de teste sem segredo numa conta; `deviakit mcp sync --from A --to B`; `claude mcp list` na B o mostra.
6. Abrir sessão em cada conta: `hooks.log` cresce em `<conta>/deviakit/logs/`; statusline aparece.
