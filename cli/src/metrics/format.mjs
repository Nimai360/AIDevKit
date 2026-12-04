const MAX_GROUPS = 7;
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const num = (x) => Math.round(x).toLocaleString('en-US');
const sign = (d) => (d >= 0 ? '+' : '-');
const pp = (d) => `${sign(d)}${(Math.abs(d) * 100).toFixed(1)} pp`;
const signed = (d) => `${sign(d)}${num(Math.abs(d))}`;

export function tokensOf(t) { return t.input + t.output + t.cacheRead + t.cacheWrite; }
export function tokensPerSession(r) { return r.sessions > 0 ? tokensOf(r.totals) / r.sessions : 0; }

const METRICS = [
  ['cache hit rate', (r) => r.totals.cacheHitRate, pct, pp],
  ['retrabalho (rework.rate)', (r) => r.rework.rate, pct, pp],
  ['Read grande sem offset', (r) => r.largeReadsNoOffset, num, signed],
  ['tokens/sessão', tokensPerSession, num, signed],
  ['contexto inicial (tokens/sessão)', (r) => r.initialContextTokens, num, signed],
];

export function formatText(report, { since, baseline } = {}) {
  const L = [];
  L.push(`AIDevKit metrics — desde ${since.toISOString()} — ${report.sessions} sessões`);
  const t = report.totals;
  L.push(`tokens: in ${num(t.input)} | out ${num(t.output)} | cache lido ${num(t.cacheRead)} | cache escrito ${num(t.cacheWrite)}`);
  for (const [label, get, fmt, fmtD] of METRICS) {
    const cur = get(report);
    if (cur === undefined) continue;
    let line = `${label}: ${fmt(cur)}`;
    if (baseline) {
      const base = get(baseline.report);
      line += base === undefined ? '   (baseline n/d)' : `   Δ ${fmtD(cur - base)} (baseline ${fmt(base)})`;
    }
    L.push(line);
  }
  L.push(`bytes de Bash: ${num(report.bashBytes)} | bloqueios de guard: ${report.guardBlocks ?? 'n/d'}`);
  const v = report.verifyRounds;
  L.push(v
    ? `verify-gate: ${num(v.runs)} verificações | ${num(v.failures)} falhas pegas | ${num(v.fixedInTurn)} corrigidas no turno | ${num(v.giveUps)} liberadas com aviso`
    : 'verify-gate: n/d');
  const tools = Object.entries(report.toolCalls).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`);
  L.push(`ferramentas: ${tools.join(', ') || '—'}`);
  if (report.skippedLines) L.push(`linhas ignoradas: ${report.skippedLines}`);
  L.push('');
  L.push('grupos (últimos):');
  const shown = report.groups.slice(-MAX_GROUPS);
  if (report.groups.length > shown.length) L.push(`  … ${report.groups.length - shown.length} anteriores omitidos`);
  for (const g of shown) L.push(`  ${g.key}  tokens ${num(tokensOf(g))}  cache ${pct(g.cacheHitRate)}`);
  L.push('');
  L.push(baseline
    ? `baseline de ${baseline.createdAt} (desde ${baseline.since})`
    : 'sem baseline: rode `aidevkit metrics --baseline` para criar uma e comparar nas próximas execuções');
  return L.join('\n') + '\n';
}
