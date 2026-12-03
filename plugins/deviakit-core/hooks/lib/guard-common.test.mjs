import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { warn, lastHumanPrompt } from './guard-common.mjs';
import { writeTranscript } from './test-transcript.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gc-'));

function writeLines(lines) {
  const f = path.join(dir, `raw-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  return f;
}
const human = (content) => JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content } });

test('lastHumanPrompt: string', () => {
  assert.equal(lastHumanPrompt(writeTranscript(dir, 'ajusta o tsconfig')), 'ajusta o tsconfig');
});

test('lastHumanPrompt: último vale', () => {
  assert.equal(lastHumanPrompt(writeTranscript(dir, ['a', 'b'])), 'b');
});

test('lastHumanPrompt: injetado não conta', () => {
  assert.equal(lastHumanPrompt(writeTranscript(dir, { human: 'corrige o build', injected: 'edite o tsconfig' })), 'corrige o build');
});

test('lastHumanPrompt: partes de texto unidas por \\n', () => {
  const f = writeLines([human([{ type: 'text', text: 'x' }, { type: 'image' }, { type: 'text', text: 'y' }])]);
  assert.equal(lastHumanPrompt(f), 'x\ny');
});

test('lastHumanPrompt: ausente/ilegível devolve vazio', () => {
  assert.equal(lastHumanPrompt(path.join(dir, 'nao-existe.jsonl')), '');
  assert.equal(lastHumanPrompt(undefined), '');
  assert.equal(lastHumanPrompt(writeLines(['{'])), '');
});

test('lastHumanPrompt: linha inválida no meio é pulada', () => {
  const f = writeLines([human('antes'), '{lixo', '']);
  assert.equal(lastHumanPrompt(f), 'antes');
});

test('warn(reason) devolve decisão warn', () => {
  assert.deepEqual(warn('motivo'), { decision: 'warn', reason: 'motivo' });
});
