import fs from 'node:fs';
import path from 'node:path';
import { runCommand, UsageError } from './install.mjs';
import { writeAtomic } from './lib/fsx.mjs';
import {
  dossierPaths, dossierTemplate, findProjectRoot, readActiveDossier, slugifyDossier,
} from '../../plugins/aidevkit-core/hooks/lib/dossier.mjs';

// Rejeita ANTES de normalizar: separador de caminho ou segmento `..` nunca chega ao slugify.
function checkName(name) {
  if (/[\\/]/.test(name) || name === '..') throw new UsageError(`nome de dossiê inválido: ${name}`);
  const slug = slugifyDossier(name);
  if (!slug) throw new UsageError(`nome de dossiê inválido (vazio após normalizar): ${name}`);
  return slug;
}

const listSlugs = (dir) => {
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort(); } catch { return []; }
};

export function main(argv, ioIn = {}) {
  const args = [...argv];
  const at = args.findIndex((a) => !a.startsWith('--'));
  const name = at >= 0 ? args.splice(at, 1)[0] : undefined;
  return runCommand('dossier', args, ioIn, {
    usage: '[nome] [--list]',
    spec: { bool: ['list'], value: [] },
    async run({ io, flags }) {
      const slug = name === undefined || flags.list ? null : checkName(name);
      const root = findProjectRoot(ioIn.cwd ?? process.cwd(), 8);
      if (!root) throw new Error('projeto sem .aidevkit/; rode `aidevkit init` primeiro');
      const p = dossierPaths(root);
      const active = readActiveDossier(root)?.slug;
      if (flags.list) {
        for (const s of listSlugs(p.dossiers)) io.out(`${s === active ? '*' : ' '} ${s}`);
        return;
      }
      if (name === undefined) {
        io.out(active ? `dossiê ativo: ${active}` : 'nenhum dossiê ativo');
        return;
      }
      fs.mkdirSync(p.dossiers, { recursive: true });
      try {
        fs.writeFileSync(path.join(p.dossiers, `${slug}.md`), dossierTemplate(slug), { flag: 'wx' });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      writeAtomic(p.active, Buffer.from(`${slug}\n`, 'utf8'));
      io.out(`dossiê ativo: ${slug}`);
    },
  });
}
