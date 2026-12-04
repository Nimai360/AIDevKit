// Argumentos de chamada e expressão de URL (literal, interpolação, concatenação) → { raw, hint } p/ normalizeRoute.
const OPEN = '([{';
const CLOSE = ')]}';

// Índice do fechamento que casa com o abre em `open` (usa `masked`: strings já neutralizadas).
export function matchClose(masked, open) {
  let d = 0;
  for (let i = open; i < masked.length; i++) {
    const c = masked[i];
    if (OPEN.includes(c)) d++;
    else if (CLOSE.includes(c)) { d--; if (d === 0) return i; }
  }
  return -1;
}

// Quebra [s,e) em argumentos por vírgula de nível 0. Texto vem de `clean`.
export function splitRange(clean, masked, s, e) {
  const out = [];
  let d = 0; let st = s;
  const push = (a, b) => {
    const text = clean.slice(a, b).trim();
    if (text) out.push({ text, start: a, end: b });
  };
  for (let i = s; i < e; i++) {
    const c = masked[i];
    if (OPEN.includes(c)) d++;
    else if (CLOSE.includes(c)) d--;
    else if (c === ',' && d === 0) { push(st, i); st = i + 1; }
  }
  push(st, e);
  return out;
}

export function splitArgs(clean, masked, open) {
  const close = matchClose(masked, open);
  return close < 0 ? [] : splitRange(clean, masked, open + 1, close);
}

// Divide texto de expressão (com strings reais) em `sep` de nível 0, fora de aspas.
export function splitTop(t, sep) {
  const parts = [];
  let d = 0; let q = null; let st = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (OPEN.includes(c)) d++;
    else if (CLOSE.includes(c)) d--;
    else if (d === 0 && c === sep) {
      if (sep === '.' && /\d/.test(t[i - 1] ?? '') && /\d/.test(t[i + 1] ?? '')) continue;
      parts.push(t.slice(st, i)); st = i + 1;
    }
  }
  parts.push(t.slice(st));
  return parts;
}

const san = (x) => x.trim().replace(/\s+/g, ' ').replace(/[{}]/g, '');

function interpolate(content, lang, quote, prefix) {
  if (lang === 'python' && /f/i.test(prefix)) {
    return content.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (m, x) => (x === undefined ? m[0] : '${' + san(x) + '}'));
  }
  if (lang === 'ruby' && quote === '"') return content.replace(/#\{([^}]*)\}/g, (_, x) => '${' + san(x) + '}');
  if (lang === 'php' && quote === '"') {
    return content.replace(/\{\$([^}]*)\}|\$([A-Za-z_]\w*)/g, (_, a, b) => '${' + san(a ?? b) + '}');
  }
  return content;
}

// Literal de string puro → conteúdo (com interpolação convertida p/ ${...}); null se não for literal.
function literalOf(part, lang) {
  const m = /^([a-zA-Z]{0,2})("""|'''|"|'|`)([\s\S]*)\2$/.exec(part.trim());
  if (!m) return null;
  const [, prefix, quote, content] = m;
  if (prefix && !(lang === 'python' && /^[rbuf]{1,2}$/i.test(prefix))) return null;
  if (content.includes(quote) && !content.includes('\\')) return null; // "a" + "b" não é um literal só
  return interpolate(content, lang, quote, prefix);
}

const WRAP = /^(?:URI(?:\.parse|\.create)?|String::from|new\s+URI|Uri::new)\s*\(([\s\S]*)\)$/;

// Expressão do argumento de URL → { raw, hint } | null (não resolvido).
export function urlOf(text, lang, depth = 0) {
  if (depth > 3) return null;
  let t = String(text ?? '').trim();
  if (!t) return null;
  for (;;) { // desembrulha ( ... )
    if (t.startsWith('(') && t.endsWith(')') && matchClose(t, 0) === t.length - 1) t = t.slice(1, -1).trim(); else break;
  }
  if (lang === 'rust') {
    t = t.replace(/^&+/, '').replace(/\.(?:to_string|to_owned|into)\(\)$/, '');
    const f = /^format!\s*\(([\s\S]*)\)$/.exec(t);
    if (f) {
      const lit = literalOf(splitTop(f[1], ',')[0], lang);
      return lit === null ? null : { raw: lit.replace(/\{\{|\}\}|\{[^{}]*\}/g, (m) => (m.length === 2 && m[0] === m[1] ? m[0] : '${}')), hint: 'exact' };
    }
  }
  const w = WRAP.exec(t);
  if (w) return urlOf(w[1], lang, depth + 1);
  const parts = splitTop(t, lang === 'php' ? '.' : '+');
  if (parts.length === 1) {
    const lit = literalOf(t, lang);
    return lit === null ? null : { raw: lit, hint: 'exact' };
  }
  const lits = parts.map((p) => literalOf(p, lang));
  if (!lits.some((l) => l !== null)) return null;
  return { raw: parts.map((p, i) => lits[i] ?? '${' + san(p) + '}').join(''), hint: 'guess' };
}

// Texto de literal simples, sem interpolação (nomes de env, verbos).
export function plainLiteral(text, lang) {
  const u = urlOf(text, lang);
  return u && u.hint === 'exact' && !u.raw.includes('${') ? u.raw : null;
}

// Junta segmentos de caminho (prefixo de grupo + rota) com uma única barra entre eles.
export function joinUrl(...parts) {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    out = out ? out.replace(/\/+$/, '') + '/' + String(p).replace(/^\/+/, '') : String(p);
  }
  return out || '/';
}
