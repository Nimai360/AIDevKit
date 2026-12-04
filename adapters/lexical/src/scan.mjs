// Scanner léxico: remove comentários preservando offsets/linhas e mascara o conteúdo de literais de string.
// Heurístico: não é parser. Devolve `clean` (sem comentários, strings intactas) e `masked` (sem comentários,
// conteúdo de string trocado por \u0001) com o MESMO comprimento do fonte, para regex estrutural em `masked`
// e leitura de argumentos em `clean`.
//   [abre, fecha, escape, multilinha]
const SPECS = {
  python: { line: ['#'], block: [], strs: [['"""', '"""', true, true], ["'''", "'''", true, true], ['"', '"', true, false], ["'", "'", true, false]] },
  go: { line: ['//'], block: [['/*', '*/']], strs: [['"', '"', true, false], ['`', '`', false, true], ["'", "'", true, false]] },
  rust: { line: ['//'], block: [['/*', '*/', true]], strs: [['"', '"', true, true]], rust: true },
  java: { line: ['//'], block: [['/*', '*/']], strs: [['"""', '"""', true, true], ['"', '"', true, false], ["'", "'", true, false]] },
  php: { line: ['//', '#'], block: [['/*', '*/']], strs: [['"', '"', true, true], ["'", "'", true, true]], phpHash: true },
  ruby: { line: ['#'], block: [], strs: [['"', '"', true, true], ["'", "'", true, true]], rubyBegin: true },
};
const RUST_RAW = /b?r(#*)"/y;
const RUST_CHAR = /'(?:\\(?:u\{[0-9a-fA-F_]+\}|x[0-9a-fA-F]{2}|[^\n])|[^\\'\n])'/y;
const isWord = (c) => c !== undefined && /\w/.test(c);

export function scan(src, lang) {
  const spec = SPECS[lang];
  if (!spec) throw new Error(`scanner sem suporte para ${lang}`);
  const n = src.length;
  const clean = src.split('');
  const masked = src.split('');
  const strNl = new Set(); // offsets de \n dentro de string (python usa p/ ignorar indentação de continuação)
  const blank = (a, b) => { for (let k = a; k < b; k++) if (src[k] !== '\n' && src[k] !== '\r') { clean[k] = ' '; masked[k] = ' '; } };
  const maskStr = (a, b) => {
    for (let k = a; k < b; k++) {
      if (src[k] === '\n') strNl.add(k);
      else if (src[k] !== '\r') masked[k] = '\u0001';
    }
  };
  let i = 0;
  outer: while (i < n) {
    const ch = src[i];
    if (spec.rubyBegin && ch === '=' && (i === 0 || src[i - 1] === '\n') && src.startsWith('=begin', i)) {
      let j = src.indexOf('\n=end', i);
      if (j < 0) j = n; else { j = src.indexOf('\n', j + 1); if (j < 0) j = n; }
      blank(i, j); i = j; continue;
    }
    if (spec.rust) {
      if ((ch === 'r' || ch === 'b') && !isWord(src[i - 1])) {
        RUST_RAW.lastIndex = i;
        const m = RUST_RAW.exec(src);
        if (m) {
          const start = i + m[0].length;
          const close = `"${m[1]}`;
          let j = src.indexOf(close, start);
          if (j < 0) j = n;
          maskStr(start, j); i = Math.min(n, j + close.length); continue;
        }
      }
      if (ch === "'") {
        RUST_CHAR.lastIndex = i;
        const m = RUST_CHAR.exec(src);
        if (m) { maskStr(i + 1, i + m[0].length - 1); i += m[0].length; } else i++; // lifetime
        continue;
      }
    }
    for (const lc of spec.line) {
      if (src.startsWith(lc, i) && !(spec.phpHash && lc === '#' && src[i + 1] === '[')) {
        let j = src.indexOf('\n', i);
        if (j < 0) j = n;
        blank(i, j); i = j; continue outer;
      }
    }
    for (const [o, c, nested] of spec.block) {
      if (src.startsWith(o, i)) {
        let d = 1; let j = i + o.length;
        while (j < n && d > 0) {
          if (nested && src.startsWith(o, j)) { d++; j += o.length; } else if (src.startsWith(c, j)) { d--; j += c.length; } else j++;
        }
        blank(i, j); i = j; continue outer;
      }
    }
    for (const [o, c, esc, multi] of spec.strs) {
      if (src.startsWith(o, i)) {
        let j = i + o.length;
        while (j < n && !src.startsWith(c, j)) {
          if (esc && src[j] === '\\') { j += 2; continue; }
          if (!multi && src[j] === '\n') break;
          j++;
        }
        const end = Math.min(j, n);
        maskStr(i + o.length, end);
        i = end < n && src.startsWith(c, end) ? end + c.length : end;
        continue outer;
      }
    }
    i++;
  }
  const lineStarts = [0];
  for (let k = 0; k < n; k++) if (src[k] === '\n') lineStarts.push(k + 1);
  return { clean: clean.join(''), masked: masked.join(''), lineStarts, strNl };
}

export function lineIndex(lineStarts, off) {
  let lo = 0; let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1;
  }
  return lo + 1; // 1-based
}
