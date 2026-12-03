import { makeIo, parseFlags, targets, childEnvOf, displayDir, UsageError } from './install.mjs';
import { loadManifest } from './lib/manifest.mjs';
import { makeSanitizer } from './lib/sanitize.mjs';
import { runChecks } from './doctor/checks.mjs';
import { inspectAccount, driftChecks } from './doctor/multi-account.mjs';
import { resolveConfigDir } from '../../plugins/deviakit-core/hooks/lib/paths.mjs';

const MARK = { ok: '✓', warn: '⚠', fail: '✗' };
const MAX_LINES = 40;

const line = (c) => `${MARK[c.status]} ${c.id} — ${c.message}${c.fix ? ` → ${c.fix}` : ''}`;

// ≤ 40 linhas: se passar, colapsa os ok em uma linha; se ainda passar, trunca.
export function formatText(checks) {
  let lines = checks.map(line);
  if (lines.length > MAX_LINES) {
    const oks = checks.filter((c) => c.status === 'ok').length;
    lines = [...(oks ? [`✓ ${oks} checks ok`] : []), ...checks.filter((c) => c.status !== 'ok').map(line)];
  }
  if (lines.length > MAX_LINES) lines = [...lines.slice(0, MAX_LINES - 1), `… +${lines.length - MAX_LINES + 1} linhas omitidas`];
  return lines;
}

export const hasFail = (checks) => checks.some((c) => c.status === 'fail');

// target = conta (resolveConfigDir); sem ele, a conta padrão de `home`.
export function buildCtx(io, home, manifest, cwd = process.cwd(), target = resolveConfigDir({ home })) {
  return {
    runner: io.runner, env: io.env, home, manifest, os: io.os, cwd,
    handshake: io.handshake, httpHandshake: io.httpHandshake, nodeVersion: io.nodeVersion,
    configDir: target.dir, claudeJson: target.claudeJson, childEnv: childEnvOf(io, target),
  };
}

// Roda os checks e devolve-os já sanitizados (nenhum valor de env sai).
export async function collect(io, home, manifest, cwd, target) {
  const san = makeSanitizer(io.env, manifest.envVars.map((v) => v.name));
  const raw = await runChecks(buildCtx(io, home, manifest, cwd, target));
  return raw.map((c) => ({ ...c, message: san.clean(c.message), ...(c.fix && { fix: san.clean(c.fix) }) }));
}

export async function main(argv, ioIn) {
  const io = makeIo(ioIn);
  let flags;
  const usage = 'uso: deviakit doctor [--json] [--home <dir>] [--config-dir <dir>]...';
  try {
    flags = parseFlags(argv, { bool: ['json'], value: ['home'], multi: ['config-dir'] });
  } catch (e) {
    if (e instanceof UsageError) { io.err(`${e.message}
${usage}`); return 2; }
    throw e;
  }
  let manifest;
  try {
    manifest = loadManifest(io.kitRoot);
  } catch (e) {
    io.err(`doctor abortado: ${e.message}`);
    return 1;
  }
  // makeIo descarta campos que não conhece: repassa só os ganchos de teste do handshake e da versão do Node.
  const dio = { ...io, handshake: ioIn?.handshake, httpHandshake: ioIn?.httpHandshake, nodeVersion: ioIn?.nodeVersion };
  const accounts = [];
  for (const target of targets(flags, io.env)) {
    const checks = await collect(dio, flags.home, manifest, ioIn?.cwd, target);
    accounts.push({ target, checks });
  }
  const failed = accounts.some((a) => hasFail(a.checks));
  const multi = accounts.length > 1;
  const san = makeSanitizer(io.env, manifest.envVars.map((v) => v.name));
  let drift = [];
  if (multi) {
    const data = [];
    for (const { target } of accounts) {
      data.push(await inspectAccount({ target, label: displayDir(target.dir, flags.home), runner: io.runner, childEnv: childEnvOf(dio, target) }));
    }
    drift = driftChecks(data).map((c) => ({ ...c, message: san.clean(c.message), ...(c.fix && { fix: san.clean(c.fix) }) }));
  }
  if (flags.json) {
    io.out(JSON.stringify(multi
      ? { accounts: accounts.map((a) => ({ configDir: a.target.dir, checks: a.checks, ok: !hasFail(a.checks) })), drift, ok: !failed }
      : { checks: accounts[0].checks, ok: !failed }));
  } else {
    for (const a of accounts) {
      if (multi) io.out(san.clean(`conta: ${displayDir(a.target.dir, flags.home)}`));
      formatText(a.checks).forEach((l) => io.out(l));
    }
    if (drift.length) { io.out('contas:'); formatText(drift).forEach((l) => io.out(l)); }
  }
  return failed ? 1 : 0;
}
