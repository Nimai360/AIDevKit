import fs from 'node:fs';
import path from 'node:path';

export const id = 'dotdir';
export const order = 50;

export const CONFIG_TEXT = '{\n  "dossier": {\n    "versioned": false\n  }\n}\n';
export const LESSONS_TEXT = '# Lições do projeto\n\n<!-- Registradas pela skill lesson-loop: `## AAAA-MM-DD · classe · título`, com bullets causa/aplicada em/escopo. -->\n';

const out = (level, target, detail) => ({ level, action: 'dotdir', target, detail });

// Cria `.deviakit/` sem nunca sobrescrever o que o usuário editou.
export async function run(ctx) {
  const dir = path.join(ctx.root, '.deviakit');
  const results = [];
  const config = path.join(dir, 'config.json');
  const lessons = path.join(dir, 'lessons.md');

  const configExists = fs.existsSync(config);
  if (configExists) {
    try { JSON.parse(fs.readFileSync(config, 'utf8').replace(/^﻿/, '')); } catch (e) {
      results.push(out('warn', '.deviakit/config.json', `JSON inválido, mantido como está (${e.message})`));
    }
  }
  const missing = [
    !configExists && '.deviakit/config.json',
    !fs.existsSync(lessons) && '.deviakit/lessons.md',
    !fs.existsSync(path.join(dir, 'dossiers')) && '.deviakit/dossiers/',
    !fs.existsSync(path.join(dir, 'state')) && '.deviakit/state/',
  ].filter(Boolean);

  if (ctx.flags.dryRun) {
    return [...results, ...missing.map((m) => out('warn', m, 'dry-run'))];
  }
  fs.mkdirSync(path.join(dir, 'dossiers'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
  if (!configExists) fs.writeFileSync(config, CONFIG_TEXT);
  if (!fs.existsSync(lessons)) fs.writeFileSync(lessons, LESSONS_TEXT);
  if (!results.length) results.push(out('ok', '.deviakit/', missing.length ? undefined : 'inalterado'));
  return results;
}
