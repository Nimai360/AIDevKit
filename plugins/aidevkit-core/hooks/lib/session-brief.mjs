// H6: resumo curto injetado no SessionStart (contrato: specs/004-fase-4-contexto-sessao/contracts/session-brief.md).
// Só fatos, nunca instruções (research D5). Fail-open: qualquer git/fs ausente omite o bloco.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { formatLesson, parseLessonEntries } from './lessons.mjs';
import { parseDossier, readActiveDossier } from './dossier.mjs';
import { DEFAULTS } from './config.mjs';

const MAX_CHARS = 9000;
const MAX_LINE_CHARS = 300;
const SOURCES = ['startup', 'resume', 'clear', 'compact', 'fork'];
const BRIEF_DOSSIER = [['spec', 'spec'], ['tarefa atual', 'tarefa atual'], ['proximo passo', 'próximo passo'], ['pendencias', 'pendências']];
const SECTION_TITLES = {
  spec: 'Spec', 'tarefa atual': 'Tarefa atual', 'proximo passo': 'Próximo passo', pendencias: 'Pendências',
  decisoes: 'Decisões', 'arquivos tocados': 'Arquivos tocados', testes: 'Testes', premissas: 'Premissas',
};
// Blocos removidos do menos para o mais importante quando o brief passa de maxLines.
const CUT_ORDER = [6, 5, 4, 3];

// <60 s → "agora"; <3600 → "<n>min"; <86400 → "<n>h"; senão "<n>d". Reusada pela Fase 5 (impact-brief).
export function fmtAge(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)}min`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// Sem regex própria: o formato é da Fase 3 (lib/lessons.mjs).
export function parseLessons(text, n = 3) {
  return parseLessonEntries(text).slice(-n).map((e) => formatLesson(e));
}

// git(args) → stdout sem o fim de linha final, ou null se falhar/estourar o tempo.
// `timeoutMs` 700: orçamento do hook por comando git. Teste com git real sob carga passa um valor maior.
export function defaultGit(cwd, { timeoutMs = 700 } = {}) {
  return (args) => {
    try {
      const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
      return r.status === 0 ? r.stdout.replace(/\s+$/, '') : null;
    } catch {
      return null;
    }
  };
}

const clip = (s, n = MAX_LINE_CHARS) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const lines = (prio, ...ls) => ({ prio, lines: ls.map((l) => clip(l)) });

function headBlock(git, nowMs, status) {
  const branch = git(['branch', '--show-current']);
  const log = git(['log', '-1', '--format=%h %ct']);
  const [sha, ct] = (log ?? '').split(' ');
  const head = sha && /^\d+$/.test(ct ?? '') ? { sha, ts: Number(ct) } : null;
  if (branch === null && !head) return { head: null, block: null };
  const name = branch === null ? null : `${branch || '(detached)'}${status ? '*' : ''}`;
  const parts = [name && `branch: ${name}`, head && `HEAD: ${head.sha} ${fmtAge(nowMs / 1000 - head.ts)}`].filter(Boolean);
  return { head, block: lines(1, parts.join(' · ')) };
}

function briefDossier(active) {
  let parsed;
  try { parsed = parseDossier(fs.readFileSync(active.file, 'utf8')); } catch { return [`dossiê ativo: ${active.slug}`]; }
  const out = [`dossiê ativo: ${active.slug}`];
  for (const [key, label] of BRIEF_DOSSIER) {
    for (const l of (parsed.sections.get(key) ?? []).slice(0, 3)) out.push(`  ${label}: ${l.trim().replace(/^[-*]\s+/, '')}`);
  }
  return out;
}

function compactDossier(active, maxLines) {
  let parsed;
  try { parsed = parseDossier(fs.readFileSync(active.file, 'utf8')); } catch { return [`dossiê ativo: ${active.slug}`]; }
  const out = [`dossiê ativo: ${active.slug}`];
  for (const [key, ls] of parsed.sections) {
    if (!ls.length) continue;
    out.push(`## ${SECTION_TITLES[key] ?? key}`, ...ls);
  }
  if (out.length <= maxLines) return out;
  const kept = out.slice(0, Math.max(1, maxLines - 1));
  return [...kept, `… (+${out.length - kept.length} linhas omitidas)`];
}

function graphBlock(root, head, nowMs, hasDotdir) {
  let mtimeMs;
  try { mtimeMs = fs.statSync(path.join(root, 'graphify-out', 'graph.json')).mtimeMs; } catch {
    return hasDotdir ? lines(3, 'grafo: ausente') : null;
  }
  const stale = head && mtimeMs / 1000 < head.ts ? ' (desatualizado)' : '';
  const headAge = head ? ` (HEAD: ${fmtAge(nowMs / 1000 - head.ts)})` : '';
  return lines(3, `grafo: ${fmtAge((nowMs - mtimeMs) / 1000)}${headAge}${stale}`);
}

function lessonsBlock(dotdir) {
  let text;
  try { text = fs.readFileSync(path.join(dotdir, 'lessons.md'), 'utf8'); } catch { return null; }
  const items = parseLessons(text);
  return items.length ? lines(4, 'lições recentes:', ...items.map((l) => `  - ${l}`)) : null;
}

function statusBlock(status) {
  const items = status.split(/\r?\n/).filter(Boolean);
  const shown = items.slice(0, 10).map((l) => `  ${l}`);
  if (items.length > 10) shown.push(`  … +${items.length - 10}`);
  return lines(5, `status: ${items.length} alterado(s)`, ...shown);
}

function diffBlock(diff) {
  const rows = diff.split(/\r?\n/).filter(Boolean);
  const summary = rows.length ? rows[rows.length - 1] : '';
  const n = (re) => Number(re.exec(summary)?.[1] ?? 0);
  const files = n(/(\d+) files? changed/);
  if (!files) return null;
  const body = rows.slice(0, -1).slice(0, 10).map((l) => `  ${l.trim()}`);
  return lines(6, `diff: ${files} arquivo(s), +${n(/(\d+) insertions?\(\+\)/)} -${n(/(\d+) deletions?\(-\)/)}`, ...body);
}

function applyLineBudget(blocks, maxLines) {
  const total = (bs) => bs.reduce((n, b) => n + b.lines.length, 0);
  const original = total(blocks);
  if (original <= maxLines) return blocks.flatMap((b) => b.lines);
  const budget = Math.max(1, maxLines - 1); // 1 linha reservada ao aviso de corte
  let kept = [...blocks];
  for (const prio of CUT_ORDER) {
    if (total(kept) <= budget) break;
    kept = kept.filter((b) => b.prio !== prio);
  }
  const overflow = total(kept) - budget;
  if (overflow > 0) {
    kept = kept.map((b) => (b.prio === 2 ? { ...b, lines: b.lines.slice(0, Math.max(1, b.lines.length - overflow)) } : b));
  }
  const flat = kept.flatMap((b) => b.lines).slice(0, budget);
  return [...flat, `… (+${original - flat.length} linhas omitidas)`];
}

function applyCharBudget(all) {
  if (all.join('\n').length <= MAX_CHARS) return all;
  const keep = [];
  let size = 0;
  for (const l of all) {
    if (size + l.length + 1 > MAX_CHARS - 40) break;
    keep.push(l);
    size += l.length + 1;
  }
  return [...keep, `… (+${all.length - keep.length} linhas omitidas)`];
}

// update: linha de aviso de versão nova (lib/update-check.mjs), só no startup.
export function buildBrief({ cwd, source = 'startup', config, git = defaultGit(cwd), now = Date.now, update = null } = {}) {
  const cfg = { ...DEFAULTS.sessionBrief, ...(config?.sessionBrief ?? {}) };
  const kind = SOURCES.includes(source) ? source : 'startup';
  const compact = kind === 'compact';
  const nowMs = now();
  const root = git(['rev-parse', '--show-toplevel']) || cwd;
  const dotdir = path.join(root, '.aidevkit');
  const hasDotdir = fs.existsSync(dotdir);

  const status = git(['status', '--short']);
  const { head, block: headLine } = headBlock(git, nowMs, status);
  const blocks = [lines(0, `AIDEVKIT brief (${kind})`)];
  if (headLine) blocks.push(headLine);

  const active = hasDotdir ? readActiveDossier(root) : null;
  let compactLines = null;
  if (active && compact) compactLines = compactDossier(active, cfg.compactDossierMaxLines);
  else if (active) blocks.push(lines(2, ...briefDossier(active)));

  const graph = graphBlock(root, head, nowMs, hasDotdir);
  if (graph) blocks.push(graph);
  const lessons = hasDotdir ? lessonsBlock(dotdir) : null;
  if (lessons) blocks.push(lessons);
  if (!compact && status) blocks.push(statusBlock(status));
  if (!compact && status) {
    const diff = diffBlock(git(['diff', '--stat']) ?? '');
    if (diff) blocks.push(diff);
  }
  if (update && kind === 'startup') blocks.push(lines(7, update));
  if (!hasDotdir && kind === 'startup') blocks.push(lines(7, 'projeto sem .aidevkit/ — `aidevkit init` prepara o contexto'));
  blocks.sort((a, b) => a.prio - b.prio);

  let out;
  if (compactLines) {
    // maxLines vale para os demais blocos; o dossiê do compact tem teto próprio.
    const rest = applyLineBudget(blocks, cfg.maxLines);
    const at = Math.min(rest.length, blocks.filter((b) => b.prio <= 1).reduce((n, b) => n + b.lines.length, 0));
    out = [...rest.slice(0, at), ...compactLines.map((l) => clip(l)), ...rest.slice(at)];
  } else {
    out = applyLineBudget(blocks, cfg.maxLines);
  }
  out = applyCharBudget(out);
  return { text: out.join('\n'), lines: out.length };
}
