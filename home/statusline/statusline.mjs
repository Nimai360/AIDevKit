#!/usr/bin/env node
// Statusline do aidevkit: uma linha, sem rede, sem ler transcript. Nunca escreve em stderr nem falha.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';
const RESET = '\x1b[0m';

// Uma única chamada git: branch e alteração rastreada. Falha/timeout → null.
// timeoutMs: orçamento da statusline (§6.3); estourou → null e a linha sai sem git, em vez de travar o Claude Code
export function defaultGit(dir, { timeoutMs = 120 } = {}) {
  try {
    const r = spawnSync('git', ['-C', dir, 'status', '--porcelain=v2', '--branch', '--untracked-files=no'], {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    });
    return r.status === 0 ? r.stdout : null;
  } catch { return null; }
}

const defaultReadFile = (file) => fs.readFileSync(file, 'utf8');
const isObj = (v) => v !== null && typeof v === 'object';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function branchSegment(dir, git) {
  if (!dir) return null;
  const out = git(dir);
  if (typeof out !== 'string') return null;
  let head = null; let oid = null; let dirty = false;
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) head = line.slice(14).trim();
    else if (line.startsWith('# branch.oid ')) oid = line.slice(13).trim();
    else if (line && !line.startsWith('#')) dirty = true;
  }
  if (!head) return null;
  const name = head === '(detached)' ? `(${(oid ?? '').slice(0, 7)})` : head;
  return name + (dirty ? '*' : '');
}

function ctxSegment(input, color) {
  const v = input.context_window?.used_percentage;
  if (!isNum(v)) return null;
  const pct = Math.round(v);
  const base = `ctx ${pct}%`;
  if (pct >= 80) return color ? `${RED}${base} /clear${RESET}` : `${base} /clear`;
  if (pct >= 60) return color ? `${YELLOW}${base} /compact${RESET}` : `${base} /compact`;
  return base;
}

function dossierSegment(dir, readFile) {
  if (!dir) return null;
  try {
    const first = String(readFile(path.join(dir, '.aidevkit', 'active-dossier'))).split(/\r?\n/)[0].trim().slice(0, 40);
    return first ? `dossiê: ${first}` : null;
  } catch { return null; }
}

export function render(input, { env = process.env, git = defaultGit, readFile = defaultReadFile } = {}) {
  const inp = isObj(input) ? input : {};
  const color = env?.NO_COLOR === undefined;
  const dir = [inp.workspace?.project_dir, inp.workspace?.current_dir, inp.cwd].find((d) => typeof d === 'string' && d);
  const parts = [];
  const add = (fn) => { try { const s = fn(); if (s) parts.push(s); } catch { /* segmento omitido */ } };
  add(() => branchSegment(dir, git));
  add(() => ctxSegment(inp, color));
  add(() => (isNum(inp.cost?.total_cost_usd) ? `$${inp.cost.total_cost_usd.toFixed(2)}` : null));
  add(() => (typeof inp.model?.display_name === 'string' ? inp.model.display_name : null));
  add(() => (isNum(inp.prompt_cache?.hit_ratio) ? `cache ${Math.round(inp.prompt_cache.hit_ratio * 100)}%` : null));
  add(() => dossierSegment(inp.workspace?.project_dir ?? dir, readFile));
  return parts.join(' | ');
}

function main() {
  let line = '';
  try {
    let text = '';
    try { text = fs.readFileSync(0, 'utf8'); } catch { /* stdin ausente */ }
    let input = {};
    try { input = JSON.parse(text); } catch { /* lixo → vazio */ }
    line = render(input);
  } catch { /* nunca falha */ }
  process.stdout.write(`${line}\n`);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
