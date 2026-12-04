// Escopos (função/método/classe) por heurística: indentação (Python), chaves (Go/Rust/Java/PHP), end (Ruby).
// Bloco: { kind: 'fn'|'class', name, cls?, start (offset do nome), end, hdrStart, parent }.
const byStart = (a, b) => a.start - b.start;

export function pythonBlocks(masked, lineStarts, strNl) {
  const out = [];
  const stack = [];
  let depth = 0;
  for (let li = 0; li < lineStarts.length; li++) {
    const s = lineStarts[li];
    const e = li + 1 < lineStarts.length ? lineStarts[li + 1] - 1 : masked.length;
    if (li > 0 && strNl.has(s - 1)) continue; // continuação de string multilinha
    const text = masked.slice(s, e);
    const startsInBracket = depth > 0;
    for (const c of text) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth = Math.max(0, depth - 1); }
    if (startsInBracket) continue;
    const m = /^([ \t]*)\S/.exec(text);
    if (!m) continue;
    const indent = m[1].replace(/\t/g, '        ').length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop().end = s;
    const d = /^[ \t]*(?:async\s+)?def\s+(\w+)/.exec(text);
    const c = /^[ \t]*class\s+(\w+)/.exec(text);
    const hit = d ?? c;
    if (!hit) continue;
    const parent = stack[stack.length - 1];
    const b = { kind: d ? 'fn' : 'class', name: hit[1], start: s + text.indexOf(hit[1], hit[0].length - hit[1].length), end: masked.length, hdrStart: s, indent, parent };
    if (d && parent?.kind === 'class') b.cls = parent.name;
    out.push(b); stack.push(b);
  }
  return out.sort(byStart);
}

// classify(header, headerOffset, parentBlock) → { kind, name, cls?, start } | null
export function braceBlocks(masked, classify) {
  const out = [];
  const stack = [];
  let hdr = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked.charCodeAt(i);
    if (c === 123) {
      const parent = stack.length ? stack[stack.length - 1] : null;
      let hs = hdr;
      if (i - hs > 3000) hs = i - 3000;
      const r = classify(masked.slice(hs, i), hs, parent);
      const b = r ? { ...r, hdrStart: hdr, end: masked.length, parent } : { kind: 'other', parent };
      stack.push(b);
      if (r) out.push(b);
      hdr = i + 1;
    } else if (c === 125) {
      const b = stack.pop();
      if (b) b.end = i + 1;
      hdr = i + 1;
    } else if (c === 59) hdr = i + 1;
  }
  return out.sort(byStart);
}

const MODIFIER_PREFIX = /[=(,|&?:{]\s*$|\b(?:return|and|or|not|then|puts|p)\s*$/;
export function rubyBlocks(masked, lineStarts) {
  const out = [];
  const stack = [];
  const TOK = /(?<![\w.:@$])(def|class|module|do|if|unless|while|until|case|begin|for|end)(?![\w?!])(?!:(?!:))/g;
  for (let li = 0; li < lineStarts.length; li++) {
    const s = lineStarts[li];
    const e = li + 1 < lineStarts.length ? lineStarts[li + 1] - 1 : masked.length;
    const text = masked.slice(s, e);
    let loop = false;
    for (const m of text.matchAll(TOK)) {
      const w = m[1];
      const abs = s + m.index;
      const rest = text.slice(m.index + w.length);
      if (w === 'end') { const b = stack.pop(); if (b) b.end = abs + 3; continue; }
      if (w === 'do') { if (loop) loop = false; else stack.push({ kind: 'other' }); continue; }
      if (w === 'def') {
        if (/^\s+(?:[A-Za-z_]\w*\s*\.\s*)?[^\s(;=]+(?:\([^)]*\))?\s*=\s/.test(rest)) continue; // def endless
        const nm = /^\s+(?:[A-Za-z_]\w*\s*\.\s*)?([^\s(;]+)/.exec(rest);
        const cls = [...stack].reverse().find((b) => b.kind === 'class');
        const b = nm
          ? { kind: 'fn', name: nm[1], cls: cls?.name, start: abs + w.length + rest.indexOf(nm[1]), end: masked.length, hdrStart: abs }
          : { kind: 'other' };
        stack.push(b); if (nm) out.push(b);
        continue;
      }
      if (w === 'class' || w === 'module') {
        const nm = /^\s+([A-Za-z_][\w:]*)/.exec(rest);
        if (!nm) { stack.push({ kind: 'other' }); continue; } // class << self
        const b = { kind: 'class', name: nm[1].split('::').pop(), start: abs + w.length + rest.indexOf(nm[1]), end: masked.length, hdrStart: abs };
        stack.push(b); out.push(b);
        continue;
      }
      const before = text.slice(0, m.index).trim();
      if (w !== 'begin' && before !== '' && !MODIFIER_PREFIX.test(before)) continue; // forma modificadora (x if y)
      if (w === 'while' || w === 'until' || w === 'for') loop = true;
      stack.push({ kind: 'other' });
    }
  }
  return out.sort(byStart);
}

// Dono de um offset: fn mais externa que o contém; senão (classFallback) a classe; senão <module>.
export function ownerAt(blocks, off, lineOf, classFallback) {
  let fn = null;
  let cls = null;
  for (const b of blocks) {
    if (b.start > off) break;
    if (off >= b.end) continue;
    if (b.kind === 'fn') { if (!fn) fn = b; } else cls = b;
  }
  if (fn) return ownerOfBlock(fn, lineOf);
  if (classFallback && cls) return ownerOfBlock(cls, lineOf);
  return { name: '<module>', line: 1, kind: 'method' };
}

export function ownerOfBlock(b, lineOf) {
  if (b.kind === 'class') return { name: b.name, line: lineOf(b.start), kind: 'type' };
  return { name: b.cls ? `${b.cls}.${b.name}` : b.name, line: lineOf(b.start), kind: 'method' };
}
