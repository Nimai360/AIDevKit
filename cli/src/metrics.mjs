import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listTranscripts, parseTranscript } from './metrics/transcripts.mjs';
import { aggregate } from './metrics/aggregate.mjs';
import { formatText } from './metrics/format.mjs';
import { loadConfig } from '../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { resolveConfigDir } from '../../plugins/aidevkit-core/hooks/lib/paths.mjs';

const GROUP_BYS = ['session', 'project', 'day'];

class UsageError extends Error {}

export function parseSince(v, now = new Date()) {
  const m = /^(\d+)([dh])$/.exec(v);
  if (m) return new Date(now.getTime() - Number(m[1]) * (m[2] === 'd' ? 86400000 : 3600000));
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  throw new UsageError(`--since inválido: ${v} (use Nd, Nh ou data ISO)`);
}

function parseArgs(argv) {
  const o = { since: '7d', project: undefined, json: false, baseline: false, home: os.homedir(), homeExplicit: false, configDir: undefined, group: 'day' };
  const val = (i, f) => { if (i + 1 >= argv.length) throw new UsageError(`${f} exige valor`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--baseline') o.baseline = true;
    else if (a === '--since') o.since = val(i++, a);
    else if (a === '--project') o.project = val(i++, a);
    else if (a === '--home') { o.home = val(i++, a); o.homeExplicit = true; }
    else if (a === '--config-dir') {
      if (o.configDir !== undefined) throw new UsageError('--config-dir só pode aparecer uma vez');
      o.configDir = val(i++, a);
    }
    else if (a === '--group') o.group = val(i++, a);
    else throw new UsageError(`argumento desconhecido: ${a}`);
  }
  if (!GROUP_BYS.includes(o.group)) throw new UsageError(`--group inválido: ${o.group} (session|project|day)`);
  return o;
}

export async function main(argv, io = {}) {
  const out = io.out ?? ((s) => process.stdout.write(s));
  const err = io.err ?? ((s) => process.stderr.write(s));
  try {
    const o = parseArgs(argv);
    const since = parseSince(o.since);
    const target = resolveConfigDir({ flag: o.configDir, env: io.env ?? process.env, home: o.home, homeExplicit: o.homeExplicit });
    const claude = target.dir;
    const files = listTranscripts(path.join(claude, 'projects'), { since, project: o.project });
    const sessions = files.map(parseTranscript);
    const report = {
      ...aggregate(sessions, {
        // Mesmos padrões do H11 (lesson-nudge); erros de config não interessam aqui.
        correctionPatterns: loadConfig({ configDir: target.dir, cwd: o.project }).config.lessonNudge.correctionPatterns,
        hookLog: path.join(claude, 'aidevkit', 'logs', 'hooks.log'),
        groupBy: o.group,
        since,
      }),
      sessions: sessions.filter((s) => !s.isSubagent).length,
    };
    const baselineFile = path.join(claude, 'aidevkit', 'baseline.json');
    if (o.baseline) {
      const data = { createdAt: new Date().toISOString(), since: since.toISOString(), report };
      fs.mkdirSync(path.dirname(baselineFile), { recursive: true });
      const tmp = `${baselineFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, baselineFile);
      out(`baseline gravada em ${baselineFile}\n`);
      return 0;
    }
    if (o.json) { out(JSON.stringify(report, null, 2) + '\n'); return 0; }
    let baseline = null;
    try { baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8')); } catch { /* sem baseline */ }
    out(formatText(report, { since, baseline }));
    return 0;
  } catch (e) {
    if (e instanceof UsageError) { err(`${e.message}\n`); return 2; }
    err(`erro: ${e.message}\n`);
    return 1;
  }
}
