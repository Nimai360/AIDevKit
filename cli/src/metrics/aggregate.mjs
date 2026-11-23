import fs from 'node:fs';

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

function countGuardBlocks(hookLog, since) {
  if (!hookLog) return null;
  let raw;
  try { raw = fs.readFileSync(hookLog, 'utf8'); } catch { return null; }
  let n = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o?.decision !== 'deny') continue;
      if (since && !(new Date(o.ts) >= since)) continue;
      n++;
    } catch { /* linha malformada */ }
  }
  return n;
}

export function aggregate(sessions, opts) {
  const { correctionPatterns = [], hookLog, groupBy = 'session', since } = opts;
  const patterns = correctionPatterns.map((p) => p.toLowerCase());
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
        const text = String(e.text ?? '').toLowerCase();
        if (patterns.some((p) => text.includes(p))) corrections++;
      }
    }
  }

  return {
    totals: withRate(totals),
    sessions: mainSessions,
    initialContextTokens: rate(firstContextSum, firstContextCount),
    toolCalls,
    largeReadsNoOffset,
    bashBytes,
    guardBlocks: countGuardBlocks(hookLog, since),
    rework: { corrections, promptsAfterEdit, rate: rate(corrections, promptsAfterEdit) },
    verifyRounds: null,
    groups: [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, g]) => ({ key, ...withRate(g) })),
    skippedLines,
  };
}
