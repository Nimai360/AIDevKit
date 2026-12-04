---
name: dotnet-gdrive-artifacts
description: Use ao compilar ou testar projeto .NET dentro de pasta sincronizada (Google Drive, OneDrive, Dropbox) ou ao ver UnauthorizedAccessException em CreateAppHost. Explica o --artifacts-path e o guard opcional H12.
---

# .NET em pasta sincronizada

O cliente de sync (Drive, OneDrive, Dropbox) trava `obj/.../apphost.exe` durante o build e
causa `UnauthorizedAccessException` em `CreateAppHost`.

## Regra

- Nunca compile nem teste com `obj`/`bin` dentro da pasta sincronizada.
- Use sempre `--artifacts-path` apontando para temp:

```bash
dotnet build X.csproj --artifacts-path "$TEMP/<projeto>-artifacts"
dotnet test  X.csproj --artifacts-path "$TEMP/<projeto>-artifacts"
```

- Não diagnostique esse erro de novo: é ambiente, não código.

## Guard H12 (opcional)

O hook `guard-dotnet-gdrive` (H12) bloqueia `dotnet build`/`dotnet test` sem
`--artifacts-path` quando o diretório está numa pasta sincronizada, e devolve o comando
corrigido. Ele fica inerte até você listar as pastas, por máquina, em
`~/.claude/aidevkit/config.json`:

```json
{ "guards": { "syncedPaths": ["<caminho-da-pasta-sincronizada>"] } }
```

`syncedPaths` vem vazio por padrão; vazio significa que o H12 libera tudo.
