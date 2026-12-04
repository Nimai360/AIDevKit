import { offerDocsIngest } from '../docs-offer.mjs';
import { loadConfig } from '../../../../plugins/aidevkit-core/hooks/lib/config.mjs';

export const id = 'docs-ingest';
export const order = 46;

// Só oferta: nunca converte. Sem documentos pesados não é problema (ok), mesmo com status `skipped` da biblioteca.
export async function run(ctx) {
  const config = ctx.config?.docsIngest ? ctx.config : loadConfig({ cwd: ctx.root, home: ctx.flags.home, configDir: ctx.configDir }).config;
  const r = offerDocsIngest({ root: ctx.root, config });
  if (r.status === 'offer') ctx.suggestions.push(r.message);
  return [{ level: 'ok', action: 'docs-ingest', target: 'documentos', detail: r.status === 'offer' ? `${r.files.length} para ingerir (veja as sugestões)` : r.message }];
}
