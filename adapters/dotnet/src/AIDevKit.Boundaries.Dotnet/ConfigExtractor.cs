using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AIDevKit.Boundaries.Dotnet;

// Configure<T>(...GetSection("X")) → T reads_config cfg:X; GetSection("X") avulso dentro de método → método reads_config cfg:X.
public static class ConfigExtractor
{
    public static void Extract(Compilation compilation, string root, Boundaries b, Program.Settings settings)
    {
        foreach (var tree in compilation.SyntaxTrees.Where(t => Program.IsSource(root, t.FilePath)))
        {
            var model = compilation.GetSemanticModel(tree);
            foreach (var inv in tree.GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                if (Section(inv, model) is not { } section) continue;
                var configure = inv.Ancestors().OfType<InvocationExpressionSyntax>().FirstOrDefault(a => IsConfigure(a, model, out _));
                string from;
                InvocationExpressionSyntax at;
                if (configure is not null && IsConfigure(configure, model, out var options))
                {
                    from = Symbols.AddType(b, options!, root);
                    at = configure;
                }
                else
                {
                    if (model.GetEnclosingSymbol(inv.SpanStart) is not IMethodSymbol owner || owner.IsImplicitlyDeclared || owner.Name == "<Main>$") continue;
                    from = Symbols.AddMethod(b, owner, root);
                    at = inv;
                }
                var id = "cfg:" + section;
                b.Node(new(id, "config", section));
                b.Edge(new(from, id, "reads_config", new() { ["at"] = Symbols.At(root, at.GetLocation()) }));
            }
        }
    }

    private static string? Section(InvocationExpressionSyntax inv, SemanticModel model)
    {
        if (inv.Expression is not MemberAccessExpressionSyntax { Name.Identifier.ValueText: "GetSection" }) return null;
        if (model.GetSymbolInfo(inv).Symbol is IMethodSymbol m && m.ContainingType.Name != "IConfiguration" && !m.ContainingType.AllInterfaces.Any(i => i.Name == "IConfiguration")) return null;
        var arg = inv.ArgumentList.Arguments.FirstOrDefault();
        return arg is null ? null : model.GetConstantValue(arg.Expression).Value as string;
    }

    private static bool IsConfigure(InvocationExpressionSyntax inv, SemanticModel model, out ITypeSymbol? options)
    {
        options = null;
        var info = model.GetSymbolInfo(inv);
        if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is not IMethodSymbol m || m.Name != "Configure" || m.TypeArguments.Length != 1) return false;
        options = m.TypeArguments[0];
        return true;
    }
}
