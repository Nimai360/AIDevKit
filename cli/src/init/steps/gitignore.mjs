import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../../../plugins/aidevkit-core/hooks/lib/config.mjs';

export const id = 'gitignore';
export const order = 60;

const OPEN = '# >>> aidevkit';
const CLOSE = '# <<< aidevkit';
const OPEN_RE = /^# >>> aidevkit[ \t]*$/m;
const CLOSE_RE = /^# <<< aidevkit[ \t]*$/m;

// Linhas do bloco (contracts/gitignore-block.md); `.aidevkit/dossiers/` só quando dossier.versioned = false.
export function blockLines({ versioned, extra = [] }) {
  const fixed = [
    '.aidevkit/boundaries.json',
    '.aidevkit/testmap.json',
    '.aidevkit/graph.merged.json',
    '.aidevkit/state/',
    '.aidevkit/active-dossier',
    ...(versioned ? [] : ['.aidevkit/dossiers/']),
    'graphify-out/cache/',
    '.serena/cache/',
    '.serena/project.local.yml',
  ];
  const seen = new Set(fixed);
  const added = [];
  for (const l of extra) if (!seen.has(l)) { seen.add(l); added.push(l); }
  return [OPEN, ...fixed, ...added, CLOSE];
}

const out = (level, detail) => ({ level, action: 'gitignore', target: '.gitignore', detail });

export async function run(ctx) {
  const file = path.join(ctx.root, '.gitignore');
  const exists = fs.existsSync(file);
  let raw = exists ? fs.readFileSync(file, 'utf8') : '';
  const bom = raw.startsWith('﻿');
  if (bom) raw = raw.slice(1);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';

  const { config } = loadConfig({ cwd: ctx.root, home: ctx.flags.home, configDir: ctx.configDir });
  const block = blockLines({ versioned: config.dossier.versioned === true, extra: ctx.ignore }).join(eol);

  const open = OPEN_RE.exec(raw);
  const close = open ? CLOSE_RE.exec(raw.slice(open.index)) : null;
  if (open && !close) return out('warn', 'bloco "# >>> aidevkit" sem fechamento; arquivo mantido (corrija à mão)');

  let next;
  if (open) {
    const end = open.index + close.index + close[0].length;
    next = raw.slice(0, open.index) + block + raw.slice(end);
  } else if (!raw) {
    next = block + eol;
  } else {
    const endsBlank = raw.endsWith(eol + eol) || raw.endsWith('\n\n');
    const sep = endsBlank ? '' : raw.endsWith('\n') ? eol : eol + eol;
    next = raw + sep + block + eol;
  }
  if (exists && next === raw) return out('ok', 'inalterado');
  if (ctx.flags.dryRun) return out('warn', 'dry-run');
  fs.writeFileSync(file, (bom ? '﻿' : '') + next);
  return out('ok');
}
