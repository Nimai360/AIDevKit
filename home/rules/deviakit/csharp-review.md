---
paths:
  - "**/*.cs"
---

# C#: checklist ao escrever e revisar

Adaptado do csharp-reviewer do ECC (affaan-m/ECC@4adeee67, MIT).

**Antes de aplicar, veja o alvo do projeto:** `TargetFrameworkVersion v4.x` / `packages.config`
= .NET Framework legado. Ali NÃO introduza `record`, nullable reference types, `init`,
minimal API ou `CancellationToken` em API existente: siga o estilo do projeto
(`.ai-style-rules.md` se existir; senão rode a skill `inherit-legacy-style`).
Só os itens marcados (moderno) dependem de SDK-style/.NET 6+.

## Crítico: segurança
- SQL montado com concatenação/interpolação → parâmetro (`SqlParameter`, Dapper, EF).
- `Process.Start` com entrada externa sem validar.
- Caminho vindo de fora: `Path.GetFullPath` + checar prefixo da pasta permitida.
- `BinaryFormatter`, `NetDataContractSerializer`, Json.NET com `TypeNameHandling` ≠ `None`.
- Segredo/connection string no código ou em `App.config`/`appsettings` versionado.

## Crítico: erros que somem
- `catch { }`, `catch (Exception) { }`, `catch { return null; }` → tratar, ou logar com contexto e relançar.
- `throw ex;` (perde stack) → `throw;`.
- Fallback que esconde falha: valor padrão/lista vazia no lugar de erro real, sem log.
- Rede/arquivo/serial/banco sem timeout; trabalho transacional sem rollback.
- `IDisposable` sem `using` (conexão, stream, `SerialPort`, `Socket`, `Timer`).

## Alto: async e concorrência
- `.Result`, `.Wait()`, `.GetAwaiter().GetResult()` em código com contexto de UI/ASP.NET → deadlock. Use `await`.
- `async void` fora de event handler.
- Código de biblioteca sem `ConfigureAwait(false)`.
- Estado `static` mutável compartilhado entre threads/timers sem `lock`/`Interlocked`/`Concurrent*`.
- WinForms: controle tocado fora da thread de UI sem `Invoke`/`BeginInvoke`.

## Alto: tipos e invariantes
- O tipo deixa representar estado inválido? (ex.: dois `bool` que não podem ser `true` juntos → `enum`).
- Invariante violável por fora: campo público, setter público onde só o construtor deveria setar.
- Cast direto `(T)obj` sem checar → `is T t` / `as T`.
- String mágica para chave de config, rota, comando → `const`/`nameof`/`enum`.
- (moderno) Aviso de nullable suprimido com `!` sem justificativa.

## Médio
- Método > ~50 linhas ou aninhamento > 4 níveis → extrair, guard clause.
- Concatenação de string em loop → `StringBuilder`.
- `IEnumerable` enumerado mais de uma vez → materializar.
- (EF) N+1 em loop → `Include`; leitura sem `AsNoTracking`.

## Formato do achado
`[SEVERIDADE] título — arquivo:linha — problema — correção`.
Crítico/alto bloqueia a entrega; médio vai como observação.
