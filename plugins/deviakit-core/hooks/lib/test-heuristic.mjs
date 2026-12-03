// Heurístico por referência de símbolo (research.md D4): sem toolchain, sem Roslyn/ts-morph.
// Sobre-seleção é aceita; sub-seleção não. Na dúvida o símbolo conta como citado.
const MIN_SYMBOL = 3;

// Remove comentários `//` e `/* */`, respeitando literais ("…", '…', `…`, @"…" do C#):
// um `//` dentro de string (ex.: "http://x") não é comentário e não pode apagar código depois dele.
export function stripComments(text) {
  const src = String(text ?? '');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      out += ' ';
    } else if (c === '"' || c === "'" || c === '`') {
      const verbatim = c === '"' && src[i - 1] === '@';
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === c) {
          if (verbatim && src[j + 1] === c) { j += 2; continue; }
          break;
        }
        if (c !== '`' && !verbatim && src[j] === '\n') break;
        j += src[j] === '\\' && !verbatim ? 2 : 1;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const CS_DECL = /\b(?:class|struct|interface|enum|record(?:\s+(?:class|struct))?)\s+([A-Za-z_]\w*)/g;
const TS_DECL = new RegExp(
  '\\bexport\\s+(?:declare\\s+)?(?:default\\s+)?(?:abstract\\s+)?(?:async\\s+)?'
  + '(?:class|function\\s*\\*?|const\\s+enum|const|let|var|interface|type|enum)\\s+([A-Za-z_$][\\w$]*)',
  'g',
);
const TS_NAMES = /\bexport\s*(?:type\s*)?\{([^}]*)\}/g;

function unique(list) {
  return [...new Set(list)];
}

// Nomes exportados por `export { a, b as c }` (o nome visível por fora é o último).
function exportListNames(text) {
  const out = [];
  for (const m of text.matchAll(TS_NAMES)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, '');
      if (name && /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'default') out.push(name);
    }
  }
  return out;
}

export function declaredSymbols(filePath, text) {
  const clean = stripComments(text);
  if (/\.cs$/i.test(filePath)) return unique([...clean.matchAll(CS_DECL)].map((m) => m[1]));
  const names = [...clean.matchAll(TS_DECL)].map((m) => m[1]);
  return unique([...names, ...exportListNames(clean)]);
}

// `namespace Acme.Calc.Tests;` e `using Acme.Calc;` citam segmentos de namespace, não tipos:
// sem isto todo teste do namespace "citaria" a classe `Calc`. `using static X.Y;` cita tipo e fica.
const CS_NAMESPACE = /^[ \t]*namespace\s+[\w.]+/gm;
const CS_USING = /^[ \t]*(?:global\s+)?using\s+(?!static\b)(?:\w+\s*=\s*)?[\w.]+\s*;/gm;

const prepare = (file, text) => {
  const body = stripComments(text);
  return /\.cs$/i.test(file) ? body.replace(CS_NAMESPACE, '').replace(CS_USING, '') : body;
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Palavra inteira; `\b` não cobre `$` (válido em identificadores TS), então usa lookaround.
const wordRe = (symbol) => new RegExp(`(?<![\\w$])${escapeRegExp(symbol)}(?![\\w$])`);

export function referencingTests({ symbols = [], testFiles = [] } = {}) {
  const usable = unique(symbols).filter((s) => typeof s === 'string' && s.length >= MIN_SYMBOL);
  const matchers = usable.map((s) => [s, wordRe(s)]);
  const result = new Map();
  for (const { file, text } of testFiles) {
    // Atalho barato: só limpa e testa o arquivo que contém o texto de algum símbolo.
    if (!usable.some((s) => String(text ?? '').includes(s))) continue;
    const body = prepare(file, text);
    const cited = matchers.filter(([, re]) => re.test(body)).map(([s]) => s);
    if (cited.length > 0) result.set(file, cited);
  }
  return result;
}
