namespace Acme.Receive.Messaging;

public interface IAcmeBus
{
    Task Publish<T>(T message);
}

public class InMemoryBus : IAcmeBus
{
    public Task Publish<T>(T message)
    {
        return Task.CompletedTask;
    }
}

public interface IAcmeHandler<T>
{
    Task Handle(T message);
}

public record FileConverted(string Path);

public class ConvertedHandler : IAcmeHandler<FileConverted>
{
    public Task Handle(FileConverted message)
    {
        return Task.CompletedTask;
    }
}
