# Contrato: statusline e settings

## Arquivos

- `home/statusline/statusline.mjs` → instalado em `~/.claude/statusline/statusline.mjs` (cópia).
- `home/settings.fragment.json` passa a ser:

```json
{
  "statusLine": { "type": "command", "command": "node \"$HOME/.claude/statusline/statusline.mjs\"" },
  "outputStyle": "terse"
}
```

(O `_deviakit.owned` resultante lista as duas chaves. `refreshInterval` não é usado: a linha não tem dado de relógio.)

## Entrada (stdin, JSON do Claude Code; todos os campos opcionais)

`model.display_name`, `workspace.current_dir`, `workspace.project_dir`, `cwd`, `cost.total_cost_usd`,
`context_window.used_percentage` (número ou `null`), `prompt_cache.hit_ratio` (0-1), `session_id`.

## Saída (stdout, 1 linha, `\n` final)

Segmentos separados por ` | `, na ordem; segmento sem dado é omitido:

1. `branch` + `*` se há alteração rastreada (`master*`); HEAD solto → `(<sha7>)`; fora de git → omitido.
2. `ctx NN%` (inteiro, arredondado). `>= 60` → amarelo e sufixo ` /compact`; `>= 80` → vermelho e sufixo ` /clear`.
3. `$X.XX` (2 casas, ponto decimal, sempre) de `cost.total_cost_usd`.
4. `model.display_name`.
5. `cache NN%` de `prompt_cache.hit_ratio`.
6. `dossiê: <feature>` — conteúdo (trim, 1a linha, <= 40 chars) de `<project_dir>/.deviakit/active-dossier`; arquivo ausente → omitido.

Cor: ANSI SGR (`\x1b[33m`/`\x1b[31m` ... `\x1b[0m`) só no segmento `ctx`; **sem ANSI** se `NO_COLOR` definido.

Exemplo (NO_COLOR=1): `main* | ctx 43% | $0.82 | Opus | cache 91% | dossiê: acme-upload`.
Ex. alerta: `main | ctx 61% /compact | $1.10 | Opus`.

## Robustez

- Stdin vazio / JSON inválido / objeto sem campos → imprime linha vazia ou só os segmentos possíveis, `exit 0`.
- Qualquer exceção interna → captura, imprime o que já tem, `exit 0`. Nunca escreve em stderr.
- Git: uma chamada `git -C <dir> status --porcelain=v2 --branch --untracked-files=no`, timeout 120 ms, `GIT_OPTIONAL_LOCKS=0`;
  falha/timeout → sem segmento branch.
- Sem rede, sem ler `transcript_path`.

## API para teste (caminho de produção)

`export function render(input, { env, git, readFile } = {})` devolve a string da linha; o `main` (executado só quando
o arquivo é o entrypoint) lê stdin, chama `render` com dependências reais e imprime. Os testes chamam `render` com
`git`/`readFile` injetados e fazem 2 testes de processo (`spawnSync`) para o contrato de stdin/stdout/exit.
