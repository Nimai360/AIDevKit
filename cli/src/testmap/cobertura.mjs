// Parser de cobertura Cobertura XML (dotnet-coverage / coverlet), sem biblioteca XML.
// Retorno: [{file, methods}] só de arquivos com ao menos uma linha executada (hits > 0).
import { normPath } from '../../../plugins/aidevkit-core/hooks/lib/paths.mjs';

const ENTITIES = { '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const decode = (s) => s.replace(/&(?:quot|apos|lt|gt|amp);/g, (m) => ENTITIES[m]);
const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(attrs);
  return m ? decode(m[1]) : null;
};

// `<tag attrs/>` ou `<tag attrs>corpo</tag>` (as duas formas aparecem em relatórios reais).
const element = (tag) => new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
const HIT_LINE = /<line\b[^>]*\shits\s*=\s*"(?!0*")(\d+)"/;

// Caminho relativo à raiz com "/"; null se o arquivo está fora da raiz (ex.: pacote NuGet).
export function relativeTo(filename, root) {
  const file = normPath(filename);
  const base = normPath(root);
  const absolute = file.startsWith('/') || /^[a-z]:\//.test(file);
  if (!absolute) return file.replace(/^\.\//, '');
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return file.toLowerCase().startsWith(prefix.toLowerCase()) ? file.slice(prefix.length) : null;
}

export function parseCobertura(xmlText, { root }) {
  if (typeof xmlText !== 'string' || !/<coverage\b/.test(xmlText) || !/<\/coverage>/.test(xmlText)) {
    throw new Error('Relatório Cobertura inválido: elemento <coverage> ausente ou truncado.');
  }
  const byFile = new Map();
  for (const cls of xmlText.matchAll(element('class'))) {
    const filename = attr(cls[1], 'filename');
    const body = cls[2] ?? '';
    if (!filename || !HIT_LINE.test(body)) continue;
    const file = relativeTo(filename, root);
    if (file === null) continue;
    const methods = byFile.get(file) ?? new Set();
    for (const m of body.matchAll(element('method'))) {
      const name = attr(m[1], 'name');
      if (name && HIT_LINE.test(m[2] ?? '')) methods.add(name);
    }
    byFile.set(file, methods);
  }
  return [...byFile].map(([file, methods]) => ({ file, methods: [...methods].sort() }));
}
