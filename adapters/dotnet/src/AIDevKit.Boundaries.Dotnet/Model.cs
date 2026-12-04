using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;

namespace AIDevKit.Boundaries.Dotnet;

// Formato: specs/005-fase-5-fronteiras/data-model.md §1 (validado pelo núcleo em cli/src/index/schema.mjs).
public sealed record BoundaryNode(
    string Id, string Kind, string? Name = null, string? Owner = null, string? File = null,
    int? Line = null, string? Lang = null, string? Method = null, string? Path = null);

public sealed record BoundaryEdge(string From, string To, string Kind, SortedDictionary<string, object?> Meta);

public sealed class Boundaries
{
    public int Version { get; init; } = 1;
    public string GeneratedAt { get; set; } = "";
    public string? Commit { get; init; }
    public string Lang { get; init; } = "dotnet";
    public List<BoundaryNode> Nodes { get; } = [];
    public List<BoundaryEdge> Edges { get; } = [];
    public SortedDictionary<string, int> Stats { get; } = new() { ["files"] = 0, ["unresolved"] = 0 };

    // Nó com arquivo vence nó sem arquivo (mesmo id).
    public void Node(BoundaryNode node)
    {
        var i = Nodes.FindIndex(x => x.Id == node.Id);
        if (i < 0) Nodes.Add(node);
        else if (Nodes[i].File is null && node.File is not null) Nodes[i] = node;
    }

    public void Edge(BoundaryEdge edge)
    {
        if (!Edges.Any(x => x.Kind == edge.Kind && x.From == edge.From && x.To == edge.To)) Edges.Add(edge);
    }

    public void Sort()
    {
        Nodes.Sort((a, b) => string.CompareOrdinal(a.Id, b.Id));
        Edges.Sort((a, b) =>
        {
            var k = string.CompareOrdinal(a.Kind, b.Kind);
            if (k != 0) return k;
            var f = string.CompareOrdinal(a.From, b.From);
            return f != 0 ? f : string.CompareOrdinal(a.To, b.To);
        });
    }
}

public sealed record MessagePattern(string? Publish, string? Consume, string TopicFrom, string? Namespace = null, bool ConsumeByCall = false);

public static class Symbols
{
    private static readonly SymbolDisplayFormat Qualified = new(
        globalNamespaceStyle: SymbolDisplayGlobalNamespaceStyle.Omitted,
        typeQualificationStyle: SymbolDisplayTypeQualificationStyle.NameAndContainingTypesAndNamespaces,
        genericsOptions: SymbolDisplayGenericsOptions.IncludeTypeParameters,
        miscellaneousOptions: SymbolDisplayMiscellaneousOptions.ExpandNullable);

    public static string Display(ITypeSymbol type) => type.ToDisplayString(Qualified);
    public static string TypeId(ITypeSymbol type) => "cs:" + Display(type);
    public static string MethodId(IMethodSymbol method) => TypeId(method.ContainingType) + "." + method.Name;
    public static string Relative(string root, string file) => System.IO.Path.GetRelativePath(root, file).Replace('\\', '/');
    public static int Line(Location location) => location.GetLineSpan().StartLinePosition.Line + 1;
    public static string At(string root, Location location) => $"{Relative(root, location.SourceTree!.FilePath)}:{Line(location)}";

    public static Location? SourceLocation(ISymbol symbol) => symbol.Locations.FirstOrDefault(x => x.IsInSource);

    public static string AddType(Boundaries b, ITypeSymbol type, string root)
    {
        var loc = SourceLocation(type.OriginalDefinition) ?? SourceLocation(type);
        b.Node(loc is null
            ? new(TypeId(type), "type", type.Name, Lang: "cs")
            : new(TypeId(type), "type", type.Name, File: Relative(root, loc.SourceTree!.FilePath), Line: Line(loc), Lang: "cs"));
        return TypeId(type);
    }

    public static string AddMethod(Boundaries b, IMethodSymbol method, string root)
    {
        var loc = SourceLocation(method.OriginalDefinition) ?? SourceLocation(method);
        var id = MethodId(method);
        b.Node(loc is null
            ? new(id, "method", method.Name, method.ContainingType.Name, Lang: "cs")
            : new(id, "method", method.Name, method.ContainingType.Name, Relative(root, loc.SourceTree!.FilePath), Line(loc), "cs"));
        return id;
    }

    // Espelho de cli/src/index/routes.mjs (research D12) para rotas do servidor (sem ${}).
    public static string? NormalizePath(string raw)
    {
        var p = Regex.Replace(raw.Trim(), @"^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*", "");
        p = Regex.Replace(p, @"[?#].*$", "");
        p = Regex.Replace(p, @"\{[^}]*\}", "{}");
        p = Regex.Replace(p, @"(^|/):[A-Za-z_]\w*", "$1{}");
        if (!p.StartsWith('/')) p = "/" + p;
        p = Regex.Replace(p, "/{2,}", "/").ToLowerInvariant();
        if (p.Length > 1) p = p.TrimEnd('/');
        return p.Length == 0 ? "/" : p;
    }

    public static string AddRoute(Boundaries b, string method, string rawPath)
    {
        var verb = method.ToUpperInvariant();
        var path = NormalizePath(rawPath) ?? "/";
        var id = $"http:{verb} {path}";
        b.Node(new(id, "route", Method: verb, Path: path));
        return id;
    }

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = true,
    };
}
