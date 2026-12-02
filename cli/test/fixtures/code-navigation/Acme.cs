// Fixture das receitas ast-grep (skill code-navigation). Não é compilada.
using System;
using System.Net.Http;

namespace Acme.Orders;

public class OrderClient
{
    public void Safe()
    {
        try { Run(); }
        catch (Exception ex) { Log(ex); }
    }

    public void Swallow()
    {
        try { Run(); }
        catch (Exception) { }
    }

    public HttpClient Build() => new HttpClient();

    public HttpClient Fine(IHttpClientFactory factory) => factory.CreateClient();

    public async void OnMessage(string body)
    {
        await Task.Delay(1);
    }

    public async Task HandleAsync(string body)
    {
        await Task.Delay(1);
    }
}
