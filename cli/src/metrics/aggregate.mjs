import fs from 'node:fs';
import { matchesCorrection } from '../../../plugins/aidevkit-core/hooks/lib/correction.mjs';

const READ_LARGE_CODE_LINES = 300; // DEFAULTS.readLargeCodeLines; loader de config chega na Task 6
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const BASH_TOOLS = new Set(['Bash', 'PowerShell']);

const zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const rate = (num, den) => (den > 0 ? num / den : 0);
// cacheWrite entra no denominador: com prompt caching input é só a cauda não cacheada; os writes são os misses reais
const withRate = (t) => ({ ...t, cacheHitRate: rate(t.cacheRead, t.input + t.cacheRead + t.cacheWrite) });

// fora da janela = ts presente e anterior a since; arquivo tocado depois de since traz histórico antigo junto
const inWindow = (ts, since) => !since || ts === undefined || new Date(ts) >= since;

function groupKey(session, usage, groupBy) {
  if (groupBy === 'project') return session.project;
  if (groupBy === 'day') return String(usage.ts ?? '').slice(0, 10) || 'unknown';
  return session.sessionId;
}

// Linhas JSON de hooks.log.1 + hooks.log (rotação de 1 MiB), nessa ordem. Nenhum dos dois → null.
export function readHookLog(hookLog) {
  if (!hookLog) return null;
  let found = false;
  const out = [];
  for (const file of [hookLog + '.1', hookLog]) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
    found = true;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const o = JSON.parse(line);
        if (o && typeof o === 'object') out.push(o);
      } catch { /* linha malformada */ }
    }
  }
  return found ? out : null;
}

const inLogWindow = (o, since) => !since || new Date(o.ts) >= since;

function countGuardBlocks(lines, since) {
  if (!lines) return null;
  return lines.filter((o) => o.decision === 'deny' && inLogWindow(o, since)).length;
}

const VERIFY_OUTCOMES = new Set(['pass', 'fail', 'giveup', 'timeout']);

export function countVerifyRounds(lines, since) {
  if (!lines) return null;
  const r = { runs: 0, failures: 0, fixedInTurn: 0, giveUps: 0, timeouts: 0 };
  for (const o of lines) {
    if (o.hook !== 'verify-gate' || !VERIFY_OUTCOMES.has(o.outcome) || !inLogWindow(o, since)) continue;
    r.runs++;
    if (o.outcome === 'fail') r.failures++;
    else if (o.outcome === 'pass' && o.round >= 1) r.fixedInTurn++;
    else if (o.outcome === 'giveup') r.giveUps++;
    else if (o.outcome === 'timeout') r.timeouts++;
  }
  return r;
}

function countNudges(lines, since) {
  if (!lines) return null;
  return lines.filter((o) => o.hook === 'lesson-nudge' && o.decision === 'context' && inLogWindow(o, since)).length;
}

export function aggregate(sessions, opts) {
  const { correctionPatterns = [], hookLog, groupBy = 'session', since } = opts;
  const totals = zero();
  const groups = new Map();
  const toolCalls = {};
  let largeReadsNoOffset = 0;
  let bashBytes = 0;
  let skippedLines = 0;
  let promptsAfterEdit = 0;
  let corrections = 0;
  let mainSessions = 0;
  let firstContextSum = 0;
  let firstContextCount = 0;

  for (const s of sessions) {
    skippedLines += s.skippedLines || 0;
    if (!s.isSubagent) {
      mainSessions++;
      // 1o request na janela: carrega a lista de skills/MCP e o prompt inicial
      const first = s.usage.find((u) => inWindow(u.ts, since));
      if (first) { firstContextSum += first.input + first.cacheRead + first.cacheWrite; firstContextCount++; }
    }
    for (const u of s.usage) {
      if (!inWindow(u.ts, since)) continue;
      const key = groupKey(s, u, groupBy);
      const g = groups.get(key) ?? zero();
      groups.set(key, g);
      for (const k of Object.keys(totals)) { totals[k] += u[k]; g[k] += u[k]; }
    }

    const uses = new Map();
    let edited = false;
    for (const e of s.events) {
      if (!inWindow(e.ts, since)) continue;
      if (e.kind === 'tool_use') {
        uses.set(e.toolUseId, e);
        toolCalls[e.toolName] = (toolCalls[e.toolName] || 0) + 1;
        if (EDIT_TOOLS.has(e.toolName)) edited = true;
      } else if (e.kind === 'tool_result') {
        const use = uses.get(e.toolUseId);
        if (!use) continue;
        if (BASH_TOOLS.has(use.toolName)) bashBytes += e.bytes || 0;
        else if (use.toolName === 'Read') {
          const inp = use.input || {};
          if (inp.offset === undefined && inp.limit === undefined && (e.lines || 0) > READ_LARGE_CODE_LINES) largeReadsNoOffset++;
        }
      } else if (e.kind === 'prompt' && edited) {
        promptsAfterEdit++;
        if (matchesCorrection(String(e.text ?? ''), correctionPatterns)) corrections++;
      }
    }
  }

  const hookLines = readHookLog(hookLog);
  return {
    totals: withRate(totals),
    sessions: mainSessions,
    initialContextTokens: rate(firstContextSum, firstContextCount),
    toolCalls,
    largeReadsNoOffset,
    bashBytes,
    guardBlocks: countGuardBlocks(hookLines, since),
    rework: { corrections, promptsAfterEdit, rate: rate(corrections, promptsAfterEdit), nudges: countNudges(hookLines, since) },
    verifyRounds: countVerifyRounds(hookLines, since),
    groups: [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, g]) => ({ key, ...withRate(g) })),
    skippedLines,
  };
}
