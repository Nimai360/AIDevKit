# AIDevKit Constitution

## Core Principles

### I. Zero dependências, Node estável (NON-NEGOTIABLE)
Hooks e CLI MUST usar Node >= 20, ESM e somente a stdlib; dependência npm em hook ou CLI é
proibida. O código MUST rodar em Windows e Linux (separadores, HOME com espaço, CRLF/BOM).
Rationale: nada a instalar, superfície de supply chain mínima, portabilidade real.

### II. Fail-open com log
Hook que falha (binário ausente, JSON inválido, timeout, exceção) MUST liberar a ação e
registrar linha em `~/.claude/aidevkit/logs/hooks.log` (rotação em 1 MB). O timeout próprio
MUST ser menor que o declarado no `hooks.json`. Só guards com motivo explícito MAY bloquear.
Rationale: ferramenta de produtividade não pode travar o trabalho.

### III. Teste primeiro, no caminho de produção
Comportamento MUST ser provado por teste `node:test` versionado no repo, nunca por script
descartável. O teste MUST chamar o código de produção (sem reimplementar a lógica) e usar
fixtures reais ou anonimizadas. Bug reproduzido MUST ganhar teste que falha ANTES do fix.
Todo hook MUST ter testes de libera, bloqueia e fail-open.
Rationale: teste roda no CI para sempre; script roda uma vez.

### IV. Idempotência e reversibilidade do install
`install` duas vezes MUST deixar `settings.json` byte-idêntico; `uninstall` MUST restaurar o
original byte-idêntico. Backup em `~/.claude/backups/aidevkit-<timestamp>/` MUST preceder
qualquer escrita. O kit MUST gravar só as chaves de `settings.fragment.json` com marcador
`_aidevkit` e MUST NOT tocar hooks alheios. `home/` é copiado, nunca symlink.
`settings.json` inválido MUST abortar o install antes de escrever.

### V. Repo público: sem dado pessoal, sem segredo
O repo MUST NOT conter caminho absoluto de usuário, e-mail, nome de projeto privado nem
segredo. Fixtures e exemplos MUST usar nomes genéricos (`Acme.*`). Segredo MUST NOT aparecer
em manifest, config, log ou saída de `doctor` (só presença). O CI MUST rodar gitleaks em todo
push/PR e bloquear em achado.

### VI. Medir; sem ganho medido, sai
Todo componente MUST ter ganho medido nos critérios de aceite da fase. Componente sem ganho
medido MUST ser removido. Medição usa transcripts locais; nada sai da máquina.

### VII. Simplicidade, CLI antes de MCP
KISS e YAGNI prevalecem sobre abstração especulativa. Consulta MUST ser exposta como CLI antes
de considerar MCP (CLI paga só ao chamar; MCP carrega contexto). Procedimento vira skill;
regra que pode ser hook ou teste MUST NOT ficar só no CLAUDE.md. O núcleo é agnóstico de
stack; cada stack entra por adapter.

### VIII. Prefixo estável e versões fixadas
Nada MUST alterar CLAUDE.md, ferramentas ou MCPs no meio de uma sessão (prompt cache).
Versões de ferramentas MUST ser fixadas no manifest; `npx -y` MUST sempre levar versão;
binário baixado MUST ter checksum; marketplace de terceiros MUST ser fixado por commit/tag.

## Restrições adicionais

- Config: `.aidevkit/config.json` (projeto) > `~/.claude/aidevkit/config.json` (global) >
  defaults no código; valor de tipo errado cai no default com erro registrado.
- Latência p95 dos hooks Pre/Post MUST ser <= 300 ms; `doctor` MUST ter <= 40 linhas e `--json`.
- Saída voltada ao usuário MUST estar em pt-BR; identificadores e código em inglês.
- CLAUDE.md global MUST respeitar o orçamento de tamanho validado no CI.

## Fluxo de desenvolvimento e qualidade

- CI GitHub Actions em matriz `windows-latest` + `ubuntu-latest`: lint, `node --test`,
  `install --dry-run`, validação de schemas, gitleaks e teste de "sem dado pessoal".
- Antes de declarar pronto: build, teste e lint MUST ter sido executados, com saída em mãos.
- Diagnóstico: hipótese refutável escrita antes de mudar código; duas tentativas sem hipótese
  nova MUST parar para coletar evidência. Não consertar sintoma com causa raiz desconhecida.
- Commits MUST seguir Conventional Commits, no estilo do histórico do repo.

## Governance

Esta constituição prevalece sobre outras práticas do repo. Emendas MUST ser feitas por PR com
justificativa e, se a mudança quebrar princípio existente, plano de migração. Versionamento
semântico: MAJOR remove ou redefine princípio; MINOR adiciona princípio ou amplia guia;
PATCH esclarece redação. Todo PR/review MUST verificar conformidade; desvio MUST ser
justificado por escrito. Guia de execução: `docs/specs/2026-11-17-aidevkit-design.md` (branch `dev-notes`).

**Version**: 1.0.0 | **Ratified**: 2026-11-23 | **Last Amended**: 2026-11-23
