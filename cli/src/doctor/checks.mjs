import fs from 'node:fs';
import path from 'node:path';
import { checkTools, compareVersions } from '../install/tools.mjs';
import { normalizeCommand } from '../install/settings-merge.mjs';
import { readJsonPreserving } from '../lib/fsx.mjs';
import { mcpHandshake } from '../lib/mcp-handshake.mjs';
import { MAX_LINES, MAX_BYTES, checkBudget, measureWithImports } from '../lib/claude-md-budget.mjs';
import { loadConfig } from '../../../plugins/deviakit-core/hooks/lib/config.mjs';
import { projectChecks } from './project-checks.mjs';

const CORE = 'deviakit-core@deviakit';
const BRIDGE = 'llm-bridge';
const ok = (id, message) => ({ id, status: 'ok', message });
const warn = (id, message, fix) => ({ id, status: 'warn', message, ...(fix && { fix }) });
const fail = (id, message, fix) => ({ id, status: 'fail', message, ...(fix && { fix }) });
// Dica de definição de variável de ambiente; única para doctor e install.
export function envHint(osName, name) {
  return ['win', 'win32', 'windows'].includes(osName) ? `setx ${name} "<valor>"` : `export ${name}=<valor> (no profile do shell)`;
}
const firstLine = (s) => String(s ?? '').trim().split(/\r?\n/)[0].slice(0, 160);

function parseArray(stdout) {
  try { const v = JSON.parse(stdout); return Array.isArray(v) ? v : null; } catch { return null; }
}

function readJson(file) {
  if (!fs.existsSync(file)) return { data: {} };
  try { return { data: readJsonPreserving(file).data ?? {} }; } catch (e) { return { error: e.message }; }
}

async function toolChecks(ctx) {
  const out = [];
  for (const t of await checkTools(ctx.manifest, ctx.runner, { os: ctx.os })) {
    if (t.skipped) continue;
    const id = `tool:${t.name}`;
    if (t.ok) { out.push(ok(id, t.version ?? 'presente')); continue; }
    const msg = t.expected ? `versão ${t.version ?? '?'} < ${t.expected}` : 'ausente';
    const fix = t.installCmd ?? 'deviakit install';
    out.push(t.optional ? warn(id, `${msg} (opcional)`, fix) : fail(id, msg, fix));
  }
  return out;
}

async function claudeCheck(ctx) {
  const r = await ctx.runner.run('claude', ['--version']);
  if (r.notFound) return fail('claude', 'claude não encontrado', 'instale o Claude Code');
  if (r.code !== 0) return fail('claude', `claude falhou (código ${r.code})`, 'reinstale o Claude Code');
  const ver = String(r.stdout).match(/\d+\.\d+\.\d+/)?.[0];
  const min = String(ctx.manifest.prereqs?.claudeCode ?? '').replace(/^[^\d]*/, '');
  if (!ver) return fail('claude', 'versão ilegível', 'reinstale o Claude Code');
  if (min && compareVersions(ver, min) < 0) return fail('claude', `versão ${ver} < ${min}`, 'claude update');
  return ok('claude', ver);
}

async function listJson(ctx, args) {
  const r = await ctx.runner.run('claude', args, { timeoutMs: 60000 });
  if (r.notFound || r.code !== 0) return { error: r.notFound ? 'claude não encontrado' : firstLine(r.stderr) || `código ${r.code}` };
  const v = parseArray(r.stdout);
  return v ? { list: v } : { error: 'saída inesperada' };
}

function marketplaceChecks(ctx, ml) {
  if (ml.error) return [fail('marketplaces', ml.error, 'deviakit install')];
  const present = new Set(ml.list.map((m) => m?.name));
  return ctx.manifest.marketplaces.filter((m) => m.source !== 'builtin').map((m) => (present.has(m.name)
    ? ok(`marketplace:${m.name}`, 'registrado')
    : fail(`marketplace:${m.name}`, 'não registrado', 'deviakit install')));
}

function pluginChecks(ctx, byId) {
  const out = [];
  for (const p of ctx.manifest.plugins.filter((x) => x.default === true && !x.enableWhen)) {
    const cur = byId.get(p.id);
    const id = `plugin:${p.id}`;
    if (!cur) out.push(fail(id, 'não instalado', 'deviakit install'));
    else if (cur.enabled === false) out.push(fail(id, 'desabilitado', `claude plugin enable ${p.id}`));
    else out.push(ok(id, 'habilitado'));
  }
  for (const id of ctx.manifest.retire ?? []) {
    const cur = byId.get(id);
    out.push(cur && cur.enabled !== false
      ? fail(`retire:${id}`, 'deveria estar desabilitado', `claude plugin disable ${id}`)
      : ok(`retire:${id}`, 'desabilitado ou ausente'));
  }
  return out;
}

const subst = (s, root, env) => String(s).replaceAll('${CLAUDE_PLUGIN_ROOT}', () => root)
  .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, n) => env[n] ?? '');

async function mcpCheck(ctx, byId) {
  if (!byId) return fail('mcp:core', 'lista de plugins indisponível', 'deviakit install');
  const core = byId.get(CORE);
  if (!core?.installPath) return fail('mcp:core', 'deviakit-core não instalado', 'deviakit install');
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(path.join(core.installPath, '.mcp.json'), 'utf8')); } catch (e) {
    return fail('mcp:core', `.mcp.json ilegível: ${firstLine(e.message)}`, 'deviakit sync');
  }
  const servers = Object.entries(cfg.mcpServers ?? {});
  if (!servers.length) return ok('mcp:core', 'nenhum servidor declarado');
  const failed = [];
  for (const [name, s] of servers) {
    const env = Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, subst(v, core.installPath, ctx.env)]));
    const args = (s.args ?? []).map((a) => subst(a, core.installPath, ctx.env));
    // Claude Code passa ao MCP o ambiente do usuário + o env do servidor; o handshake reproduz isso a partir de ctx.env
    const r = await mcpHandshake(subst(s.command, core.installPath, ctx.env), args, { ...ctx.env, ...env },{ timeoutMs: ctx.handshakeTimeoutMs ?? 5000 });
    if (!r.ok) failed.push(`${name}: ${r.error}`);
  }
  return failed.length
    ? fail('mcp:core', failed.join('; '), 'deviakit sync')
    : ok('mcp:core', `${servers.map(([n]) => n).join(', ')} responde`);
}

function envChecks(ctx) {
  return ctx.manifest.envVars.map((v) => {
    const id = `env:${v.name}`;
    if (ctx.env[v.name]) return ok(id, 'definida');
    const fix = envHint(ctx.os, v.name);
    const msg = `ausente${v.usedBy ? `, usada por ${v.usedBy}` : ''}`;
    return v.required === false ? warn(id, msg, fix) : fail(id, msg, fix);
  });
}

function hookChecks(ctx, settings, coreOn) {
  const legacy = ctx.manifest.legacyHooks;
  if (settings.error) return [fail('settings', settings.error, 'corrija o JSON de settings.json')];
  const found = new Set();
  for (const [event, groups] of Object.entries(settings.data.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) {
      for (const h of g?.hooks ?? []) {
        if (typeof h?.command !== 'string') continue;
        const n = normalizeCommand(h.command);
        for (const l of legacy) {
          if (l.event === event && (l.matcher ?? '') === (g.matcher ?? '') && normalizeCommand(l.command) === n) found.add(l.id);
        }
      }
    }
  }
  return legacy.map((l) => (found.has(l.id) && coreOn
    ? fail(`dup-hook:${l.id}`, `hook legado ${l.event}/${l.matcher} ainda em settings.json e plugin habilitado`, 'deviakit install')
    : ok(`dup-hook:${l.id}`, found.has(l.id) ? 'legado presente, plugin não habilitado' : 'sem duplicata')));
}

function bridgeCheck(ctx, coreOn) {
  const cj = readJson(path.join(ctx.home, '.claude.json'));
  if (cj.error) return fail('dup-mcp:llm-bridge', cj.error, 'corrija o JSON de .claude.json');
  const has = cj.data.mcpServers && Object.hasOwn(cj.data.mcpServers, BRIDGE);
  // warn (não fail): D10 mantém a entrada user-scope até GEMINI_API_KEY existir; install já a reporta como ⚠.
  return has && coreOn
    ? warn('dup-mcp:llm-bridge', 'llm-bridge em user-scope e no plugin', 'defina GEMINI_API_KEY e rode deviakit sync')
    : ok('dup-mcp:llm-bridge', 'sem duplicata');
}

function skillChecks(ctx, coreOn) {
  return ctx.manifest.skillsMigrated.map((s) => (coreOn && fs.existsSync(path.join(ctx.home, '.claude', 'skills', s))
    ? fail(`dup-skill:${s}`, 'skill em ~/.claude/skills e no plugin', 'deviakit sync')
    : ok(`dup-skill:${s}`, 'sem duplicata')));
}

function claudeMdCheck(ctx) {
  const file = path.join(ctx.home, '.claude', 'CLAUDE.md');
  let m;
  try { m = measureWithImports(file); } catch { return ok('claude-md', 'ausente'); }
  const { lines, bytes } = m.own;
  const importBytes = m.imports.reduce((n, i) => n + i.bytes, 0);
  const extra = m.imports.length ? `, imports ${importBytes} (efetivo ${m.effective.bytes} bytes)` : '';
  const text = `${lines} linhas, ${bytes} bytes${extra}`;
  if (!checkBudget(m.own).ok) {
    return warn('claude-md', `${text} (limite ${MAX_LINES} linhas / ${MAX_BYTES} bytes)`, 'enxugue ~/.claude/CLAUDE.md');
  }
  return ok('claude-md', text);
}

const BUILTIN_STYLES = ['default', 'Explanatory', 'Learning'];
const KIT_STYLE = 'terse';
const KIT_STATUSLINE = 'statusline/statusline.mjs';

function outputStyleCheck(ctx, settings) {
  if (settings.error) return []; // o check 'settings' já reporta o JSON inválido
  const style = settings.data.outputStyle;
  if (style === undefined) return [warn('output-style', 'nenhum estilo (default)', 'defina outputStyle ou rode deviakit install')];
  if (style === KIT_STYLE) {
    return fs.existsSync(path.join(ctx.home, '.claude', 'output-styles', `${KIT_STYLE}.md`))
      ? [ok('output-style', KIT_STYLE)]
      : [fail('output-style', `${KIT_STYLE} configurado, mas output-styles/${KIT_STYLE}.md ausente`, 'deviakit sync')];
  }
  const canonical = BUILTIN_STYLES.find((b) => b.toLowerCase() === String(style).toLowerCase());
  if (canonical && canonical !== style) return [warn('output-style', `case-sensitive: use ${canonical}`, `defina outputStyle como ${canonical}`)];
  return [ok('output-style', canonical ? style : `personalizado: ${style}`)];
}

function statuslineCheck(ctx, settings) {
  if (settings.error) return [];
  const sl = settings.data.statusLine;
  if (!sl) return [warn('statusline', 'sem statusLine configurada', 'deviakit install')];
  if (!normalizeCommand(sl.command ?? '').includes(KIT_STATUSLINE)) return [ok('statusline', 'personalizada')];
  return fs.existsSync(path.join(ctx.home, '.claude', 'statusline', 'statusline.mjs'))
    ? [ok('statusline', 'kit')]
    : [fail('statusline', 'statusline.mjs ausente em ~/.claude/statusline', 'deviakit sync')];
}

function configCheck(ctx) {
  const { errors } = loadConfig({ cwd: ctx.cwd, home: ctx.home });
  return errors.length
    ? fail('config', errors.join('; '), 'corrija o config.json indicado')
    : ok('config', 'válida');
}

// ctx = { runner, env, home, manifest, os, cwd, handshakeTimeoutMs? }. Somente leitura.
export async function runChecks(ctx) {
  const checks = [];
  checks.push(...(await toolChecks(ctx)));
  checks.push(await claudeCheck(ctx));
  const ml = await listJson(ctx, ['plugin', 'marketplace', 'list', '--json']);
  checks.push(...marketplaceChecks(ctx, ml));
  const pl = await listJson(ctx, ['plugin', 'list', '--json']);
  const byId = pl.list ? new Map(pl.list.map((p) => [p?.id, p])) : null;
  if (!byId) checks.push(fail('plugins', pl.error, 'deviakit install'));
  else checks.push(...pluginChecks(ctx, byId));
  checks.push(await mcpCheck(ctx, byId));
  checks.push(...envChecks(ctx));
  const coreOn = Boolean(byId?.get(CORE) && byId.get(CORE).enabled !== false);
  const settings = readJson(path.join(ctx.home, '.claude', 'settings.json'));
  checks.push(...hookChecks(ctx, settings, coreOn));
  checks.push(...outputStyleCheck(ctx, settings), ...statuslineCheck(ctx, settings));
  checks.push(bridgeCheck(ctx, coreOn));
  checks.push(...skillChecks(ctx, coreOn));
  checks.push(claudeMdCheck(ctx));
  checks.push(configCheck(ctx));
  checks.push(...(await projectChecks(ctx)));
  return checks;
}
