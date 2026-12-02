using Xunit;

namespace Acme.Calc.Tests;

public class CalcTests
{
    [Fact]
    public void Add()
    {
        Assert.Equal(3, new Calc().Add(1, 2));
    }
}
