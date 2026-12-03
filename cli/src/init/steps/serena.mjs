import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject, readJsonPreserving, writeJsonPreserving } from '../../lib/fsx.mjs';

export const id = 'serena';
export const order = 30;

const LANGUAGE = { dotnet: 'csharp', ts: 'typescript' };
const NEW_FMT = { data: {}, bom: false, eol: '\n', indent: '  ', finalNewline: true };
export const SERENA_ENTRY = Object.freeze({
  type: 'stdio',
  command: 'serena',
  args: ['start-mcp-server', '--context', 'claude-code', '--project-from-cwd'],
  env: {},
});
const REMINDER = 'aprovar o servidor serena do .mcp.json no Claude Code (/mcp) na primeira abertura do projeto';

const warn = (target, detail) => ({ level: 'warn', action: 'serena', target, detail });

export async function run(ctx) {
  const opts = { cwd: ctx.root };
  const help = await ctx.runner.run('serena', ['start-mcp-server', '--help'], opts);
  if (help.notFound) return warn('serena', 'ausente; rode `deviakit install` para instalar');
  if (!(help.stdout ?? '').includes('--project-from-cwd')) {
    return warn('serena', 'versão sem --project-from-cwd; atualize com `deviakit install`');
  }

  const mcpFile = path.join(ctx.root, '.mcp.json');
  const yml = path.join(ctx.root, '.serena', 'project.yml');
  let fmt = NEW_FMT;
  try {
    if (fs.existsSync(mcpFile)) fmt = readJsonPreserving(mcpFile);
  } catch (e) {
    return { level: 'fail', action: 'serena', target: '.mcp.json', detail: e.message };
  }
  if (!isPlainObject(fmt.data) || (fmt.data.mcpServers !== undefined && !isPlainObject(fmt.data.mcpServers))) {
    return { level: 'fail', action: 'serena', target: '.mcp.json', detail: 'conteúdo não é um objeto com "mcpServers" objeto; arquivo mantido (corrija à mão)' };
  }
  const needsEntry = !fmt.data.mcpServers?.serena;
  const needsProject = !fs.existsSync(yml);
  if (ctx.flags.dryRun) {
    return warn(needsEntry || needsProject ? '.mcp.json e .serena/project.yml' : 'projeto', 'dry-run');
  }

  const out = [];
  if (needsProject) {
    const args = ['project', 'create', ctx.root];
    for (const l of [...new Set(ctx.stacks.map((s) => LANGUAGE[s]).filter(Boolean))]) args.push('--language', l);
    // Sem --language o serena pergunta por servidores extras (ex.: vue); stdin só com Enter responde o padrão [N].
    const r = await ctx.runner.run('serena', args, { ...opts, input: '\n'.repeat(20) });
    if (r.code !== 0) {
      return { level: 'fail', action: 'serena', target: '.serena/project.yml', detail: (r.stderr || '').trim() || `código ${r.code}` };
    }
    out.push({ level: 'ok', action: 'serena', target: '.serena/project.yml' });
  }
  if (needsEntry) {
    const data = { ...fmt.data, mcpServers: { ...(fmt.data.mcpServers ?? {}), serena: structuredClone(SERENA_ENTRY) } };
    writeJsonPreserving(mcpFile, data, fmt);
    out.push({ level: 'ok', action: 'serena', target: '.mcp.json' });
  } else {
    out.push({ level: 'ok', action: 'serena', target: '.mcp.json', detail: 'já configurado' });
  }
  if (!ctx.suggestions.includes(REMINDER)) ctx.suggestions.push(REMINDER);
  return out;
}
