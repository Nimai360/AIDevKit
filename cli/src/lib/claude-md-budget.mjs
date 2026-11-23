import fs from 'node:fs';
import path from 'node:path';

export const MAX_LINES = 120;
export const MAX_BYTES = 6144;

// Linhas = quebras de linha, mais 1 se o texto não termina em \n. Vazio = 0.
export function measureClaudeMd(text) {
  const s = String(text ?? '');
  const bytes = Buffer.byteLength(s, 'utf8');
  if (s === '') return { lines: 0, bytes };
  const lines = s.split(/\r?\n/).length - (/\n$/.test(s) ? 1 : 0);
  return { lines, bytes };
}

export function checkBudget({ lines, bytes }) {
  const over = [];
  if (lines > MAX_LINES) over.push('lines');
  if (bytes > MAX_BYTES) over.push('bytes');
  return { ok: over.length === 0, over };
}

// Linhas "@arquivo" fora de cercas ``` (profundidade 1; import inexistente é ignorado).
function importRefs(text) {
  const refs = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const m = line.match(/^@(\S+)\s*$/);
    if (m) refs.push(m[1]);
  }
  return refs;
}

export function measureWithImports(file) {
  const text = fs.readFileSync(file, 'utf8');
  const own = measureClaudeMd(text);
  const imports = [];
  for (const ref of importRefs(text)) {
    try {
      const buf = fs.readFileSync(path.resolve(path.dirname(file), ref));
      imports.push({ file: ref, bytes: buf.length, lines: measureClaudeMd(buf.toString('utf8')).lines });
    } catch { /* inexistente: ignorado */ }
  }
  const effective = {
    lines: own.lines + imports.reduce((a, i) => a + i.lines, 0),
    bytes: own.bytes + imports.reduce((a, i) => a + i.bytes, 0),
  };
  return { own, imports, effective };
}
