// Divisão de Markdown por heading (puro). Algoritmo: research.md D11.

const stripMarks = (text) =>
  text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

export function slugify(value) {
  const slug = String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'secao';
}

export function summarize(lines) {
  const line = lines.find((l) => l.trim() && !/^\s*#{1,6}\s/.test(l));
  if (!line) return '';
  const text = stripMarks(line.trim()).replace(/\s+/g, ' ');
  return text.length <= 120 ? text : `${text.slice(0, 119)}…`;
}

// Headings ATX fora de cercas ``` / ~~~.
function headings(lines, start, end) {
  const out = [];
  let fence = false;
  for (let i = start; i < end; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (m) out.push({ index: i, level: m[1].length, title: m[2] });
  }
  return out;
}

const part = (title, lines) => ({ title, body: lines.join('\n'), lines: lines.length });

// Corta em blocos de até maxLines, preferindo quebrar em linha em branco.
function cut(title, lines, maxLines) {
  if (lines.length <= maxLines) return [part(title, lines)];
  const chunks = [];
  let rest = lines;
  while (rest.length > maxLines) {
    let at = -1;
    for (let i = maxLines; i > 0; i--) {
      if (rest[i].trim() === '') { at = i; break; }
    }
    if (at <= 0) at = maxLines;
    chunks.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.length) chunks.push(rest);
  return chunks.map((c, i) => part(`${title} (parte ${i + 1})`, c));
}

export function splitMarkdown(markdown, { maxLines = 400, fallbackTitle = 'Documento' } = {}) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const all = headings(lines, 0, lines.length);
  if (!all.length) return cut(fallbackTitle, lines, maxLines);

  const level = Math.min(...all.map((h) => h.level));
  const top = all.filter((h) => h.level === level);
  const out = [];

  const lead = lines.slice(0, all[0].index);
  if (lead.some((l) => l.trim())) out.push(...cut('Preâmbulo', lead, maxLines));

  top.forEach((h, n) => {
    const end = top[n + 1]?.index ?? lines.length;
    const section = lines.slice(h.index, end);
    if (section.length <= maxLines) return out.push(part(h.title, section));
    const kids = headings(lines, h.index + 1, end).filter((k) => k.level === level + 1);
    if (!kids.length) return out.push(...cut(h.title, section, maxLines));
    // texto entre o heading do pai e o 1º filho não pode se perder
    const intro = lines.slice(h.index, kids[0].index);
    if (intro.slice(1).some((l) => l.trim())) out.push(...cut(h.title, intro, maxLines));
    kids.forEach((k, i) => {
      out.push(...cut(`${h.title} / ${k.title}`, lines.slice(k.index, kids[i + 1]?.index ?? end), maxLines));
    });
  });
  return out;
}
