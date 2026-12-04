import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class InvalidJsonError extends Error {
  constructor(file, cause) {
    super(`JSON inválido em ${file}: ${cause?.message ?? cause}`);
    this.name = 'InvalidJsonError';
    this.file = file;
    if (cause) this.cause = cause;
  }
}

// Lê JSON guardando o formato (BOM, EOL, indentação, newline final) para regravar byte-idêntico.
export function readJsonPreserving(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const bom = raw.charCodeAt(0) === 0xfeff;
  const text = bom ? raw.slice(1) : raw;
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new InvalidJsonError(file, err);
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const m = /^([ \t]+)"/m.exec(text);
  const indent = m ? m[1] : '  ';
  const finalNewline = /\n$/.test(text);
  return { data, bom, eol, indent, finalNewline };
}

export function serializeJson(data, { bom = false, eol = '\n', indent = '  ', finalNewline = true } = {}) {
  let text = JSON.stringify(data, null, indent);
  if (eol !== '\n') text = text.replace(/\n/g, eol);
  if (finalNewline) text += eol;
  return (bom ? '\uFEFF' : '') + text;
}

// Objeto JSON de verdade ({}), não array, null nem escalar: só nele dá para mesclar chaves sem perder conteúdo.
export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function writeJsonPreserving(file, data, fmt = {}) {
  writeAtomic(file, Buffer.from(serializeJson(data, fmt), 'utf8'));
}

// tmp no mesmo diretório + rename: nunca deixa o destino meio escrito.
export function writeAtomic(file, bytes) {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) file = fs.realpathSync.native(file);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.aidevkit-tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, bytes);
    try { fs.fsyncSync(fd); } catch { /* best-effort */ }
  } catch (err) {
    fs.closeSync(fd);
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  fs.closeSync(fd);
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}
