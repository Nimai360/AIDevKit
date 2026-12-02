using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Deviakit.Boundaries.Dotnet;

// [Route] + [Http{Get,Post,Put,Delete,Patch}] (com [controller]/[action]) e Map{Get,...} em
// WebApplication/IEndpointRouteBuilder. DTO = parâmetro [FromBody] ou 1º parâmetro complexo.
public static class HttpExtractor
{
    private static readonly string[] Verbs = ["Get", "Post", "Put", "Delete", "Patch"];

    public static void Extract(Compilation compilation, string root, Boundaries b, Program.Settings _)
    {
        foreach (var tree in compilation.SyntaxTrees.Where(t => Program.IsSource(root, t.FilePath)))
        {
            var model = compilation.GetSemanticModel(tree);
            var nodes = tree.GetRoot().DescendantNodes().ToList();
            foreach (var cls in nodes.OfType<ClassDeclarationSyntax>()) Controller(cls, model, root, b);
            foreach (var inv in nodes.OfType<InvocationExpressionSyntax>()) Minimal(inv, model, root, b);
        }
    }

    private static void Controller(ClassDeclarationSyntax cls, SemanticModel model, string root, Boundaries b)
    {
        if (model.GetDeclaredSymbol(cls) is not INamedTypeSymbol type || type.IsAbstract) return;
        var controllerName = type.Name.EndsWith("Controller", StringComparison.Ordinal) ? type.Name[..^"Controller".Length] : type.Name;
        var prefix = RouteTemplate(type.GetAttributes()) ?? "";
        foreach (var method in type.GetMembers().OfType<IMethodSymbol>().Where(m => m.MethodKind == MethodKind.Ordinary && m.DeclaredAccessibility == Accessibility.Public))
        {
            foreach (var attr in method.GetAttributes())
            {
                var verb = Verb(attr);
                if (verb is null) continue;
                var template = attr.ConstructorArguments.FirstOrDefault().Value as string ?? RouteTemplate(method.GetAttributes()) ?? "";
                var full = template.StartsWith('/') || template.StartsWith("~/", StringComparison.Ordinal)
                    ? template.TrimStart('~')
                    : $"{prefix}/{template}";
                full = full.Replace("[controller]", controllerName, StringComparison.OrdinalIgnoreCase)
                           .Replace("[action]", method.Name, StringComparison.OrdinalIgnoreCase);
                var from = Symbols.AddMethod(b, method, root);
                var to = Symbols.AddRoute(b, verb, full);
                var at = attr.ApplicationSyntaxReference?.GetSyntax().GetLocation() ?? Symbols.SourceLocation(method)!;
                b.Edge(new(from, to, "http_serves", new()
                {
                    ["at"] = Symbols.At(root, at),
                    ["request"] = Request(method.Parameters) is { } r ? Symbols.Display(r) : null,
                    ["response"] = null,
                }));
            }
        }
    }

    private static void Minimal(InvocationExpressionSyntax inv, SemanticModel model, string root, Boundaries b)
    {
        if (inv.Expression is not MemberAccessExpressionSyntax access) return;
        var name = access.Name.Identifier.ValueText;
        if (!name.StartsWith("Map", StringComparison.Ordinal) || !Verbs.Contains(name[3..])) return;
        var receiver = model.GetTypeInfo(access.Expression).Type;
        if (receiver is null || !(receiver.Name == "IEndpointRouteBuilder" || receiver.AllInterfaces.Any(i => i.Name == "IEndpointRouteBuilder"))) return;
        var args = inv.ArgumentList.Arguments;
        if (args.Count < 2 || model.GetConstantValue(args[0].Expression).Value is not string path) return;
        var handler = args[1].Expression;
        string from;
        if (handler is LambdaExpressionSyntax or AnonymousMethodExpressionSyntax)
        {
            var file = Symbols.Relative(root, inv.SyntaxTree.FilePath);
            var line = Symbols.Line(handler.GetLocation());
            from = $"cs:{file}#lambda@{line}";
            b.Node(new(from, "method", $"lambda@{line}", File: file, Line: line, Lang: "cs"));
        }
        else
        {
            var info = model.GetSymbolInfo(handler);
            if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is not IMethodSymbol target) return;
            from = Symbols.AddMethod(b, target, root);
        }
        var to = Symbols.AddRoute(b, name[3..], path);
        var parameters = model.GetSymbolInfo(handler).Symbol is IMethodSymbol hm ? hm.Parameters : [];
        b.Edge(new(from, to, "http_serves", new()
        {
            ["at"] = Symbols.At(root, inv.GetLocation()),
            ["request"] = Request(parameters) is { } r ? Symbols.Display(r) : null,
            ["response"] = null,
        }));
    }

    private static ITypeSymbol? Request(IEnumerable<IParameterSymbol> parameters)
    {
        var list = parameters.ToList();
        var body = list.FirstOrDefault(p => p.GetAttributes().Any(a => a.AttributeClass?.Name == "FromBodyAttribute"));
        return body?.Type ?? list.FirstOrDefault(p => IsComplex(p.Type))?.Type;
    }

    // Tipo de domínio (classe/record/struct do usuário), não primitivo nem tipo do framework.
    private static bool IsComplex(ITypeSymbol t) =>
        t.SpecialType == SpecialType.None
        && t.TypeKind is TypeKind.Class or TypeKind.Struct
        && !(t.ContainingNamespace?.ToDisplayString() ?? "").StartsWith("System", StringComparison.Ordinal)
        && !(t.ContainingNamespace?.ToDisplayString() ?? "").StartsWith("Microsoft", StringComparison.Ordinal);

    private static string? RouteTemplate(IEnumerable<AttributeData> attrs) =>
        attrs.FirstOrDefault(a => a.AttributeClass?.Name == "RouteAttribute")?.ConstructorArguments.FirstOrDefault().Value as string;

    private static string? Verb(AttributeData attr)
    {
        var n = attr.AttributeClass?.Name;
        if (n is null || !n.StartsWith("Http", StringComparison.Ordinal) || !n.EndsWith("Attribute", StringComparison.Ordinal)) return null;
        var v = n[4..^"Attribute".Length];
        return Verbs.Contains(v) ? v.ToUpperInvariant() : null;
    }
}
