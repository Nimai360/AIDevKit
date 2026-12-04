// T013 (complemento): `testCommandsFor`, a função que o H10 chama por grupo, testada em processo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { testCommandsFor } from './gate-tests.mjs';
import { artifactsDirFor, fallbackTestCommands, resolveGroups } from './verifiers/index.mjs';
import { buildTestmap } from '../../../../cli/src/testmap/build.mjs';
import { fakeRunner, makeRoot } from '../../../../cli/test/fixtures/testmap/helpers.mjs';

const CALC = 'src/Acme.Calc/Calc.cs';

async function env(config = {}) {
  const root = makeRoot({ ts: false });
  await buildTestmap({ root, config: {}, run: fakeRunner(root).run, now: new Date() });
  const groups = resolveGroups([path.join(root, CALC)], { root });
  const ctx = { root, artifactsDir: artifactsDirFor(root), config, notes: [] };
  return { root, groups, ctx };
}

test('H10 com testmap: só afetados (controle)', async () => {
  const { groups, ctx } = await env();
  const cmds = groups.flatMap((g) => testCommandsFor([g], ctx));
  const filter = cmds.flatMap((c) => c.argv).find((a) => a.startsWith('FullyQualifiedName~'));
  assert.match(filter, /CalcTests/);
  assert.match(filter, /PipelineTests/);
  assert.doesNotMatch(filter, /SlowTests/);
});

test('H10 seleção lança → fail-open', async () => {
  const { groups, ctx } = await env();
  const select = () => { throw new Error('acme quebrou'); };
  const cmds = groups.flatMap((g) => testCommandsFor([g], ctx, { select }));
  assert.deepEqual(cmds, groups.flatMap((g) => fallbackTestCommands([g], ctx)));
  assert.ok(ctx.notes.some((n) => n.includes('testmap') && n.includes('acme quebrou')), ctx.notes.join('|'));
});

test('H10 override vence', async () => {
  const user = ['dotnet', 'test', 'Acme.Custom'];
  const { groups, ctx } = await env({ verifyGate: { commands: { dotnet: { tests: user } } } });
  const cmds = groups.flatMap((g) => testCommandsFor([g], ctx));
  assert.ok(cmds.length > 0);
  for (const c of cmds) {
    assert.deepEqual(c.argv, user);
    assert.equal(c.reason, 'config');
  }
  assert.ok(!cmds.flatMap((c) => c.argv).some((a) => a.startsWith('FullyQualifiedName~')));
});

test('H10 enabled=false não consulta a seleção', async () => {
  const { groups, ctx } = await env({ testmap: { enabled: false } });
  let called = false;
  const select = () => { called = true; return { commands: [], warnings: [] }; };
  const cmds = groups.flatMap((g) => testCommandsFor([g], ctx, { select }));
  assert.equal(called, false);
  assert.deepEqual(cmds, groups.flatMap((g) => fallbackTestCommands([g], ctx)));
});
