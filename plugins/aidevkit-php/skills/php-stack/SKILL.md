---
name: php-stack
description: Use ao editar ou verificar código PHP no projeto (composer, phpunit, análise estática, estilo).
---

# PHP: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `composer.json`: seção `scripts` (test, lint, analyse), `require-dev`, versão do PHP; `composer.lock`.
- Testes: `phpunit.xml`/`phpunit.xml.dist` (ou Pest, se em `require-dev`).
- Análise: `phpstan.neon`/`psalm.xml`; estilo: `.php-cs-fixer.php`, `phpcs.xml`, `pint.json`.
- Framework: `artisan` (Laravel), `bin/console` (Symfony).
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Não há wrapper `rtk` para PHP: comando cru. Prefira os `scripts` do `composer.json`.

```bash
composer install
composer test                         # se existir em scripts
vendor/bin/phpunit                    # todos
vendor/bin/phpunit --filter testNome tests/Unit/XTest.php   # um só
vendor/bin/phpstan analyse            # tipos/análise estática
vendor/bin/php-cs-fixer fix --dry-run --diff   # estilo (ou phpcs / pint --test)
php -l arquivo.php                    # checagem de sintaxe
```

## 3. Testes
- Em `tests/` (`Unit`, `Feature`/`Integration`), classes `*Test` estendendo `TestCase`.
- `setUp()`/`tearDown()`, data providers (`#[DataProvider]`), mocks nativos do PHPUnit.
- Banco: transação ou SQLite em memória conforme o projeto já faz.
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- Falta de `declare(strict_types=1);` faz coerção silenciosa de tipos.
- `==` frouxo (`"0" == false`, `"abc" == 0`); use `===` e `in_array(..., true)`.
- Operador `@` suprime erro; trate o retorno em vez de calar.
- `catch (\Throwable $e) {}` vazio; funções que retornam `false` em falha (`file_get_contents`, `json_decode`) sem checar.
- `json_decode` sem `JSON_THROW_ON_ERROR`.
- Null não tratado em propriedade tipada `?T`; `isset`/`empty` confundem `0`, `""`, `null`.
- SQL por concatenação: use prepared statements.
- Array copiado por valor vs objeto por referência de handle.

## 5. Antes de dizer "pronto"
- Testes (`vendor/bin/phpunit` ou `composer test`), análise estática e estilo executados.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
