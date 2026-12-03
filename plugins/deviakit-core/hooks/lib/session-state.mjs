// Estado por sessão (H9/H10/H11) em <kitHome>/state/. Ver specs/003-fase-3-feedback-licao/data-model.md.
import fs from 'node:fs';
import path from 'node:path';
import { kitHome } from './paths.mjs';

const SID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function validSessionId(sid) {
  return typeof sid === 'string' && SID_RE.test(sid);
}

function fileFor(home, sid, suffix) {
  if (!validSessionId(sid)) throw new Error('session_id inválido');
  const dir = path.join(kitHome(home), 'state');
  return { dir, file: path.join(dir, sid + suffix) };
}

export function appendChanged(home, sid, file) {
  const t = fileFor(home, sid, '.changed');
  fs.mkdirSync(t.dir, { recursive: true });
  fs.appendFileSync(t.file, String(file) + '\n');
}

export function readChanged(home, sid) {
  const { file } = fileFor(home, sid, '.changed');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.length > 0);
}

const nonNegInt = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function readVerifyState(home, sid) {
  const { file } = fileFor(home, sid, '.verify.json');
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

export function writeVerifyState(home, sid, state) {
  const t = fileFor(home, sid, '.verify.json');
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
