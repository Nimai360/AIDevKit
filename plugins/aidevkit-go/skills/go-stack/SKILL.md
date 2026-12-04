---
name: go-stack
description: Use ao editar ou verificar código Go no projeto (build, testes, vet, lint, concorrência).
---

# Go: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `go.mod`: módulo, versão do Go, dependências; `go.work` para multi-módulo.
- Lint: `.golangci.yml`/`.golangci.yaml`/`.golangci.toml` indica golangci-lint.
- `Makefile`/`Taskfile.yml` podem definir alvos de build e teste do projeto.
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Prefira o wrapper `rtk`.

```bash
rtk go build ./...
rtk go test ./...                      # todos
rtk go test ./pkg/x -run TestY -v      # um teste só
rtk go test -race ./...                # condições de corrida
rtk go vet ./...
rtk golangci-lint run                  # só se houver config/uso no projeto
rtk format                             # ou: gofmt -l .
```

## 3. Testes
- Arquivos `*_test.go` ao lado do código, mesmo pacote (ou `pkg_test` para caixa-preta).
- Table-driven tests com `t.Run`; `t.Helper()`, `t.TempDir()`, `t.Cleanup()`.
- Fixtures em `testdata/` (ignorado pelo build).
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- Erro ignorado (`_ = f()`, `x, _ := ...`) ou retorno de `error` não checado.
- Erro sem contexto: use `fmt.Errorf("...: %w", err)` e `errors.Is/As`.
- Goroutine sem cancelamento: sem `context.Context`, vaza e nunca termina.
- Escrita em `nil map` dá panic; `nil slice` é ok para ler e `append`.
- Variável de loop capturada em goroutine (comportamento depende da versão do Go em `go.mod`).
- `interface` com ponteiro nil não é `== nil`.
- `defer` dentro de loop acumula até a função sair.
- Dado compartilhado sem mutex/canal: rode `-race`.
- `panic` em código de biblioteca; `time.After` em loop vaza timer.

## 5. Antes de dizer "pronto"
- `rtk go build ./...`, `rtk go test ./...`, `rtk go vet ./...` (e golangci-lint se usado) executados.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
