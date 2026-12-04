import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRunner } from '../../src/lib/exec.mjs';
import { run, id, order } from '../../src/init/steps/serena.mjs';
import { effectRunner, makeProject, treeHash, write } from './helpers.mjs';
import { hasTool } from '../helpers/has-tool.mjs';

const HELP_OK = { stdout: 'Options:\n  --project-from-cwd  Auto-detect\n' };
const mcp = (root) => path.join(root, '.mcp.json');
const yml = (root) => path.join(root, '.serena', 'project.yml');
const serenaRunner = (root, overrides = {}) => effectRunner({
  'serena start-mcp-server --help': HELP_OK,
  serena: { effect: () => write(yml(root), 'project_name: acme\n') },
  ...overrides,
});
const ctxOf = (root, o = {}) => ({ root, stacks: o.stacks ?? [], suggestions: [], flags: { dryRun: o.dryRun ?? false }, runner: o.runner ?? serenaRunner(root) });
const EXPECTED = { mcpServers: { serena: { type: 'stdio', command: 'serena', args: ['start-mcp-server', '--context', 'claude-code', '--project-from-cwd'], env: {} } } };

test('metadados', () => { assert.equal(id, 'serena'); assert.equal(order, 30); });

test('cria project.yml com --language por stack; sem stacks, sem --language', async () => {
  const root = makeProject();
  const ctx = ctxOf(root, { stacks: ['dotnet', 'ts'] });
  await run(ctx);
  assert.ok(ctx.runner.calls.includes(`serena project create ${root} --language csharp --language typescript`), ctx.runner.calls.join('|'));
  assert.ok(ctx.runner.callOpts.every((o) => o.cwd === root));
  const bare = makeProject();
  const c2 = ctxOf(bare);
  await run(c2);
  const i = c2.runner.calls.indexOf(`serena project create ${bare}`);
  assert.ok(i >= 0);
  assert.match(c2.runner.callOpts[i].input, /^\n+$/, 'responde os prompts interativos com o padrão');
});

test('stacks novos viram --language do serena', async () => {
  const root = makeProject();
  const ctx = ctxOf(root, { stacks: ['python', 'go', 'rust'] });
  await run(ctx);
  assert.ok(ctx.runner.calls.includes(`serena project create ${root} --language python --language go --language rust`), ctx.runner.calls.join('|'));
});

test('project.yml existe: nenhum project create', async () => {
  const root = makeProject({ files: { '.serena/project.yml': 'x: 1\n' } });
  const ctx = ctxOf(root);
  await run(ctx);
  assert.ok(!ctx.runner.calls.some((c) => c.startsWith('serena project create')));
});

test('.mcp.json ausente: criado com a entrada exata, 2 espaços, LF, newline final', async () => {
  const root = makeProject();
  const ctx = ctxOf(root);
  await run(ctx);
  const text = fs.readFileSync(mcp(root), 'utf8');
  assert.deepEqual(JSON.parse(text), EXPECTED);
  assert.ok(text.startsWith('{\n  "mcpServers"'));
  assert.ok(text.endsWith('}\n'));
  assert.ok(!text.includes('\r'));
  assert.ok(ctx.suggestions.length === 1);
});

test('.mcp.json com outro servidor (BOM, CRLF, indent 4): preserva formato e entrada alheia', async () => {
  const other = { command: 'asaas-mcp', args: [] };
  const root = makeProject();
  write(mcp(root), '﻿' + JSON.stringify({ mcpServers: { asaas: other } }, null, 4).replace(/\n/g, '\r\n') + '\r\n');
  await run(ctxOf(root));
  const text = fs.readFileSync(mcp(root), 'utf8');
  assert.ok(text.startsWith('﻿{\r\n    "mcpServers"'));
  assert.ok(text.endsWith('}\r\n'));
  const j = JSON.parse(text.slice(1));
  assert.deepEqual(j.mcpServers.asaas, other);
  assert.deepEqual(j.mcpServers.serena, EXPECTED.mcpServers.serena);
});

test('serena já configurado: bytes inalterados, ok "já configurado"', async () => {
  const root = makeProject({ files: { '.serena/project.yml': 'x: 1\n' } });
  const body = JSON.stringify({ mcpServers: { serena: { command: 'serena', args: ['start-mcp-server', '--context', 'ide-assistant', '--project', '.'] } } }, null, 2) + '\n';
  write(mcp(root), body);
  const out = await run(ctxOf(root));
  assert.equal(fs.readFileSync(mcp(root), 'utf8'), body);
  assert.ok([out].flat().some((o) => o.level === 'ok' && o.detail === 'já configurado'));
});

test('2ª execução: .mcp.json idêntico e sem project create', async () => {
  const root = makeProject();
  await run(ctxOf(root));
  const first = fs.readFileSync(mcp(root), 'utf8');
  const ctx = ctxOf(root);
  await run(ctx);
  assert.equal(fs.readFileSync(mcp(root), 'utf8'), first);
  assert.ok(!ctx.runner.calls.some((c) => c.startsWith('serena project create')));
});

test('serena ausente: warn com correção, .mcp.json não escrito', async () => {
  const root = makeProject();
  const out = await run(ctxOf(root, { runner: effectRunner({}) }));
  assert.equal(out.level, 'warn');
  assert.match(out.detail, /aidevkit install/);
  assert.ok(!fs.existsSync(mcp(root)));
});

test('serena antigo (sem --project-from-cwd): warn e nada escrito', async () => {
  const root = makeProject();
  const out = await run(ctxOf(root, { runner: effectRunner({ 'serena start-mcp-server --help': { stdout: 'Options:\n  --context\n' } }) }));
  assert.equal(out.level, 'warn');
  assert.ok(!fs.existsSync(mcp(root)));
});

test('.mcp.json inválido: fail e bytes inalterados', async () => {
  const root = makeProject({ files: { '.mcp.json': '{nope' } });
  const ctx = ctxOf(root);
  const out = await run(ctx);
  assert.equal(out.level, 'fail');
  assert.equal(fs.readFileSync(mcp(root), 'utf8'), '{nope');
  assert.ok(!ctx.runner.calls.some((c) => c.startsWith('serena project create')));
});

test('dry-run: nada escrito, sem project create', async () => {
  const root = makeProject();
  const before = treeHash(root);
  const ctx = ctxOf(root, { dryRun: true });
  const out = await run(ctx);
  assert.equal(out.level, 'warn');
  assert.equal(out.detail, 'dry-run');
  assert.ok(!ctx.runner.calls.some((c) => c.startsWith('serena project create')));
  assert.equal(treeHash(root), before);
});

const hasSerena = hasTool('serena');
test('serena real: 2 execuções com treeHash igual e sem fail', { skip: hasSerena ? false : 'serena ausente', timeout: 180000 }, async () => {
  const root = makeProject({ git: true, files: { 'a.ts': 'export const a = 1;\n' } });
  const mk = () => ({ root, stacks: ['ts'], suggestions: [], flags: { dryRun: false }, runner: createRunner() });
  const first = [await run(mk())].flat();
  assert.ok(first.every((o) => o.level !== 'fail'), JSON.stringify(first));
  assert.ok(fs.existsSync(yml(root)));
  const h = treeHash(root);
  const second = [await run(mk())].flat();
  assert.ok(second.every((o) => o.level !== 'fail'), JSON.stringify(second));
  assert.equal(treeHash(root), h);
});

// Achado da revisão do Codex: .mcp.json válido mas não-objeto virava objeto com chaves numéricas e perdia o conteúdo.
for (const [nome, raw] of [['array', '[1, 2]\n'], ['escalar', '"x"\n'], ['mcpServers array', '{ "mcpServers": [1] }\n']]) {
  test(`.mcp.json ${nome}: falha sem reescrever o arquivo`, async () => {
    const root = makeProject({ files: { '.mcp.json': raw } });
    const r = await run(ctxOf(root));
    const list = [r].flat();
    assert.ok(list.some((x) => x.level === 'fail' && x.target === '.mcp.json'), JSON.stringify(r));
    assert.equal(fs.readFileSync(mcp(root), 'utf8'), raw);
  });
}
