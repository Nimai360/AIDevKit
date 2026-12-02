using Xunit;

namespace Acme.Calc.Tests;

public class PipelineTests
{
    [Fact]
    public void Pipeline()
    {
        var sum = new Calc().Add(1, 2);
        Assert.Equal("3", new Formatter().Money(sum));
    }
}
