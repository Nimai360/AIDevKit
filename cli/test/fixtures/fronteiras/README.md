# Fixtures do núcleo (Fase 5)
`graph.json`: copie `adapters/dotnet/test/fixtures/Acme.Receive/` e `adapters/ts/test/fixtures/acme-web/` para um dir temporário `T/`, rode `graphify update T` (graphify 0.9.65) e copie `T/graphify-out/graph.json` para cá.
`boundaries.*.json`: escritos à mão (data-model §1), conferidos pelos snapshots dos adapters (T017/T019); `graphify/*.txt` são saídas reais gravadas por `graphify-contract.test.mjs` (T011).
