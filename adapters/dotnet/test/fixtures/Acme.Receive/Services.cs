using Acme.Receive.Messaging;

namespace Acme.Receive.Services;

public interface IFileProcessor
{
    Task ProcessFile(string path, CancellationToken ct);
}

public class FileProcessor(IAcmeBus bus) : IFileProcessor
{
    public async Task ProcessFile(string path, CancellationToken ct)
    {
        await bus.Publish(new FileConverted(path));
    }
}

public class ConverterOptions
{
    public bool Enabled { get; set; }
}

public class WorkerJob(IServiceScopeFactory f) : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken ct)
    {
        return Run(ct);
    }

    public async Task Run(CancellationToken ct)
    {
        using var scope = f.CreateScope();
        var processor = scope.ServiceProvider.GetRequiredService<IFileProcessor>();
        await processor.ProcessFile("inbox", ct);
    }
}
