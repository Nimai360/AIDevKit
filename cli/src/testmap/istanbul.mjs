// Parser de cobertura Istanbul (`coverage-final.json` do vitest/jest).
// Retorno: [{file, methods}] só de arquivos com ao menos uma instrução executada (`s` > 0).
import { relativeTo } from './cobertura.mjs';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const executed = (counts) => isObject(counts) && Object.values(counts).some((n) => Number(n) > 0);

export function parseIstanbul(jsonText, { root }) {
  let doc;
  try {
    doc = JSON.parse(String(jsonText).replace(/^﻿/, ''));
  } catch {
    throw new Error('Relatório Istanbul inválido: JSON ilegível.');
  }
  if (!isObject(doc)) throw new Error('Relatório Istanbul inválido: esperado objeto por arquivo.');
  const out = [];
  for (const [key, entry] of Object.entries(doc)) {
    if (!isObject(entry) || !executed(entry.s)) continue;
    const file = relativeTo(entry.path ?? key, root);
    if (file === null || file.split('/').includes('node_modules')) continue;
    const methods = new Set();
    for (const [id, fn] of Object.entries(entry.fnMap ?? {})) {
      const name = fn?.name;
      if (Number(entry.f?.[id]) > 0 && typeof name === 'string' && !name.startsWith('(')) methods.add(name);
    }
    out.push({ file, methods: [...methods].sort() });
  }
  return out;
}
