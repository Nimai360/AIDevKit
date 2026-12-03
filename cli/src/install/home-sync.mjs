import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from '../lib/fsx.mjs';
import { kitHome } from '../../../plugins/deviakit-core/hooks/lib/paths.mjs';

const FRAGMENT = 'settings.fragment.json';
const MAX_DIFF_LINES = 40;

const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

export function hashFile(file) {
  return sha(fs.readFileSync(file));
}

function listFiles(root, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(root, r));
    else if (e.isFile() && r !== FRAGMENT) out.push(r);
  }
  return out.sort();
}

const toLines = (buf) => {
  const t = buf.toString('utf8').replace(/\r\n/g, '\n');
  if (t === '') return [];
  return (t.endsWith('\n') ? t.slice(0, -1) : t).split('\n');
};

// Diff LCS: "- " = só no destino (usuário), "+ " = só no kit.
export function lineDiff(destBuf, kitBuf) {
  const a = toLines(destBuf), b = toLines(kitBuf);
  const n = a.length, m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  while (i < n) out.push(`- ${a[i++]}`);
  while (j < m) out.push(`+ ${b[j++]}`);
  if (out.length <= MAX_DIFF_LINES) return out.join('\n');
  const kept = out.slice(0, MAX_DIFF_LINES - 1);
  kept.push(`… (+${out.length - kept.length} linhas)`);
  return kept.join('\n');
}

// Estado ausente/corrompido → {}: sem histórico, destino divergente vira conflito (fail-safe).
function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};
  }
}

export function syncHome(kitRoot, home, { dryRun = false } = {}) {
  const src = path.join(kitRoot, 'home');
  const claude = path.join(home, '.claude');
  const stateFile = path.join(kitHome(home), 'sync-state.json');
  const state = readState(stateFile);
  const res = { copied: [], unchanged: [], conflicts: [], failed: [] };
  if (!fs.existsSync(src)) return res;
  let dirty = false;

  for (const rel of listFiles(src)) {
    const to = path.join(claude, ...rel.split('/'));
    const kitBytes = fs.readFileSync(path.join(src, rel));
    const kitHash = sha(kitBytes);
    const destBytes = fs.existsSync(to) ? fs.readFileSync(to) : null;
    const destHash = destBytes && sha(destBytes);

    if (destBytes === null || (destHash !== kitHash && destHash === state[rel])) {
      if (!dryRun) {
        try {
          fs.mkdirSync(path.dirname(to), { recursive: true });
          writeAtomic(to, kitBytes);
        } catch (e) {
          res.failed.push({ file: rel, reason: e.code ? `${e.code}: ${e.message}` : String(e.message) });
          continue;
        }
        state[rel] = kitHash; dirty = true;
      }
      res.copied.push(rel);
    } else if (destHash === kitHash) {
      if (!dryRun && state[rel] !== kitHash) { state[rel] = kitHash; dirty = true; }
      res.unchanged.push(rel);
    } else {
      res.conflicts.push({ file: rel, diff: lineDiff(destBytes, kitBytes) });
    }
  }
  if (!dryRun && dirty) {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeAtomic(stateFile, Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf8'));
  }
  return res;
}
