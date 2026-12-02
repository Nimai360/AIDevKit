import fs from 'node:fs';
import path from 'node:path';

export const id = 'graphify';
export const order = 40;

const EXTRACT_TIMEOUT_MS = 600000;
const SUGGESTION = 'graphify cluster-only . (gera graphify-out/GRAPH_REPORT.md)';
const MISSING = Symbol('graphify ausente');

const outcome = (level, target, detail) => ({ level, action: 'graphify', target, detail });
const errText = (r) => (r.stderr || r.stdout || '').trim() || `código ${r.code}`;

export async function run(ctx) {
  const call = async (args, extra = {}) => {
    const r = await ctx.runner.run('graphify', args, { cwd: ctx.root, ...extra });
    if (r.notFound) throw MISSING;
    return r;
  };
  const skill = fs.existsSync(path.join(ctx.root, '.claude', 'skills', 'graphify', 'SKILL.md'));
  const graph = fs.existsSync(path.join(ctx.root, 'graphify-out', 'graph.json'));
  const out = [];
  try {
    if (ctx.flags.dryRun) {
      await call(['hook', 'status']);
      return [outcome('warn', 'projeto', 'dry-run')];
    }
    if (!skill) {
      const r = await call(['install', '--project']);
      out.push(r.code === 0 ? outcome('ok', 'install --project') : outcome('fail', 'install --project', errText(r)));
    }
    if (!graph) {
      const r = await call(['extract', '.', '--code-only'], { timeoutMs: EXTRACT_TIMEOUT_MS });
      out.push(r.code === 0 ? outcome('ok', 'extract') : outcome('fail', 'extract', errText(r)));
    }
    const status = await call(['hook', 'status']);
    const text = `${status.stdout ?? ''}${status.stderr ?? ''}`;
    if (text.includes('Not in a git repository.')) {
      out.push(outcome('warn', 'hook', 'não é repositório git; hooks de commit não instalados'));
    } else if (text.includes('post-commit: not installed')) {
      const r = await call(['hook', 'install']);
      out.push(r.code === 0 ? outcome('ok', 'hook install') : outcome('fail', 'hook install', errText(r)));
    }
  } catch (e) {
    if (e !== MISSING) throw e;
    return [outcome('warn', 'graphify', 'ausente; rode `deviakit install` para instalar')];
  }
  if (!ctx.suggestions.includes(SUGGESTION)) ctx.suggestions.push(SUGGESTION);
  return out.length ? out : [outcome('ok', 'projeto', 'inalterado')];
}
