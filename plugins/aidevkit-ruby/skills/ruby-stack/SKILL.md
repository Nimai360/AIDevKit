---
name: ruby-stack
description: Use ao editar ou verificar código Ruby no projeto (bundler, rspec/minitest, rubocop, Rails).
---

# Ruby: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `Gemfile` e `Gemfile.lock`: gems de teste e lint; `.ruby-version`; `*.gemspec` se for gem.
- Testes: `.rspec` + `spec/` (RSpec) ou `test/` (Minitest); `Rakefile` define tarefas.
- Lint: `.rubocop.yml`; tipos opcionais: `sorbet/`, `sig/` (RBS/Steep).
- Rails: `bin/rails`, `config/application.rb`.
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Prefira o wrapper `rtk`. Use `bundle exec` quando o wrapper não o aplicar.

```bash
bundle install
rtk rspec                              # todos (RSpec)
rtk rspec spec/models/user_spec.rb:42  # um só (arquivo:linha)
rtk rake test                          # Minitest / tarefa do Rakefile
rtk rubocop                            # lint
rtk rubocop -a                         # autocorreção segura, só se pedido
rtk format                             # formatação, se configurada
```

## 3. Testes
- RSpec em `spec/` (`*_spec.rb`), Minitest em `test/` (`*_test.rb`).
- Fixtures/factories: `spec/factories` (FactoryBot) ou `test/fixtures`; `let`, `before`, `subject`.
- Rails: `rails_helper.rb`/`spec_helper.rb` carregam o ambiente; transações limpam o banco.
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- `rescue => e` engolindo erro sem log nem re-raise; `rescue Exception` pega até `Interrupt`.
- `rescue nil` (modificador) esconde qualquer falha.
- `nil` inesperado: `NoMethodError` longe da origem; use `&.`, `fetch`, `dig` com consciência.
- Monkey patch / `refine` global altera comportamento de outras gems.
- Mutação de string/array compartilhado; falta de `# frozen_string_literal: true`.
- `update`/`save` sem bang ignoram falha de validação; `save!`/`update!` levantam.
- Callbacks do ActiveRecord e `default_scope` com efeito oculto; N+1 sem `includes`.
- `method_missing` sem `respond_to_missing?`.
- Teste `pending`/`skip`/`xit` esquecido faz suíte passar sem rodar.

## 5. Antes de dizer "pronto"
- `rtk rspec` (ou `rtk rake test`) e `rtk rubocop` executados; build/boot do app se Rails.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
