#!/usr/bin/env node
// H10 verify-gate (Stop): antes de o turno terminar, roda typecheck + testes dos projetos que a IA
// alterou (lista do H9). Falha → bloqueia o fim do turno com o resumo do erro (≤ 30 linhas), até
// `maxRounds` falhas seguidas; depois libera com aviso. Tempo esgotado → libera com aviso.
// Contratos: specs/003-fase-3-feedback-licao/contracts/{hook-io,verifier}.md; transições em data-model.md.
import path from 'node:path';
import { runHook } from './lib/runtime.mjs';
import { readChanged, readVerifyState, writeVerifyState } from './lib/session-state.mjs';
import {
  VERIFIERS, resolveGroups, typecheckCommands, fallbackTestCommands, normalizeCommand, artifactsDirFor,
} from './lib/verifiers/index.mjs';
import { runCommand, summarize } from './lib/verifiers/run.mjs';
import { findProjectRoot, refreshGraphIfDirty } from './lib/graph-refresh.mjs';
import { loadTestmap } from './lib/testmap.mjs';
import { selectTests } from './lib/test-selection.mjs';

const MAX_BUDGET_SEC = 570;
const MAX_REASON_LINES = 30;

// Ponto de troca da Fase 7 (contracts/verifier.md §Alinhamento): chamado com UM grupo por vez.
// Testes afetados via testmap; sem testmap, desligado ou qualquer erro → fallback da Fase 3 (fail-open).
// Avisos vão para `ctx.notes` e entram na linha do hooks.log.
function testCommandsFor(groups, ctx) {
  if (ctx.config?.testmap?.enabled === false) return fallbackTestCommands(groups, ctx);
  try {
    const { testmap, warnings } = loadTestmap({ root: ctx.root });
    ctx.notes?.push(...warnings);
    if (!testmap) return fallbackTestCommands(groups, ctx);
    const changedFiles = groups.flatMap((g) => g.files);
    const selection = selectTests({
      root: ctx.root, changedFiles, config: ctx.config, artifactsDir: ctx.artifactsDir, testmap,
    });
    ctx.notes?.push(...selection.warnings);
    return selection.commands;
  } catch (e) {
    ctx.notes?.push(`testmap: seleção falhou (${e?.message ?? e}); usando o fallback`);
    return fallbackTestCommands(groups, ctx);
  }
}

function budgetMs(vg) {
  const env = Number(process.env.DEVIAKIT_VERIFY_TIMEOUT_MS);
  if (Number.isFinite(env) && env > 0) return env;
  return Math.min(Number(vg.timeoutSec) || 180, MAX_BUDGET_SEC) * 1000;
}

function failureLines(cmd, group, result) {
  const verifier = VERIFIERS.find((v) => v.id === cmd.stack) ?? group.verifier;
  let lines = [];
  try { lines = verifier.failures(cmd, result) ?? []; } catch { lines = []; }
  if (lines.length === 0) {
    lines = `${result.stdout}\n${result.stderr}`.split('\n').filter((l) => l.trim()).slice(-MAX_REASON_LINES);
  }
  return lines;
}

// Roda typecheck e depois testes de cada grupo, em sequência, dentro do prazo.
// Devolve { timedOut } ou { blocks } (blocos de falha; vazio = aprovado).
async function verify(groups, ctx, deadline) {
  const blocks = [];
  const run = async (cmd, group) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { timedOut: true };
    const r = await runCommand(cmd, { timeoutMs: remaining });
    if (r.timedOut) return { timedOut: true };
    if (r.skipped || r.code === 0) return { ok: true };
    const rel = path.relative(ctx.root, group.projectDir).split(path.sep).join('/') || '.';
    blocks.push({ title: `[${cmd.stack} ${cmd.kind}] ${cmd.label} em ${rel}`, lines: failureLines(cmd, group, r) });
    return { ok: false };
  };
  for (const group of groups) {
    let typecheckOk = true;
    for (const cmd of typecheckCommands([group], ctx)) {
      const r = await run(cmd, group);
      if (r.timedOut) return { timedOut: true };
      if (!r.ok) typecheckOk = false;
    }
    if (!typecheckOk) continue;
    for (const raw of testCommandsFor([group], ctx)) {
      const r = await run(normalizeCommand(raw), group);
      if (r.timedOut) return { timedOut: true };
    }
  }
  return { blocks };
}

// Resultado do graph-refresh ≠ 'none' entra no log da decisão final (linha própria se ela não logaria).
function withGraph(decision, graph) {
  if (graph === 'none') return decision;
  if (decision.log) return { ...decision, log: { ...decision.log, graphRefresh: graph } };
  return { ...decision, log: { outcome: 'graph-refresh', result: graph } };
}

await runHook('verify-gate', async (payload, ctx) => {
  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
  // Independe de verifyGate.enabled (research.md D8).
  const graph = await refreshGraphIfDirty(findProjectRoot(root) ?? root);
  return withGraph(await gate(payload, ctx, root), graph);
}, { timeoutMs: 590000 });

async function gate(payload, { config, home }, root) {
  const t0 = Date.now();
  const vg = config.verifyGate;
  if (vg.enabled === false) return { decision: 'allow' };

  const sid = payload.session_id;
  const changed = readChanged(home, sid);
  const state = readVerifyState(home, sid);
  const stateLog = state.corrupt ? { stateError: 'verify.json ilegível; tratado como zeros' } : {};
  const total = changed.length;
  const verified = Math.min(state.verifiedLines, total);
  const pending = changed.slice(verified);
  if (pending.length === 0) return state.corrupt ? { decision: 'allow', log: stateLog } : { decision: 'allow' };

  const groups = resolveGroups(pending, { root });
  if (groups.length === 0) {
    writeVerifyState(home, sid, { verifiedLines: total, round: state.round });
    return state.corrupt ? { decision: 'allow', log: stateLog } : { decision: 'allow' };
  }

  // Nova cadeia (o turno não é continuação de um bloqueio do Stop) zera a rodada (research.md D2).
  const round0 = payload.stop_hook_active === true ? state.round : 0;
  const budget = budgetMs(vg);
  const ctx = { root, artifactsDir: artifactsDirFor(root), config, notes: [] };
  const stacks = [...new Set(groups.map((g) => g.verifier.id))];
  const result = await verify(groups, ctx, t0 + budget);
  const log = (outcome, round) => ({ ...stateLog, ...(ctx.notes.length ? { testmap: ctx.notes.join('; ') } : {}), outcome, ...(round === undefined ? {} : { round }), stacks, durationMs: Date.now() - t0 });

  if (result.timedOut) {
    const s = Math.round(budget / 1000);
    return { decision: 'allow', message: `verify-gate: tempo esgotado (${s}s); turno liberado sem verificar.`, log: log('timeout', state.round) };
  }
  if (result.blocks.length === 0) {
    writeVerifyState(home, sid, { verifiedLines: total, round: 0 });
    return { decision: 'allow', log: log('pass', round0) };
  }
  const round = round0 + 1;
  const maxRounds = vg.maxRounds;
  if (round <= maxRounds) {
    writeVerifyState(home, sid, { verifiedLines: verified, round });
    const header = `verify-gate: falhou (rodada ${round}/${maxRounds}). Corrija e termine de novo.`;
    return { decision: 'block', reason: summarize(header, result.blocks, MAX_REASON_LINES), log: log('fail', round) };
  }
  writeVerifyState(home, sid, { verifiedLines: verified, round: 0 });
  return {
    decision: 'allow',
    message: `verify-gate: ${round}ª falha seguida; turno liberado sem passar. Pendências ficam para o próximo turno.`,
    log: log('giveup', round),
  };
}
