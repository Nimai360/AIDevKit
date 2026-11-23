# TypeScript: dependency-cruiser

Pacote: `dependency-cruiser` **18.9.0** (`engines.node`: `^22||^24||>=26`).

Node 20: não instale a 18.x. Confira antes de fixar: `npm view dependency-cruiser@<major> engines`. Verificado: a linha 17 (`17.4.3`) declara `^20.12||^22||>=24`; use `17.x` em Node 20.12+.

```
npm pkg set devDependencies.dependency-cruiser=18.9.0 && npm install
```

`.dependency-cruiser.cjs` mínimo (domínio não depende de infraestrutura):

```js
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'domain-nao-depende-de-infrastructure',
      severity: 'error',
      from: { path: '^src/domain' },
      to: { path: '^src/infrastructure' },
    },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' }, doNotFollow: { path: 'node_modules' } },
};
```

Script no `package.json`:

```json
{ "scripts": { "arch": "depcruise src --config .dependency-cruiser.cjs" } }
```

Prova da regra: em `src/domain/order.ts` acrescente `import '../infrastructure/db'`, rode `npm run arch`, veja o erro `domain-nao-depende-de-infrastructure`; desfaça.

Cuidado: `from.path` precisa casar com as pastas reais; regra que não casa nada passa vazia.
