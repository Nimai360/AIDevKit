import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject, readJsonPreserving, writeJsonPreserving } from '../../lib/fsx.mjs';

export const id = 'plugins';
export const order = 20;

const MARKETPLACE = 'aidevkit';
const NEW_FMT = { data: {}, bom: false, eol: '\n', indent: '  ', finalNewline: true };

// Adapter do stack = plugins/aidevkit-<stack> no kit (hoje só o core existe: os demais são "ainda não disponíveis").
export async function run(ctx) {
  const out = [];
  const file = path.join(ctx.root, '.claude', 'settings.json');
  for (const stack of ctx.stacks) {
    const name = `aidevkit-${stack}`;
    const key = `${name}@${MARKETPLACE}`;
    if (!fs.existsSync(path.join(ctx.kitRoot, 'plugins', name))) {
      out.push({ level: 'warn', action: 'plugin', target: key, detail: 'ainda não disponível neste kit' });
      continue;
    }
    let fmt = NEW_FMT;
    try {
      if (fs.existsSync(file)) fmt = readJsonPreserving(file);
    } catch (e) {
      out.push({ level: 'fail', action: 'plugin', target: key, detail: e.message });
      continue;
    }
    if (!isPlainObject(fmt.data) || (fmt.data.enabledPlugins !== undefined && !isPlainObject(fmt.data.enabledPlugins))) {
      out.push({ level: 'fail', action: 'plugin', target: key, detail: '.claude/settings.json não é um objeto com "enabledPlugins" objeto; arquivo mantido (corrija à mão)' });
      continue;
    }
    if (fmt.data.enabledPlugins?.[key] === true) {
      out.push({ level: 'ok', action: 'plugin', target: key, detail: 'inalterado' });
      continue;
    }
    if (ctx.flags.dryRun) {
      out.push({ level: 'warn', action: 'plugin', target: key, detail: 'dry-run' });
      continue;
    }
    const r = await ctx.runner.run('claude', ['plugin', 'install', key, '--scope', 'project'], { cwd: ctx.root, timeoutMs: 120000, ...(ctx.childEnv && { env: ctx.childEnv }) });
    if (r.code === 0 && !r.notFound) {
      out.push({ level: 'ok', action: 'plugin', target: key });
    } else if (r.notFound) {
      const data = { ...fmt.data, enabledPlugins: { ...(fmt.data.enabledPlugins ?? {}), [key]: true } };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeJsonPreserving(file, data, fmt);
      out.push({ level: 'warn', action: 'plugin', target: key, detail: 'claude ausente: habilitado em .claude/settings.json; rode `claude plugin install` depois' });
    } else {
      out.push({ level: 'fail', action: 'plugin', target: key, detail: (r.stderr || '').trim() || `código ${r.code}` });
    }
  }
  return out;
}
