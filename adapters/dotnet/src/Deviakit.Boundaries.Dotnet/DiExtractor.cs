using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Deviakit.Boundaries.Dotnet;

// services.Add{Singleton,Scoped,Transient}<I,T>(), formas (typeof(I), typeof(T)), TryAdd*, AddHostedService<T>().
// Emite di_binds no tipo e em cada membro da interface implementado no código (research D5).
public static class DiExtractor
{
    private const string HostedService = "Microsoft.Extensions.Hosting.IHostedService";

    public static void Extract(Compilation compilation, string root, Boundaries b, Program.Settings _)
    {
        foreach (var tree in compilation.SyntaxTrees.Where(t => Program.IsSource(root, t.FilePath)))
        {
            var model = compilation.GetSemanticModel(tree);
            foreach (var inv in tree.GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                if (Resolve(model, inv) is not IMethodSymbol m || !IsServiceCollection(m)) continue;
                if (m.Name == "AddHostedService" && m.TypeArguments.Length == 1)
                {
                    var impl = m.TypeArguments[0];
                    var iface = compilation.GetTypeByMetadataName(HostedService);
                    var from = iface is not null ? Symbols.AddType(b, iface, root) : AddExternal(b);
                    var to = Symbols.AddType(b, impl, root);
                    b.Edge(new(from, to, "di_binds", new()
                    {
                        ["at"] = Symbols.At(root, inv.GetLocation()), ["hosted"] = true,
                        ["lifetime"] = "Singleton", ["registration"] = "AddHostedService",
                    }));
                    continue;
                }
                var lifetime = Lifetime(m.Name);
                if (lifetime is null) continue;
                var pair = Types(model, inv, m);
                if (pair is null) continue;
                Bind(b, root, pair.Value.Service, pair.Value.Impl, lifetime, m.Name, inv);
            }
        }
    }

    private static string AddExternal(Boundaries b)
    {
        const string id = "cs:" + HostedService;
        b.Node(new(id, "type", "IHostedService", Lang: "cs"));
        return id;
    }

    private static ISymbol? Resolve(SemanticModel model, InvocationExpressionSyntax inv)
    {
        var info = model.GetSymbolInfo(inv);
        return info.Symbol ?? (info.CandidateSymbols.Length == 1 ? info.CandidateSymbols[0] : null);
    }

    private static bool IsServiceCollection(IMethodSymbol m)
    {
        var target = m.ReducedFrom?.Parameters.FirstOrDefault()?.Type ?? m.ReceiverType;
        return target?.Name == "IServiceCollection" || target?.AllInterfaces.Any(i => i.Name == "IServiceCollection") == true;
    }

    private static string? Lifetime(string name)
    {
        var n = name.StartsWith("TryAdd", StringComparison.Ordinal) ? name[3..] : name;
        return n switch { "AddSingleton" => "Singleton", "AddScoped" => "Scoped", "AddTransient" => "Transient", _ => null };
    }

    private static (ITypeSymbol Service, ITypeSymbol Impl)? Types(SemanticModel model, InvocationExpressionSyntax inv, IMethodSymbol m)
    {
        if (m.TypeArguments.Length >= 2) return (m.TypeArguments[0], m.TypeArguments[1]);
        var args = inv.ArgumentList.Arguments;
        if (args.Count >= 2 && args[0].Expression is TypeOfExpressionSyntax t1 && args[1].Expression is TypeOfExpressionSyntax t2)
        {
            var s = model.GetTypeInfo(t1.Type).Type;
            var i = model.GetTypeInfo(t2.Type).Type;
            if (s is not null && i is not null) return (s, i);
        }
        return null;
    }

    private static void Bind(Boundaries b, string root, ITypeSymbol service, ITypeSymbol impl, string lifetime, string registration, InvocationExpressionSyntax inv)
    {
        var at = Symbols.At(root, inv.GetLocation());
        var from = Symbols.AddType(b, service, root);
        var to = Symbols.AddType(b, impl, root);
        b.Edge(new(from, to, "di_binds", new() { ["at"] = at, ["lifetime"] = lifetime, ["registration"] = registration }));
        if (service is not INamedTypeSymbol { TypeKind: TypeKind.Interface } contract) return;
        foreach (var member in contract.GetMembers().OfType<IMethodSymbol>().Where(x => x.MethodKind == MethodKind.Ordinary).OrderBy(x => x.Name, StringComparer.Ordinal))
        {
            if (impl.FindImplementationForInterfaceMember(member) is not IMethodSymbol target) continue;
            if (Symbols.SourceLocation(target.OriginalDefinition) is null) continue;
            var mf = Symbols.AddMethod(b, member, root);
            var mt = Symbols.AddMethod(b, target, root);
            b.Edge(new(mf, mt, "di_binds", new() { ["at"] = at, ["lifetime"] = lifetime, ["member"] = true }));
        }
    }
}
