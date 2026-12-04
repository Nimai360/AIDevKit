---
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.js"
  - "**/*.jsx"
  - "**/*.mjs"
  - "**/*.py"
---

# Foco extra ao escrever e revisar código

Adaptado de silent-failure-hunter e type-design-analyzer do ECC (affaan-m/ECC@4adeee67, MIT).
Para C#, veja `csharp-review.md`.

## Falha silenciosa
- `catch {}` / `.catch(() => [])` / `except: pass`: erro virando `null` ou vazio sem contexto.
- Fallback que parece gracioso mas esconde a falha e empurra o bug para depois.
- Stack perdido (rethrow genérico), promise sem `await`/`catch`.
- Rede/arquivo/banco sem timeout; operação em várias etapas sem rollback.
- Log sem contexto suficiente ou com severidade errada.

## Desenho de tipos
- O tipo impede estado ilegal? União discriminada/`enum` no lugar de flags combináveis.
- Invariante violável de fora (campo mutável exposto, objeto aceito sem validar no construtor/fábrica).
- `any` / `as` / `!` usados como saída de emergência.
