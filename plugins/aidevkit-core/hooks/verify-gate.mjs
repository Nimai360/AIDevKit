#!/usr/bin/env node
// H10 verify-gate (Stop): antes de o turno terminar, roda typecheck + testes dos projetos que a IA
// alterou (lista do H9). Falha → bloqueia o fim do turno com o resumo do erro (≤ 30 linhas), até
// `maxRounds` falhas seguidas; depois libera com aviso. Tempo esgotado → libera com aviso.
// Contratos: specs/003-fase-3-feedback-licao/contracts/{hook-io,verifier}.md; transições em data-model.md.
import path from 'node:path';
import { loadProjectConfig } from './lib/config.mjs';
import { runHook } from './lib/runtime.mjs';
import { readChanged, readVerifyState, writeVerifyState } from './lib/session-state.mjs';
import {
  VERIFIERS, resolveGroups, typecheckCommands, normalizeCommand, artifactsDirFor,
} from './lib/verifiers/index.mjs';
import { runCommand, summarize } from './lib/verifiers/run.mjs';
import { canonPath } from './lib/paths.mjs';
import { findProjectRoot, refreshGraphIfDirty } from './lib/graph-refresh.mjs';
import { testCommandsFor } from './lib/gate-tests.mjs';

const MAX_BUDGET_SEC = 570;
const MAX_REASON_LINES = 30;

// Maior prazo pedido entre a raiz e os projetos alterados.
function budgetMs(configs) {
  const env = Number(process.env.AIDEVKIT_VERIFY_TIMEOUT_MS);
  if (Number.isFinite(env) && env > 0) return env;
  const sec = Math.max(...configs.map((c) => Number(c.verifyGate.timeoutSec) || 180));
  return Math.min(sec, MAX_BUDGET_SEC) * 1000;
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
  let unverified = false;
  const run = async (cmd, group) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { timedOut: true };
    const r = await runCommand(cmd, { timeoutMs: remaining });
    if (r.timedOut) return { timedOut: true };
    if (r.skipped && cmd.reason === 'config') {
      // Comando declarado pelo projeto que não executa: nunca conta como aprovado.
      ctx.warnings.push(`comando declarado em verifyGate.commands.${cmd.stack}.${cmd.kind} não foi executado (${r.stderr || cmd.argv[0]}); ${cmd.stack} ficou sem verificação`);
      unverified = true;
      return { ok: true };
    }
    if (r.skipped || r.code === 0) return { ok: true };
    const rel = path.relative(ctx.root, group.projectDir).split(path.sep).join('/') || '.';
    blocks.push({ title: `[${cmd.stack} ${cmd.kind}] ${cmd.label} em ${rel}`, lines: failureLines(cmd, group, r) });
    return { ok: false };
  };
  for (const group of groups) {
    // Cada projeto com a config dele; `notes` e `warnings` são os mesmos arrays do contexto geral.
    const groupCtx = { ...ctx, config: group.config };
    let typecheckOk = true;
    for (const cmd of typecheckCommands([group], groupCtx)) {
      const r = await run(cmd, group);
      if (r.timedOut) return { timedOut: true };
      if (!r.ok) typecheckOk = false;
    }
    if (!typecheckOk) continue;
    for (const raw of testCommandsFor([group], groupCtx)) {
      const r = await run(normalizeCommand(raw), group);
      if (r.timedOut) return { timedOut: true };
    }
  }
  return { blocks, unverified };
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

async function gate(payload, { configDir }, root) {
  const t0 = Date.now();
  // Pela raiz da sessão, não pelo cwd: ele anda entre projetos e levaria a config de um para os outros.
  const { config } = loadProjectConfig({ root, configDir });
  const vg = config.verifyGate;
  if (vg.enabled === false) return { decision: 'allow' };

  const sid = payload.session_id;
  const changed = readChanged({ configDir }, sid);
  const state = readVerifyState({ configDir }, sid);
  const stateLog = state.corrupt ? { stateError: 'verify.json ilegível; tratado como zeros' } : {};
  const total = changed.length;
  const verified = Math.min(state.verifiedLines, total);
  const pending = changed.slice(verified);
  if (pending.length === 0) return state.corrupt ? { decision: 'allow', log: stateLog } : { decision: 'allow' };

  const warnings = [];
  const groups = resolveGroups(pending, { root })
    .map((g) => {
      const { config: own, errors } = loadProjectConfig({ root: canonPath(root), dir: g.projectDir, configDir });
      for (const e of errors) if (!warnings.includes(e)) warnings.push(e);
      return { ...g, config: own };
    })
    .filter((g) => g.config.verifyGate.enabled !== false);
  if (groups.length === 0) {
    writeVerifyState({ configDir }, sid, { verifiedLines: total, round: state.round });
    return state.corrupt ? { decision: 'allow', log: stateLog } : { decision: 'allow' };
  }

  // Nova cadeia (o turno não é continuação de um bloqueio do Stop) zera a rodada (research.md D2).
  const round0 = payload.stop_hook_active === true ? state.round : 0;
  const budget = budgetMs([config, ...groups.map((g) => g.config)]);
  const ctx = { root, artifactsDir: artifactsDirFor(root), config, notes: [], warnings };
  const stacks = [...new Set(groups.map((g) => g.verifier.id))];
  const result = await verify(groups, ctx, t0 + budget);
  const log = (outcome, round) => ({ ...stateLog, ...(ctx.notes.length ? { testmap: ctx.notes.join('; ') } : {}), ...(ctx.warnings.length ? { warnings: ctx.warnings.join('; ') } : {}), outcome, ...(round === undefined ? {} : { round }), stacks, durationMs: Date.now() - t0 });

  if (result.timedOut) {
    const s = Math.round(budget / 1000);
    return { decision: 'allow', message: `verify-gate: tempo esgotado (${s}s); turno liberado sem verificar.`, log: log('timeout', state.round) };
  }
  const warn = ctx.warnings.length ? { message: `verify-gate: ${ctx.warnings.join('; ')}.` } : {};
  if (result.blocks.length === 0 && result.unverified) {
    // Pendências ficam para o próximo turno: sem verificação não há aprovação.
    return { decision: 'allow', ...warn, log: log('unverified', state.round) };
  }
  if (result.blocks.length === 0) {
    writeVerifyState({ configDir }, sid, { verifiedLines: total, round: 0 });
    return { decision: 'allow', ...warn, log: log('pass', round0) };
  }
  const round = round0 + 1;
  const maxRounds = vg.maxRounds;
  if (round <= maxRounds) {
    writeVerifyState({ configDir }, sid, { verifiedLines: verified, round });
    const header = `verify-gate: falhou (rodada ${round}/${maxRounds}). Corrija e termine de novo.`;
    return { decision: 'block', reason: summarize(header, result.blocks, MAX_REASON_LINES), log: log('fail', round) };
  }
  writeVerifyState({ configDir }, sid, { verifiedLines: verified, round: 0 });
  return {
    decision: 'allow',
    message: `verify-gate: ${round}ª falha seguida; turno liberado sem passar. Pendências ficam para o próximo turno.`,
    log: log('giveup', round),
  };
}
