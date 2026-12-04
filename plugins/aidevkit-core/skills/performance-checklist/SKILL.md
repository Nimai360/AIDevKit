---
name: performance-checklist
description: Use ao revisar ou planejar código com acesso a banco, rede ou renderização de lista para checar os gargalos comuns de desempenho antes de otimizar. Vale para consulta, endpoint, job e tela com muitos dados.
---

# Checklist de desempenho

Quando for relevante, verifique:

- N+1 em consultas e índices ausentes para os filtros e ordenações usados.
- Chamadas bloqueantes em caminho quente e idas à rede desnecessárias (agrupe, paralelize).
- Pool de conexões dimensionado e reutilizado; sem abrir conexão por requisição.
- Paginação em toda listagem que pode crescer; nunca devolva tabela inteira.
- Cache só quando justificado: com chave, expiração e invalidação definidas.
- Ativos: compressão e minificação; lazy loading para imagem e módulo fora da dobra.

## Consulta de banco

Para trabalho de desempenho de consulta, use `EXPLAIN ANALYZE` (ou equivalente do banco)
e leia o plano real: varredura sequencial, estimativa de linhas errada, ordenação em disco.

## Regra de ouro

Regra: meça antes de otimizar. Sem medição antes e depois, a complexidade extra não se justifica.
Registre o número que motivou a mudança no commit ou no PR.
