using Acme.Receive.Messaging;
using Acme.Receive.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddScoped<IFileProcessor, FileProcessor>();
builder.Services.AddSingleton<IAcmeBus, InMemoryBus>();
builder.Services.AddTransient<IAcmeHandler<FileConverted>, ConvertedHandler>();
builder.Services.AddHostedService<WorkerJob>();
builder.Services.Configure<ConverterOptions>(builder.Configuration.GetSection("Converter"));

var app = builder.Build();

app.MapControllers();
app.MapGet("/api/health", () => "ok");

app.Run();
