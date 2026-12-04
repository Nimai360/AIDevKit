// Parser único de `.aidevkit/lessons.md` (contrato: specs/003-fase-3-feedback-licao/contracts/lessons-format.md).
// Fases 4 (session-brief) e 5 (impact-brief) importam daqui; ninguém reimplementa a regex.

export const LESSON_CLASSES = Object.freeze([
  'falta-de-contexto',
  'contrato-mal-entendido',
  'api-errada',
  'premissa-errada',
  'regra-ignorada',
  'requisito-ambíguo',
]);

export const LESSON_HEADER_RE = /^## (\d{4}-\d{2}-\d{2}) · (falta-de-contexto|contrato-mal-entendido|api-errada|premissa-errada|regra-ignorada|requisito-ambíguo) · (.+)$/;

const BULLETS = [
  ['causa', /^- causa:\s*(.*)$/],
  ['aplicadaEm', /^- aplicada em:\s*(.*)$/],
  ['escopo', /^- escopo:\s*(.*)$/],
];

// Remove comentários HTML (inclusive multilinha); comentário sem fim vai até o fim do arquivo.
function stripComments(text) {
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
}

export function parseLessonEntries(text) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const lines = stripComments(text.replace(/^﻿/, '')).split(/\r?\n/);
  const out = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = LESSON_HEADER_RE.exec(line);
    if (m) {
      cur = { date: m[1], cls: m[2], title: m[3].trim(), causa: null, aplicadaEm: null, escopo: null, text: line };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('#')) { cur = null; continue; }
    for (const [key, re] of BULLETS) {
      const b = re.exec(line);
      if (b && cur[key] === null) {
        cur[key] = b[1].trim();
        cur.text += '\n' + line;
        break;
      }
    }
  }
  return out;
}

export function formatLesson(entry, max = 160) {
  const s = `${entry.date} ${entry.cls} — ${entry.title}`;
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function lessonsMentioning(entries, needles) {
  if (!Array.isArray(entries) || !Array.isArray(needles)) return [];
  const ns = needles.filter((n) => typeof n === 'string' && n.length > 0).map((n) => n.toLowerCase());
  if (ns.length === 0) return [];
  return entries.filter((e) => {
    const t = String(e?.text ?? '').toLowerCase();
    return ns.some((n) => t.includes(n));
  });
}
