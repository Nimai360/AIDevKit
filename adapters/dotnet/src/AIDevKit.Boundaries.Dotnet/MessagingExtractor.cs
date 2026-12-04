using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AIDevKit.Boundaries.Dotnet;

// messagePatterns (research D11) + padrões embutidos de MassTransit e Channel<T>.
// publish "<Tipo>.<glob>" casa invocações; consume "<Tipo>.<Método>" casa implementações.
public static class MessagingExtractor
{
    private static readonly MessagePattern[] BuiltIn =
    [
        new("IPublishEndpoint.Publish*", null, "typeArg", "MassTransit"),
        new(null, "IConsumer<*>.Consume", "typeArg", "MassTransit"),
        new("ChannelWriter.Write*", null, "typeArg", "System.Threading.Channels"),
        new(null, "ChannelReader.Read*", "typeArg", "System.Threading.Channels", ConsumeByCall: true),
    ];

    public static void Extract(Compilation compilation, string root, Boundaries b, Program.Settings settings)
    {
        var patterns = settings.Patterns.Concat(BuiltIn).ToList();
        foreach (var tree in compilation.SyntaxTrees.Where(t => Program.IsSource(root, t.FilePath)))
        {
            var model = compilation.GetSemanticModel(tree);
            var nodes = tree.GetRoot().DescendantNodes().ToList();
            foreach (var inv in nodes.OfType<InvocationExpressionSyntax>())
            {
                var info = model.GetSymbolInfo(inv);
                if ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is not IMethodSymbol m) continue;
                foreach (var p in patterns)
                {
                    var spec = p.ConsumeByCall ? p.Consume : p.Publish;
                    if (spec is null || !Parse(spec, out var typeName, out var glob)) continue;
                    if (!CallMatches(m, typeName, glob, p.Namespace)) continue;
                    if (model.GetEnclosingSymbol(inv.SpanStart) is not IMethodSymbol owner || owner.IsImplicitlyDeclared || owner.Name == "<Main>$") continue;
                    var topic = Topic(p.TopicFrom, typeName, m, inv, model);
                    if (topic is null) continue;
                    var ownerId = Symbols.AddMethod(b, owner, root);
                    var topicId = AddTopic(b, topic);
                    var meta = new SortedDictionary<string, object?> { ["at"] = Symbols.At(root, inv.GetLocation()), ["pattern"] = spec };
                    if (p.ConsumeByCall) b.Edge(new(topicId, ownerId, "consumes", meta));
                    else b.Edge(new(ownerId, topicId, "publishes", meta));
                }
            }
            foreach (var decl in nodes.OfType<TypeDeclarationSyntax>())
            {
                if (model.GetDeclaredSymbol(decl) is not INamedTypeSymbol type || type.TypeKind == TypeKind.Interface) continue;
                foreach (var p in patterns.Where(x => x.Consume is not null && !x.ConsumeByCall))
                {
                    if (!Parse(p.Consume!, out var typeName, out var glob)) continue;
                    foreach (var iface in type.AllInterfaces.Where(i => i.Name == typeName && NamespaceOk(i, p.Namespace)))
                    foreach (var member in iface.GetMembers().OfType<IMethodSymbol>().Where(x => Glob(glob).IsMatch(x.Name)))
                    {
                        if (type.FindImplementationForInterfaceMember(member) is not IMethodSymbol impl) continue;
                        var loc = Symbols.SourceLocation(impl);
                        if (loc is null) continue;
                        var topic = p.TopicFrom switch
                        {
                            "typeArg" => iface.TypeArguments.FirstOrDefault()?.Name ?? impl.Parameters.FirstOrDefault()?.Type.Name,
                            "typeName" => typeName,
                            _ => null,
                        };
                        if (topic is null) continue;
                        b.Edge(new(AddTopic(b, topic), Symbols.AddMethod(b, impl, root), "consumes", new()
                        {
                            ["at"] = Symbols.At(root, loc), ["pattern"] = p.Consume,
                        }));
                    }
                }
            }
        }
    }

    private static string AddTopic(Boundaries b, string topic)
    {
        b.Node(new("msg:" + topic, "topic", topic));
        return "msg:" + topic;
    }

    // "IAcmeHandler<*>.Handle" → ("IAcmeHandler", "Handle"); "Ns.IBus.Publish*" → ("IBus", "Publish*").
    private static bool Parse(string spec, out string typeName, out string glob)
    {
        typeName = glob = "";
        var depth = 0;
        var cut = -1;
        for (var i = 0; i < spec.Length; i++)
        {
            if (spec[i] == '<') depth++;
            else if (spec[i] == '>') depth--;
            else if (spec[i] == '.' && depth == 0) cut = i;
        }
        if (cut <= 0 || cut == spec.Length - 1) return false;
        var type = spec[..cut];
        type = type.Split('<')[0];
        typeName = type[(type.LastIndexOf('.') + 1)..];
        glob = spec[(cut + 1)..];
        return true;
    }

    private static Regex Glob(string glob) => new("^" + Regex.Escape(glob).Replace("\\*", ".*").Replace("\\?", ".") + "$");

    private static bool NamespaceOk(INamedTypeSymbol t, string? ns) =>
        ns is null || (t.ContainingNamespace?.ToDisplayString() ?? "").StartsWith(ns, StringComparison.Ordinal);

    private static bool CallMatches(IMethodSymbol m, string typeName, string glob, string? ns)
    {
        if (!Glob(glob).IsMatch(m.Name)) return false;
        var owner = m.ContainingType;
        if (owner.Name == typeName && NamespaceOk(owner, ns)) return true;
        return owner.AllInterfaces.Any(i => i.Name == typeName && NamespaceOk(i, ns));
    }

    private static string? Topic(string from, string typeName, IMethodSymbol m, InvocationExpressionSyntax inv, SemanticModel model) => from switch
    {
        "typeName" => typeName,
        "typeArg" => m.TypeArguments.FirstOrDefault()?.Name
            ?? m.ContainingType.TypeArguments.FirstOrDefault()?.Name
            ?? m.Parameters.FirstOrDefault()?.Type.Name,
        "firstArgLiteral" => inv.ArgumentList.Arguments.FirstOrDefault() is { } a ? model.GetConstantValue(a.Expression).Value as string : null,
        _ => null,
    };
}
