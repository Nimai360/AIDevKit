# .NET: NetArchTest

Pacote: `NetArchTest.Rules` **1.3.2** (testes xUnit/NUnit/MSTest comuns). Alternativa com regras mais expressivas: `TngTech.ArchUnitNET.xUnit` **0.13.5**.

```
dotnet add tests/Acme.Architecture.Tests package NetArchTest.Rules --version 1.3.2
```

Regra: `Acme.Domain` não pode depender de `Acme.Infrastructure`.

```csharp
using NetArchTest.Rules;
using Xunit;

public class LayerTests
{
    [Fact]
    public void Domain_nao_depende_de_Infrastructure()
    {
        var result = Types.InAssembly(typeof(Acme.Domain.Order).Assembly)
            .ShouldNot()
            .HaveDependencyOn("Acme.Infrastructure")
            .GetResult();

        Assert.True(result.IsSuccessful,
            "Violações: " + string.Join(", ", result.FailingTypeNames ?? Array.Empty<string>()));
    }
}
```

Prova da regra: adicione um `using Acme.Infrastructure;` com uso real num tipo do Domain, rode `dotnet test --filter Architecture` e veja falhar com o nome do tipo; desfaça.

Cuidado: `typeof(...)` precisa apontar para um tipo que exista no assembly certo; assembly vazio faz a regra passar sem checar nada.
