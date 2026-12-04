---
name: python-stack
description: Use ao editar ou verificar código Python no projeto (testes, lint, tipos, dependências).
---

# Python: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `pyproject.toml`: seções `[tool.pytest]`, `[tool.ruff]`, `[tool.mypy]`, `[tool.poetry]`, `[tool.uv]`.
- Gerenciador: `uv.lock` (uv), `poetry.lock` (poetry), `requirements*.txt` (pip), `Pipfile`.
- Config avulsa: `pytest.ini`, `tox.ini`, `setup.cfg`, `mypy.ini`, `.flake8`.
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Prefira o wrapper `rtk`. Se o projeto usa uv/poetry, prefixe (`uv run`, `poetry run`).

```bash
rtk pytest                 # testes
rtk pytest tests/test_x.py::test_y -x   # um teste só
rtk ruff check .           # lint
rtk ruff check . --fix     # só se pedido
rtk format                 # formatação (ou: ruff format .)
rtk mypy .                 # tipos (só se mypy estiver configurado)
rtk pip install -r requirements.txt     # dependências (pip)
```

## 3. Testes
- Moram em `tests/` ou `test_*.py` ao lado do código; ver `testpaths` no `pyproject.toml`.
- Fixtures em `conftest.py`; use `tmp_path`, `monkeypatch` e `parametrize` em vez de repetição.
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- `except:` ou `except Exception: pass` engole erro; capture o tipo específico e registre ou propague.
- Argumento default mutável (`def f(x=[])`) é compartilhado entre chamadas; use `None` e crie dentro.
- `Optional[T]` sem checagem de `None` estoura `AttributeError` longe da origem.
- `==` com `None`/booleanos: use `is None`.
- Closure em loop captura a variável, não o valor.
- `assert` some com `python -O`; não use para validar entrada.
- Import circular e efeito colateral em import de módulo.
- Tipos: não silencie com `# type: ignore` sem motivo escrito; `Any` esconde erro.

## 5. Antes de dizer "pronto"
- Build/import ok, `rtk pytest`, `rtk ruff check .` (e `rtk mypy .` se configurado) executados.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
