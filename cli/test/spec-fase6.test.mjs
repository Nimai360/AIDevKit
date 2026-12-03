// T023 (Fase 6): a spec de design reflete as decisões da fase (research.md D1, D2, D7, D12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPEC = fileURLToPath(new URL('../../docs/specs/2026-11-17-deviakit-design.md', import.meta.url));
const text = fs.readFileSync(SPEC, 'utf8').replace(/\r\n/g, '\n');
const lines = text.split('\n');

// Trecho de uma seção: do cabeçalho até o próximo cabeçalho de nível igual ou maior.
function section(heading) {
  const start = lines.findIndex((l) => l.startsWith(heading));
  assert.ok(start >= 0, `seção ausente: ${heading}`);
  const level = heading.match(/^#+/)[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#+) /);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return lines.slice(start, end);
}
const row = (sec, re) => {
  const r = sec.find((l) => re.test(l));
  assert.ok(r, `linha ausente: ${re}`);
  return r;
};

const S75 = section('### 7.5 ');
const S13 = section('## 13. ');

test('Q4 resolvida', () => {
  const q4 = row(S13, /^\| Q4 /);
  assert.match(q4, /Resolvido/);
  assert.match(q4, /deniedMcpServers/);
});

test('ast-grep decidido', () => {
  const r = row(S75, /^\| `?ast-grep/);
  assert.match(r, /CLI/);
  assert.doesNotMatch(r, /avaliar/i);
});

test('Q6 sem pendência', () => {
  assert.doesNotMatch(row(S13, /^\| Q6 /), /Pendente/);
});

test('graphify sem promessa', () => {
  const s83 = section('### 8.3 ').join('\n');
  if (s83.includes('O Graphify passa a indexar esses')) assert.match(s83, /--code-only/);
});

test('readonly', () => {
  const s = S75.join('\n');
  assert.match(s, /readonly = true/);
  assert.doesNotMatch(s, /disabledMcpjsonServers \/ enabledMcpjsonServers \/ permissões/, 'higiene ainda sugere o mecanismo antigo');
  assert.match(s, /deniedMcpServers/);
  assert.match(s, /disableClaudeAiConnectors/);
});

test('manifest do §5.2 com pins reais da fase', () => {
  const s = section('### 5.2 ').join('\n');
  for (const pin of ['0.51.3', '1.4.3', '0.1.9', 'markitdown[docx,pdf,pptx,xlsx]', 'onlyWhenPlugin']) assert.ok(s.includes(pin), pin);
});

// Acréscimo autorizado pelo orquestrador: a página do init descreve os passos da Fase 6 (não mais "reservado").
test('session-context.md: passos 45–48 da Fase 6 descritos', () => {
  const page = fs.readFileSync(fileURLToPath(new URL('../../docs/components/session-context.md', import.meta.url)), 'utf8');
  for (const [o, id] of [[45, 'speckit'], [46, 'docs-ingest'], [47, 'mcp-hygiene'], [48, 'db-plugin']]) {
    const r = page.split(/\r?\n/).find((l) => l.startsWith(`| ${o} | \`${id}\` |`));
    assert.ok(r, `linha ${o} ${id}`);
    assert.doesNotMatch(r, /reservado/, r);
    assert.ok(fs.existsSync(fileURLToPath(new URL(`../src/init/steps/${id}.mjs`, import.meta.url))), `passo ${id} existe`);
  }
});
