#!/usr/bin/env node
// Entrada dos adapters léxicos: --lang <x> --root <dir> --config <json> --out <arquivo> (pares, ordem livre). Escrita atômica.
import fs from 'node:fs';
import path from 'node:path';
import { extractBoundaries } from '../src/extract.mjs';

function parseArgs(argv) {
  const r = {};
  for (let i = 0; i + 1 < argv.length; i += 2) r[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!r.lang || !r.root || !r.config || !r.out) throw new Error('uso: --lang <python|go|rust|java|php|ruby> --root <dir> --config <json> --out <arquivo>');
  return r;
}

try {
  const a = parseArgs(process.argv.slice(2));
  const doc = extractBoundaries({ root: path.resolve(a.root), config: JSON.parse(fs.readFileSync(a.config, 'utf8')), lang: a.lang });
  const out = path.resolve(a.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(`${out}.tmp`, JSON.stringify(doc, null, 2) + '\n');
  fs.renameSync(`${out}.tmp`, out);
} catch (e) {
  process.stderr.write(`erro: ${e.message}\n`);
  process.exitCode = 1;
}
