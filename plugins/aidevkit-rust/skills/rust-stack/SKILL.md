---
name: rust-stack
description: Use ao editar ou verificar código Rust no projeto (cargo build, testes, clippy, rustfmt).
---

# Rust: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `Cargo.toml`: `[workspace]` e `members`, features, edition, `[lints]`.
- `Cargo.lock`, `rust-toolchain.toml` (versão fixada), `clippy.toml`, `rustfmt.toml`.
- Em workspace, escolha o crate: `-p <crate>` ou `--workspace`.
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Prefira o wrapper `rtk`.

```bash
rtk cargo build
rtk cargo check --workspace --all-targets
rtk cargo test                          # todos
rtk cargo test nome_do_teste -- --nocapture   # um teste só
rtk cargo test -p meu_crate
rtk cargo clippy --all-targets -- -D warnings # clippy (lint)
rtk cargo fmt --check                   # formatação
```

## 3. Testes
- Unitários em `#[cfg(test)] mod tests` no próprio arquivo; integração em `tests/`.
- Doctests em comentários `///` também rodam com `cargo test`.
- Fixtures: `tempfile`, arquivos em `tests/fixtures/`; sem estado global entre testes.
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- `unwrap()`/`expect()` em produção: vira panic; propague com `?` e erro tipado.
- `let _ = resultado;` descarta `Result` em silêncio; trate ou comente o motivo.
- `as` em conversão numérica trunca sem aviso; prefira `try_from`.
- `unsafe` sem comentário `// SAFETY:` justificando o invariante.
- Indexação `v[i]` e divisão por zero dão panic; use `get`.
- `clone()` para escapar do borrow checker esconde custo e design ruim.
- `Mutex` com lock mantido através de `.await` causa deadlock.
- Overflow aritmético só dá panic em debug; em release dá wrap.
- Não silencie com `#[allow(...)]` sem motivo escrito.

## 5. Antes de dizer "pronto"
- `rtk cargo build`, `rtk cargo test`, `rtk cargo clippy` e `rtk cargo fmt --check` executados.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
