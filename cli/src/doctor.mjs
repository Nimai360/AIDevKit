import { makeIo, parseFlags, UsageError } from './install.mjs';
import { loadManifest } from './lib/manifest.mjs';
import { makeSanitizer } from './lib/sanitize.mjs';
import { runChecks } from './doctor/checks.mjs';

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

export function buildCtx(io, home, manifest, cwd = process.cwd()) {
  return {
    runner: io.runner, env: io.env, home, manifest, os: io.os, cwd,
    handshake: io.handshake, httpHandshake: io.httpHandshake, nodeVersion: io.nodeVersion,
  };
}

// Roda os checks e devolve-os já sanitizados (nenhum valor de env sai).
export async function collect(io, home, manifest, cwd) {
  const san = makeSanitizer(io.env, manifest.envVars.map((v) => v.name));
  const raw = await runChecks(buildCtx(io, home, manifest, cwd));
  return raw.map((c) => ({ ...c, message: san.clean(c.message), ...(c.fix && { fix: san.clean(c.fix) }) }));
}

export async function main(argv, ioIn) {
  const io = makeIo(ioIn);
  let flags;
  try {
    flags = parseFlags(argv, { bool: ['json'], value: ['home'] });
  } catch (e) {
    if (e instanceof UsageError) { io.err(`${e.message}\nuso: deviakit doctor [--json] [--home <dir>]`); return 2; }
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
  const checks = await collect({ ...io, handshake: ioIn?.handshake, httpHandshake: ioIn?.httpHandshake, nodeVersion: ioIn?.nodeVersion }, flags.home, manifest, ioIn?.cwd);
  if (flags.json) io.out(JSON.stringify({ checks, ok: !hasFail(checks) }));
  else formatText(checks).forEach((l) => io.out(l));
  return hasFail(checks) ? 1 : 0;
}
