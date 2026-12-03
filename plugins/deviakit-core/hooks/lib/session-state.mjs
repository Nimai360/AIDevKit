// Estado por sessão (H9/H10/H11) em <kitHome>/state/. Ver specs/003-fase-3-feedback-licao/data-model.md.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { kitDir } from './paths.mjs';

const SID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function validSessionId(sid) {
  return typeof sid === 'string' && SID_RE.test(sid);
}

// `where`: { configDir } (pasta da conta) ou string (legado: home, que vira <home>/.claude).
function kitOf(where) {
  if (where && typeof where === 'object' && where.configDir) return kitDir(where.configDir);
  return kitDir(path.join(typeof where === 'string' ? where : os.homedir(), '.claude'));
}

function fileFor(where, sid, suffix) {
  if (!validSessionId(sid)) throw new Error('session_id inválido');
  const dir = path.join(kitOf(where), 'state');
  return { dir, file: path.join(dir, sid + suffix) };
}

export function appendChanged(where, sid, file) {
  const t = fileFor(where, sid, '.changed');
  fs.mkdirSync(t.dir, { recursive: true });
  fs.appendFileSync(t.file, String(file) + '\n');
}

export function readChanged(where, sid) {
  const { file } = fileFor(where, sid, '.changed');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.length > 0);
}

const nonNegInt = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function readVerifyState(where, sid) {
  const { file } = fileFor(where, sid, '.verify.json');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return { verifiedLines: 0, round: 0 }; }
  try {
    const o = JSON.parse(text.replace(/^﻿/, ''));
    if (!o || typeof o !== 'object') throw new Error('não é objeto');
    return { verifiedLines: nonNegInt(o.verifiedLines), round: nonNegInt(o.round) };
  } catch {
    return { verifiedLines: 0, round: 0, corrupt: true };
  }
}

export function writeVerifyState(where, sid, state) {
  const t = fileFor(where, sid, '.verify.json');
  fs.mkdirSync(t.dir, { recursive: true });
  const body = JSON.stringify({
    verifiedLines: nonNegInt(state?.verifiedLines),
    round: nonNegInt(state?.round),
    updatedAt: new Date().toISOString(),
  });
  const tmp = `${t.file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, t.file);
}
