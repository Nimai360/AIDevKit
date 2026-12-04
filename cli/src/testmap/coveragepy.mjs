// Parser do `coverage json` (coverage.py). Retorno no formato de parseIstanbul: [{file, methods}] só de
// arquivos com ao menos uma linha executada. Caminhos relativos vêm relativos ao diretório onde o
// coverage rodou (`projectDir`); absolutos fora da raiz (site-packages) são descartados.
import path from 'node:path';
import { relativeTo } from './cobertura.mjs';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ran = (entry) => Array.isArray(entry?.executed_lines) && entry.executed_lines.length > 0;
const THIRD_PARTY = /(^|\/)(site-packages|dist-packages|\.venv|venv)\//;

export function parseCoveragePy(jsonText, { root, projectDir }) {
  let doc;
  try {
    doc = JSON.parse(String(jsonText).replace(/^﻿/, ''));
  } catch {
    throw new Error('Relatório coverage.py inválido: JSON ilegível.');
  }
  if (!isObject(doc) || !isObject(doc.files)) throw new Error('Relatório coverage.py inválido: sem "files".');
  const out = [];
  for (const [key, entry] of Object.entries(doc.files)) {
    if (!ran(entry)) continue;
    const abs = path.isAbsolute(key) ? key : path.join(projectDir, key);
    const file = relativeTo(abs, root);
    if (file === null || file.startsWith('../') || THIRD_PARTY.test(file)) continue;
    // `functions` (coverage ≥ 7.5): nome qualificado ("Classe.metodo"); "" é o corpo do módulo.
    const methods = Object.entries(isObject(entry.functions) ? entry.functions : {})
      .filter(([name, fn]) => name !== '' && ran(fn))
      .map(([name]) => name);
    out.push({ file, methods: [...new Set(methods)].sort() });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}
