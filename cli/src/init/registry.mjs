import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_STEPS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'steps');
const ID_RE = /^[a-z0-9-]+$/;
const FLAG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Importa cada *.mjs do diretório (ordem alfabética), valida e ordena por `order`, desempate por `id`.
// O array devolvido traz `.flags`: flags booleanas declaradas pelos passos (sem o `--`).
export async function loadSteps(dir = DEFAULT_STEPS_DIR) {
  const steps = [];
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.mjs')).sort();
  for (const name of names) {
    const bad = (msg) => new Error(`passo do init inválido (${name}): ${msg}`);
    let m;
    try {
      m = await import(pathToFileURL(path.join(dir, name)).href);
    } catch (e) {
      throw bad(`falha ao importar: ${e.message}`);
    }
    if (typeof m.id !== 'string' || !ID_RE.test(m.id)) throw bad('`id` deve casar [a-z0-9-]+');
    if (!Number.isInteger(m.order)) throw bad('`order` deve ser inteiro');
    if (typeof m.run !== 'function') throw bad('`run` deve ser função');
    const flags = m.flags ?? [];
    if (!Array.isArray(flags) || flags.some((f) => typeof f !== 'string' || !FLAG_RE.test(f))) throw bad('`flags` deve ser lista de nomes como with-db');
    steps.push({ id: m.id, order: m.order, run: m.run, flags, file: name });
  }
  const seen = new Map();
  for (const s of steps) {
    if (seen.has(s.id)) throw new Error(`passo do init inválido (${s.file}): id duplicado "${s.id}" (já em ${seen.get(s.id)})`);
    seen.set(s.id, s.file);
  }
  steps.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  steps.flags = [...new Set(steps.flatMap((s) => s.flags))];
  return steps;
}
