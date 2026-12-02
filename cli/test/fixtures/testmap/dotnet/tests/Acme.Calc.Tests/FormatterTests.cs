using Xunit;

namespace Acme.Calc.Tests;

public class FormatterTests
{
    [Fact]
    public void Money()
    {
        Assert.Equal("1", new Formatter().Money(1));
    }
}
