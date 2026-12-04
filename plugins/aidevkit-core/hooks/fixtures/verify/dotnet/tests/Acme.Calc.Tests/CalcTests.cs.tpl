namespace Acme.Calc.Tests;

public class CalcTests
{
    [Fact]
    public void Add_TwoAndTwo_ReturnsFour()
    {
        Assert.Equal(4, Calc.Add(2, 2));
    }

    [Fact]
    public void Add_Zeros_ReturnsZero()
    {
        Assert.Equal(0, Calc.Add(0, 0));
    }
}
