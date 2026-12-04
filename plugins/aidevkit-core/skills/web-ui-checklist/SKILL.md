---
name: web-ui-checklist
description: Use ao criar ou revisar tela, formulário, componente ou página pública para checar UX, acessibilidade e SEO. SEO só vale para páginas públicas; painéis autenticados ficam fora do índice.
---

# Checklist de UI/UX e SEO

## UI/UX

- Normalize a entrada; use máscaras quando ajudarem; mostre erro e estado com clareza.
- Funcione em desktop e mobile, com contraste adequado em tema claro e escuro (WCAG 2.1 AA quando aplicável).
- Interface simples; ícones com significado, mas nunca no lugar de um texto claro.
- UI otimista só quando for segura; prefira skeleton que imita o layout em vez de spinner genérico.

## SEO (apenas páginas públicas)

- Painéis e áreas autenticadas: `noindex`. Não acrescente complexidade de SEO a elas.
- Título e meta description únicos; um H1 claro; hierarquia lógica de headings.
- Texto alternativo em imagens; URLs limpas; `canonical`.
- `robots.txt` e `sitemap.xml`; status HTTP e redirecionamentos corretos.
- Open Graph; JSON-LD quando fizer sentido.
- Core Web Vitals (LCP, INP, CLS) medidos, não presumidos.
