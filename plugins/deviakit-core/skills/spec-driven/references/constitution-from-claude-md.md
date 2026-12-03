# Constitution a partir das regras globais

Ao rodar `/speckit-constitution`, derive os princípios das regras que o usuário já mantém no CLAUDE.md global. Escreva cada princípio com palavras do projeto (use `Acme` em exemplos); não cole o texto original, que é pessoal.

| Seção do CLAUDE.md global | Princípio na constitution |
|---|---|
| Verificação | Prova por teste no projeto, não por script descartável. O teste exercita o caminho de produção. Build, teste e lint rodados antes de dar como pronto. |
| Diagnóstico | Hipótese refutável antes de corrigir. Duas tentativas sem hipótese nova: coletar evidência. Teste que falha antes do fix. Sem conserto de sintoma com causa raiz desconhecida. |
| Arquitetura | Fronteiras explícitas (portas e adaptadores) para sistemas externos; padrões só quando a complexidade justifica; degradação graciosa quando dependência externa falha. |
| Configuração / Secrets | Nada de valor de ambiente no código; configuração por interface; segredos só no mecanismo de segredos da plataforma, nunca no repositório. |
| Segurança | Validação e autorização no servidor; propriedade de recurso (IDOR); saída codificada; limites de taxa em endpoints críticos; nunca confiar em validação do frontend. |

Regras de cada projeto (stack, convenções de commit, estrutura) entram ao lado, a partir do CLAUDE.md do próprio projeto e da estrutura do repositório.
