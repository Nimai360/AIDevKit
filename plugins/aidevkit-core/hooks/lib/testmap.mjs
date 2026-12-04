// Leitura, validação e índice invertido de `.aidevkit/testmap.json`.
// Formato: specs/007-fase-7-mapa-testes/contracts/testmap.schema.json (o validador abaixo o espelha,
// sem dependência; testmap.test.mjs confere que os dois concordam).
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 86400000;
const SHA256 = /^[0-9a-f]{64}$/;
const STACKS = ['dotnet', 'ts', 'python', 'go', 'rust', 'java', 'php', 'ruby'];
const SOURCES = ['coverage', 'heuristic'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

function checkProject(p, at, errors) {
  if (!isObject(p)) { errors.push(`${at} deve ser objeto`); return; }
  for (const f of ['id', 'root', 'manifest']) {
    if (typeof p[f] !== 'string') errors.push(`${at}.${f} deve ser string`);
  }
  if (!STACKS.includes(p.stack)) errors.push(`${at}.stack deve ser um de ${STACKS.join('|')}`);
  for (const f of ['references', 'sourceRoots']) {
    if (p[f] !== undefined && !isStringArray(p[f])) errors.push(`${at}.${f} deve ser array de strings`);
  }
}

function checkCover(c, at, errors) {
  if (!isObject(c)) { errors.push(`${at} deve ser objeto`); return; }
  if (typeof c.file !== 'string') errors.push(`${at}.file deve ser string`);
  if (c.methods !== undefined && !isStringArray(c.methods)) errors.push(`${at}.methods deve ser array de strings`);
}

function checkTest(t, at, errors) {
  if (!isObject(t)) { errors.push(`${at} deve ser objeto`); return; }
  for (const f of ['id', 'project', 'file', 'filter']) {
    if (typeof t[f] !== 'string') errors.push(`${at}.${f} deve ser string`);
  }
  if (!SOURCES.includes(t.source)) errors.push(`${at}.source deve ser um de ${SOURCES.join('|')}`);
  if (t.files !== undefined && !isStringArray(t.files)) errors.push(`${at}.files deve ser array de strings`);
  if (t.durationMs !== undefined && !(Number.isInteger(t.durationMs) && t.durationMs >= 0)) {
    errors.push(`${at}.durationMs deve ser inteiro >= 0`);
  }
  if (!Array.isArray(t.covers)) errors.push(`${at}.covers deve ser array`);
  else t.covers.forEach((c, i) => checkCover(c, `${at}.covers[${i}]`, errors));
}

export function validateTestmap(doc) {
  const errors = [];
  if (!isObject(doc)) return { ok: false, errors: ['o documento deve ser um objeto'] };
  if (doc.version !== 1) errors.push('version deve ser 1');
  if (typeof doc.generatedAt !== 'string') errors.push('generatedAt deve ser string');
  if (doc.commit !== undefined && doc.commit !== null && typeof doc.commit !== 'string') {
    errors.push('commit deve ser string ou null');
  }
  if (doc.tools !== undefined) {
    if (!isObject(doc.tools) || !Object.values(doc.tools).every((v) => typeof v === 'string')) {
      errors.push('tools deve ser objeto de strings');
    }
  }
  if (!Array.isArray(doc.projects)) errors.push('projects deve ser array');
  else doc.projects.forEach((p, i) => checkProject(p, `projects[${i}]`, errors));
  if (!Array.isArray(doc.tests)) errors.push('tests deve ser array');
  else doc.tests.forEach((t, i) => checkTest(t, `tests[${i}]`, errors));
  if (!isObject(doc.sources)) errors.push('sources deve ser objeto');
  else {
    for (const [file, s] of Object.entries(doc.sources)) {
      if (!isObject(s) || typeof s.hash !== 'string' || !SHA256.test(s.hash)) {
        errors.push(`sources[${file}].hash deve ser sha256 hexadecimal`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

// Nunca lança: arquivo ausente → {testmap:null, warnings:[]}; ilegível/corrompido/inválido → null + aviso.
export function loadTestmap({ root } = {}) {
  if (typeof root !== 'string' || root === '') return { testmap: null, warnings: [] };
  const file = path.join(root, '.aidevkit', 'testmap.json');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return { testmap: null, warnings: [] };
    return { testmap: null, warnings: [`testmap ilegível (${e?.code ?? 'erro'}): ${file}`] };
  }
  let doc;
  try {
    doc = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { testmap: null, warnings: ['testmap corrompido (JSON inválido): rode aidevkit index --tests'] };
  }
  const { ok, errors } = validateTestmap(doc);
  if (!ok) {
    const shown = errors.slice(0, 3).join('; ');
    return { testmap: null, warnings: [`testmap inválido: ${shown}; rode aidevkit index --tests`] };
  }
  return { testmap: doc, warnings: [] };
}

function push(map, key, value) {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

export function indexTestmap(testmap) {
  const byTestId = new Map();
  const byCoveredFile = new Map();
  const byTestFile = new Map();
  const projectsById = new Map();
  for (const p of testmap?.projects ?? []) projectsById.set(p.id, p);
  for (const t of testmap?.tests ?? []) {
    byTestId.set(t.id, t);
    // Classe parcial: todos os arquivos que a declaram apontam para a mesma entrada.
    for (const f of new Set([t.file, ...(t.files ?? [])])) byTestFile.set(f, t);
    for (const c of t.covers ?? []) push(byCoveredFile, c.file, t);
  }
  return { byTestId, byCoveredFile, byTestFile, projectsById };
}

// Dias inteiros desde `generatedAt`; Infinity se a data for ilegível (tratada como velha).
export function ageDays(testmap, now = new Date()) {
  const at = Date.parse(testmap?.generatedAt);
  if (!Number.isFinite(at)) return Number.POSITIVE_INFINITY;
  return Math.floor((new Date(now).getTime() - at) / DAY_MS);
}
