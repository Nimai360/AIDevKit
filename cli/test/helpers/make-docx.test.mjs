import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { makeDocx, writeDocx } from './make-docx.mjs';

const NAMES = ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/document.xml'];
const SECTIONS = [{ heading: 'Visao geral', paragraphs: ['Texto da visao.'] }];

const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Leitor independente: percorre o diretório central a partir do EOCD.
function readZip(buf) {
  const eocd = buf.length - 22;
  assert.deepEqual([...buf.subarray(eocd, eocd + 4)], [0x50, 0x4b, 0x05, 0x06]);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26);
    const lelen = buf.readUInt16LE(off + 28);
    const start = off + 30 + lnlen + lelen;
    entries.push({ name, crc, data: zlib.inflateRawSync(buf.subarray(start, start + csize)) });
    p += 46 + nlen + elen + clen;
  }
  return entries;
}

test('zip bem formado', () => {
  const buf = makeDocx(SECTIONS);
  assert.deepEqual([...buf.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const entries = readZip(buf);
  assert.deepEqual(entries.map((e) => e.name), NAMES);
  for (const e of entries) assert.equal(crc32(e.data), e.crc, e.name);
});

test('determinístico', () => {
  assert.ok(makeDocx(SECTIONS).equals(makeDocx(SECTIONS)));
});

test('document.xml tem 1 Heading1 por seção', () => {
  const three = ['A', 'B', 'C'].map((h) => ({ heading: h, paragraphs: ['x'] }));
  const doc = readZip(makeDocx(three)).find((e) => e.name === 'word/document.xml').data.toString('utf8');
  assert.equal(doc.match(/<w:pStyle w:val="Heading1"\/>/g).length, 3);
  const styles = readZip(makeDocx(three)).find((e) => e.name === 'word/styles.xml').data.toString('utf8');
  assert.match(styles, /w:styleId="Heading1"/);
  assert.match(styles, /<w:name w:val="heading 1"\/>/);
});

test('markitdown real', (t) => {
  if (process.env.DEVIAKIT_TOOLCHAIN_TESTS !== '1') return t.skip('DEVIAKIT_TOOLCHAIN_TESTS != 1');
  const v = spawnSync('markitdown', ['--version'], { shell: process.platform === 'win32' });
  if (v.error || v.status !== 0) return t.skip('markitdown ausente');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-docx-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'acme.docx');
  writeDocx(file, ['Visao geral', 'Requisitos', 'Riscos'].map((h) => ({ heading: h, paragraphs: [`Texto de ${h}.`] })));
  const r = spawnSync('markitdown', [file], { encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(r.status, 0, r.stderr);
  for (const h of ['Visao geral', 'Requisitos', 'Riscos']) assert.match(r.stdout, new RegExp(`^# ${h}$`, 'm'));
});
