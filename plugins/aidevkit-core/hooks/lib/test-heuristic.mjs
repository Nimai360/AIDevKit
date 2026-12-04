// Heurístico por referência de símbolo (research.md D4): sem toolchain, sem Roslyn/ts-morph.
// Sobre-seleção é aceita; sub-seleção não. Na dúvida o símbolo conta como citado.
const MIN_SYMBOL = 3;

// Sintaxe de comentário/literal por linguagem. `slash`: // e /* */; `hash`: #; `triple`: """…""" e '''…'''
// multilinha (Python); `verbatim`: @"…" (C#); `rubyBlock`: =begin … =end.
const C_SYNTAX = { slash: true, hash: false, triple: false, verbatim: true };
const SYNTAX = {
  py: { slash: false, hash: true, triple: true, verbatim: false },
  rb: { slash: false, hash: true, triple: false, verbatim: false, rubyBlock: true },
  php: { slash: true, hash: true, triple: false, verbatim: false },
  c: { slash: true, hash: false, triple: false, verbatim: false },
};
const SYNTAX_BY_EXT = {
  '.py': 'py', '.rb': 'rb', '.php': 'php', '.go': 'c', '.rs': 'c', '.java': 'c', '.kt': 'c',
};
const RUBY_BLOCK_COMMENT = /^=begin\b[\s\S]*?^=end\b.*$/gm;

const extOf = (file) => (/\.[^./\\]+$/.exec(String(file ?? ''))?.[0] ?? '').toLowerCase();

// Remove comentários respeitando literais: um `//` ou `#` dentro de string (ex.: "http://x") não é
// comentário e não pode apagar código depois dele.
function strip(text, syntax) {
  let src = String(text ?? '');
  if (syntax.rubyBlock) src = src.replace(RUBY_BLOCK_COMMENT, ' ');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if ((syntax.slash && c === '/' && next === '/') || (syntax.hash && c === '#')) {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (syntax.slash && c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      out += ' ';
    } else if (syntax.triple && (c === '"' || c === "'") && next === c && src[i + 2] === c) {
      const end = src.indexOf(c.repeat(3), i + 3);
      const stop = end === -1 ? src.length : end + 3;
      out += src.slice(i, stop);
      i = stop;
    } else if (c === '"' || c === "'" || c === '`') {
      const verbatim = syntax.verbatim && c === '"' && src[i - 1] === '@';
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

// C#/TS/JS: `//`, `/* */`, literais "…", '…', `…` e @"…".
export function stripComments(text) {
  return strip(text, C_SYNTAX);
}

// Pela extensão do arquivo: `#` em .py/.rb (e =begin/=end), `//` `#` `/* */` em .php, `//` `/* */` em
// .go/.rs/.java/.kt. Extensão desconhecida → regra de C#/TS.
export function stripCommentsFor(file, text) {
  const lang = SYNTAX_BY_EXT[extOf(file)];
  return strip(text, lang ? SYNTAX[lang] : C_SYNTAX);
}

const CS_DECL = /\b(?:class|struct|interface|enum|record(?:\s+(?:class|struct))?)\s+([A-Za-z_]\w*)/g;
const TS_DECL = new RegExp(
  '\\bexport\\s+(?:declare\\s+)?(?:default\\s+)?(?:abstract\\s+)?(?:async\\s+)?'
  + '(?:class|function\\s*\\*?|const\\s+enum|const|let|var|interface|type|enum)\\s+([A-Za-z_$][\\w$]*)',
  'g',
);
const TS_NAMES = /\bexport\s*(?:type\s*)?\{([^}]*)\}/g;

// Declarações de python, go, rust, java/kotlin, php e ruby. Grupo 1 = nome.
const LANG_DECL = {
  py: [/^[ \t]*(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)/gm, /^[ \t]*class[ \t]+([A-Za-z_]\w*)/gm],
  go: [/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/g, /\btype\s+([A-Za-z_]\w*)/g],
  rs: [/\b(?:fn|struct|enum|trait|union|type)\s+([A-Za-z_]\w*)/g, /\bmacro_rules!\s*([A-Za-z_]\w*)/g],
  java: [
    /\b(?:class|interface|enum|record|object)\s+([A-Za-z_]\w*)/g,
    /\bfun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*\(/g,
    // Método Java: [modificadores] [<T>] Tipo nome(…) [throws …] { — exigir o `{` na linha descarta chamadas.
    /^[ \t]*(?:(?:public|protected|private|static|final|abstract|synchronized|native|default)\s+)*(?:<[^>]+>\s+)?[\w.$<>[\],? ]+?\s+([A-Za-z_]\w*)\s*\([^;{]*\)\s*(?:throws\s+[\w.,\s]+)?\{/gm,
  ],
  php: [/\bfunction\s+&?\s*([A-Za-z_]\w*)/g, /(?<!::)\b(?:class|interface|trait|enum)\s+([A-Za-z_]\w*)/g],
  rb: [/\bdef\s+(?:self\.)?([A-Za-z_]\w*[?!]?)/g, /\b(?:class|module)\s+(?:[A-Z]\w*::)*([A-Z]\w*)/g],
};
const DECL_BY_EXT = { '.py': 'py', '.go': 'go', '.rs': 'rs', '.java': 'java', '.kt': 'java', '.php': 'php', '.rb': 'rb' };
const JAVA_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'return', 'new', 'else', 'try']);
// Nomes que quase todo arquivo da linguagem declara: não discriminam teste nenhum.
const NOISE = /^(__\w+__|init|main|initialize|setUp|tearDown|setup|teardown)$/;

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
  const lang = DECL_BY_EXT[extOf(filePath)];
  if (lang) {
    const clean = stripCommentsFor(filePath, text);
    const names = LANG_DECL[lang].flatMap((re) => [...clean.matchAll(re)].map((m) => m[1]));
    return unique(names.filter((n) => !NOISE.test(n) && !(lang === 'java' && JAVA_KEYWORDS.has(n))));
  }
  const clean = stripComments(text);
  if (/\.cs$/i.test(filePath)) return unique([...clean.matchAll(CS_DECL)].map((m) => m[1]));
  const names = [...clean.matchAll(TS_DECL)].map((m) => m[1]);
  return unique([...names, ...exportListNames(clean)]);
}

// `namespace Acme.Calc.Tests;` e `using Acme.Calc;` citam segmentos de namespace, não tipos:
// sem isto todo teste do namespace "citaria" a classe `Calc`. `using static X.Y;` cita tipo e fica.
const CS_NAMESPACE = /^[ \t]*namespace\s+[\w.]+/gm;
const CS_USING = /^[ \t]*(?:global\s+)?using\s+(?!static\b)(?:\w+\s*=\s*)?[\w.]+\s*;/gm;
// `package x.y` (Go/Java/Kotlin) cita segmentos de pacote pelo mesmo motivo.
const PACKAGE_DECL = /^[ \t]*package\s+[\w.]+;?/gm;

const prepare = (file, text) => {
  if (/\.cs$/i.test(file)) return stripComments(text).replace(CS_NAMESPACE, '').replace(CS_USING, '');
  const body = stripCommentsFor(file, text);
  return /\.(go|java|kt)$/i.test(file) ? body.replace(PACKAGE_DECL, '') : body;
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
