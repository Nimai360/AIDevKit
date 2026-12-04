using System.Threading;
using Xunit;

namespace Acme.Calc.Tests;

public class SlowTests
{
    [Fact]
    public void One() => Thread.Sleep(1500);

    [Fact]
    public void Two() => Thread.Sleep(1500);

    [Fact]
    public void Three() => Thread.Sleep(1500);
}
