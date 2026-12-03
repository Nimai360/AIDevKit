// Helper so dos testes dos guards (nao e hook).
import fs from 'node:fs';
import path from 'node:path';

let seq = 0;

// Grava um transcript JSONL no formato do Claude Code.
// prompt: string (um prompt humano), array (varios, o ultimo vale) ou
// { human, injected } (prompt humano seguido de texto injetado que nao e humano).
export function writeTranscript(dir, prompt) {
  const humans = typeof prompt === 'string' ? [prompt] : Array.isArray(prompt) ? prompt : [prompt.human];
  const lines = [];
  for (const text of humans) {
    lines.push({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: [{ type: 'text', text }] } });
    lines.push({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } });
  }
  if (prompt && prompt.injected) {
    lines.push({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: prompt.injected }] } });
    lines.push({ type: 'user', isMeta: true, message: { role: 'user', content: prompt.injected } });
    lines.push({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: [{ type: 'text', text: prompt.injected }] } });
  }
  const file = path.join(dir, `transcript-${process.pid}-${seq++}.jsonl`);
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return file;
}
