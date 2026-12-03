# Quickstart — validar a Fase 8

Pré-requisito: Node >= 20; repo na raiz.

1. Hooks (sem toolchain):
   `node --test plugins/deviakit-core/hooks/lib/guard-common.test.mjs plugins/deviakit-core/hooks/lib/runtime.test.mjs plugins/deviakit-core/hooks/guard-config-protection.test.mjs plugins/deviakit-core/hooks/guard-git-no-verify.test.mjs cli/test/plugin-manifest.test.mjs`
   → 0 falhas.
2. Smoke pelo caminho do plugin (devem imprimir `"additionalContext"` e nunca `"permissionDecision"`):
   - `echo '{"tool_name":"Bash","tool_input":{"command":"git commit -m x --no-verify"}}' | node plugins/deviakit-core/hooks/guard-git-no-verify.mjs`
   - `echo '{"tool_name":"Edit","tool_input":{"file_path":"x.ts","old_string":"a","new_string":"// @ts-ignore\na"}}' | node plugins/deviakit-core/hooks/guard-config-protection.mjs`
3. Regras + install/uninstall:
   `node --test cli/test/rules-fase8.test.mjs cli/test/install/home-sync.test.mjs cli/test/install/backup.test.mjs cli/test/install/e2e.test.mjs`
   (casos com junction/symlink pulam com motivo se o SO negar symlink).
4. Conteúdo: `node --test cli/test/skills-fase8.test.mjs cli/test/claude-md-fase8.test.mjs cli/test/claude-md-budget.test.mjs cli/test/claude-md-migration.test.mjs cli/test/skills.test.mjs cli/test/skills-content.test.mjs cli/test/repo-hygiene.test.mjs`.
5. Tudo: `npm test`.
6. Manual (T017): sessão real — editar `.editorconfig` mostra o aviso; `Read Foo.cs` carrega `csharp-review.md`, `Read notes.txt` não;
   `/skills` lista as 5 skills ECC.

Risco conhecido: `~/.claude/rules` como link quebrado faz o install falhar nesse arquivo (D4); conserte o link e rode `deviakit sync`.
