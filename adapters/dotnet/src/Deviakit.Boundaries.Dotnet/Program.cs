using System.Runtime.CompilerServices;
using System.Text.Json;
using Microsoft.Build.Locator;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.MSBuild;

namespace Deviakit.Boundaries.Dotnet;

// Contrato: specs/005-fase-5-fronteiras/contracts/adapter.md.
// Uso: --root <dir> --config <json> --out <arquivo>. Exit 0 ok; 3 pré-requisito do projeto ausente; outro = falha.
public static class Program
{
    public delegate void Extractor(Compilation compilation, string root, Boundaries boundaries, Settings settings);

    public sealed record Settings(IReadOnlyList<MessagePattern> Patterns);

    // Extratores registrados (T015–T017).
    private static readonly Extractor[] Extractors =
    [
        DiExtractor.Extract,
        HttpExtractor.Extract,
        MessagingExtractor.Extract,
        ConfigExtractor.Extract,
    ];

    public static async Task<int> Main(string[] args)
    {
        Dictionary<string, string> a;
        try { a = ParseArgs(args); }
        catch (ArgumentException e) { Console.Error.WriteLine("erro: " + e.Message); return 2; }
        var root = Path.GetFullPath(a["root"]);
        var projects = FindProjects(root);
        foreach (var project in projects)
        {
            if (!File.Exists(Path.Combine(Path.GetDirectoryName(project)!, "obj", "project.assets.json")))
            {
                Console.Error.WriteLine($"aviso: rode dotnet restore em {Symbols.Relative(root, project)}");
                return 3;
            }
        }
        try
        {
            if (!MSBuildLocator.IsRegistered) MSBuildLocator.RegisterDefaults();
            return await Run(root, a["config"], a["out"], projects);
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("erro: " + e.Message);
            return 1;
        }
    }

    // Separado de Main: tipos do MSBuild só podem carregar depois do MSBuildLocator.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static async Task<int> Run(string root, string configFile, string outFile, List<string> projects)
    {
        using var config = JsonDocument.Parse(await File.ReadAllTextAsync(configFile));
        using var workspace = MSBuildWorkspace.Create(WorkspaceProperties(root, config.RootElement));
        var warned = 0;
        workspace.RegisterWorkspaceFailedHandler(e =>
        {
            if (e.Diagnostic.Kind == WorkspaceDiagnosticKind.Failure && warned++ < 3)
                Console.Error.WriteLine("aviso: " + e.Diagnostic.Message.Split('\n')[0].Trim());
        });
        var settings = new Settings(ReadPatterns(config.RootElement));
        var boundaries = new Boundaries();
        var files = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var compilation in await LoadCompilations(workspace, root, projects))
        {
            foreach (var tree in compilation.SyntaxTrees.Where(t => IsSource(root, t.FilePath))) files.Add(Symbols.Relative(root, tree.FilePath));
            foreach (var extract in Extractors) extract(compilation, root, boundaries, settings);
        }
        boundaries.Stats["files"] = files.Count;
        boundaries.GeneratedAt = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");
        boundaries.Sort();
        var output = Path.GetFullPath(outFile);
        Directory.CreateDirectory(Path.GetDirectoryName(output)!);
        var tmp = output + ".tmp";
        await File.WriteAllTextAsync(tmp, JsonSerializer.Serialize(boundaries, Symbols.Json) + "\n");
        File.Move(tmp, output, true);
        return 0;
    }

    // Só código do projeto: dentro da raiz e fora de bin/obj (exclui *.g.cs gerados).
    public static bool IsSource(string root, string? file)
    {
        if (string.IsNullOrEmpty(file)) return false;
        var rel = Symbols.Relative(root, file);
        if (rel.StartsWith("../", StringComparison.Ordinal) || Path.IsPathRooted(rel)) return false;
        return !rel.Split('/').Any(s => s is "bin" or "obj" or "node_modules");
    }

    private static List<string> FindProjects(string root) =>
        Directory.EnumerateFiles(root, "*.csproj", SearchOption.AllDirectories)
            .Where(p => IsSource(root, p))
            .OrderBy(p => p, StringComparer.Ordinal)
            .ToList();

    private static Dictionary<string, string> ParseArgs(string[] args)
    {
        var r = new Dictionary<string, string>(StringComparer.Ordinal);
        for (var i = 0; i + 1 < args.Length; i += 2) r[args[i].TrimStart('-')] = args[i + 1];
        foreach (var k in new[] { "root", "config", "out" })
            if (!r.ContainsKey(k)) throw new ArgumentException("uso: --root <dir> --config <json> --out <arquivo>");
        return r;
    }

    // Raiz em pasta sincronizada → saída do build fora dela (guards.syncedPaths).
    private static Dictionary<string, string> WorkspaceProperties(string root, JsonElement config)
    {
        var synced = config.TryGetProperty("guards", out var g) && g.TryGetProperty("syncedPaths", out var ps) && ps.ValueKind == JsonValueKind.Array
            && ps.EnumerateArray().Select(x => x.GetString()).Where(x => !string.IsNullOrWhiteSpace(x))
                .Any(x => (root + Path.DirectorySeparatorChar).StartsWith(Path.GetFullPath(x!).TrimEnd('\\', '/') + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase));
        return synced
            ? new() { ["UseArtifactsOutput"] = "true", ["ArtifactsPath"] = Path.Combine(Path.GetTempPath(), "deviakit-artifacts", Path.GetFileName(root)) }
            : new();
    }

    private static async Task<List<Compilation>> LoadCompilations(MSBuildWorkspace workspace, string root, List<string> projects)
    {
        var solution = Directory.EnumerateFiles(root, "*.sln", SearchOption.TopDirectoryOnly)
            .Concat(Directory.EnumerateFiles(root, "*.slnx", SearchOption.TopDirectoryOnly))
            .OrderBy(x => x, StringComparer.Ordinal).FirstOrDefault();
        var loaded = new List<Project>();
        if (solution is not null) loaded.AddRange((await workspace.OpenSolutionAsync(solution)).Projects);
        else foreach (var p in projects) loaded.Add(await workspace.OpenProjectAsync(p));
        var result = new List<Compilation>();
        foreach (var p in loaded.Where(p => p.Language == LanguageNames.CSharp).OrderBy(p => p.FilePath, StringComparer.Ordinal))
        {
            var c = await p.GetCompilationAsync();
            if (c is not null) result.Add(c);
        }
        return result;
    }

    private static List<MessagePattern> ReadPatterns(JsonElement config)
    {
        var r = new List<MessagePattern>();
        if (!config.TryGetProperty("boundaries", out var b) || !b.TryGetProperty("messagePatterns", out var ps) || ps.ValueKind != JsonValueKind.Array) return r;
        foreach (var item in ps.EnumerateArray())
        {
            string? Str(string k) => item.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            r.Add(new(Str("publish"), Str("consume"), Str("topicFrom") ?? "typeName"));
        }
        return r;
    }
}
