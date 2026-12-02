import fs from 'node:fs';
import path from 'node:path';
import { findProjectRoot } from './graph-refresh.mjs';

export { findProjectRoot };
export function isValidSlug(s) { return typeof s === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s) && !s.includes('..'); }
export function slugifyDossier(name) {
  if (typeof name !== 'string') return null;
  let s = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._]+/g, '-');
  s = s.replace(/\.\.+/g, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 64).replace(/[.-]+$/g, '');
  return isValidSlug(s) ? s : null;
}
const TEMPLATE_SECTIONS = [
  ['Spec', 'caminho da spec do Spec Kit, ex.: specs/004-fase-4-contexto-sessao/spec.md'],
  ['Tarefa atual', 'id e título da tarefa em tasks.md'],
  ['Próximo passo', 'uma ação concreta'],
  ['Pendências', 'bloqueios, dúvidas, itens adiados'],
  ['Decisões', 'decisão — porquê (data)'],
  ['Arquivos tocados', 'caminho — o que mudou'],
  ['Testes', 'testes criados/alterados e como rodar'],
  ['Premissas', 'premissa — como foi verificada'],
];

export function dossierTemplate(slug) {
  const body = TEMPLATE_SECTIONS.map(([h, hint]) => `## ${h}\n<!-- ${hint} -->`).join('\n\n');
  return `# Dossiê: ${slug}\n\n<!-- Estado vivo da feature. Objetivo e requisitos ficam na spec do Spec Kit (link, não cópia). -->\n\n${body}\n`;
}
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function parseDossier(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?(?:-->|$)/g, '').split('\n');
  const title = (lines.find((x) => /^# /.test(x)) ?? '').replace(/^# (?:Dossiê:\s*)?/, '').trim();
  const sections = new Map(); let current;
  for (const line of lines) { const h = /^##\s+(.+)$/.exec(line); if (h) { current = norm(h[1]); sections.set(current, []); } else if (current && line.trim()) sections.get(current).push(line.trimEnd()); }
  return { title, sections };
}
export function dossierPaths(root) { const dir = path.join(root, '.deviakit'); return { dir, dossiers: path.join(dir, 'dossiers'), active: path.join(dir, 'active-dossier'), state: path.join(dir, 'state') }; }
export function readActiveDossier(root) {
  try { const p = dossierPaths(root); const slug = fs.readFileSync(p.active, 'utf8').replace(/^\uFEFF/, '').trim(); const file = path.join(p.dossiers, `${slug}.md`); return isValidSlug(slug) && fs.statSync(file).isFile() ? { slug, file } : null; } catch { return null; }
}
