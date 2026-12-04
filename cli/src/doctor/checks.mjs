import fs from 'node:fs';
import path from 'node:path';
import { checkTools, compareVersions } from '../install/tools.mjs';
import { normalizeCommand } from '../install/settings-merge.mjs';
import { readJsonPreserving } from '../lib/fsx.mjs';
import { mcpHandshake, mcpHttpHandshake } from '../lib/mcp-handshake.mjs';
import { MAX_LINES, MAX_BYTES, checkBudget, measureWithImports } from '../lib/claude-md-budget.mjs';
import { loadConfig } from '../../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { resolveConfigDir } from '../../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { projectChecks } from './project-checks.mjs';
import { testmapChecks } from './testmap-check.mjs';

const CORE = 'aidevkit-core@aidevkit';
const BRIDGE = 'llm-bridge';
const DOTNET = 'aidevkit-dotnet@aidevkit';
const DB = 'aidevkit-db@aidevkit';
const CONTEXT7_OFFICIAL = 'context7@claude-plugins-official';
const DB_MIN_NODE = '22.5.0';
const SLOW_COMMANDS = new Set(['npx', 'uvx']);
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
    const fix = t.installCmd ?? 'aidevkit install';
    out.push(t.optional ? warn(id, `${msg} (opcional)`, fix) : fail(id, msg, fix));
  }
  return out;
}

async function claudeCheck(ctx) {
  const r = await ctx.runner.run('claude', ['--version'], { env: ctx.childEnv });
  if (r.notFound) return fail('claude', 'claude não encontrado', 'instale o Claude Code');
  if (r.code !== 0) return fail('claude', `claude falhou (código ${r.code})`, 'reinstale o Claude Code');
  const ver = String(r.stdout).match(/\d+\.\d+\.\d+/)?.[0];
  const min = String(ctx.manifest.prereqs?.claudeCode ?? '').replace(/^[^\d]*/, '');
  if (!ver) return fail('claude', 'versão ilegível', 'reinstale o Claude Code');
  if (min && compareVersions(ver, min) < 0) return fail('claude', `versão ${ver} < ${min}`, 'claude update');
  return ok('claude', ver);
}

async function listJson(ctx, args) {
  const r = await ctx.runner.run('claude', args, { timeoutMs: 60000, env: ctx.childEnv });
  if (r.notFound || r.code !== 0) return { error: r.notFound ? 'claude não encontrado' : firstLine(r.stderr) || `código ${r.code}` };
  const v = parseArray(r.stdout);
  return v ? { list: v } : { error: 'saída inesperada' };
}

function marketplaceChecks(ctx, ml) {
  if (ml.error) return [fail('marketplaces', ml.error, 'aidevkit install')];
  const present = new Set(ml.list.map((m) => m?.name));
  return ctx.manifest.marketplaces.filter((m) => m.source !== 'builtin').map((m) => (present.has(m.name)
    ? ok(`marketplace:${m.name}`, 'registrado')
    : fail(`marketplace:${m.name}`, 'não registrado', 'aidevkit install')));
}

function pluginChecks(ctx, byId) {
  const out = [];
  for (const p of ctx.manifest.plugins.filter((x) => x.default === true && !x.enableWhen)) {
    const cur = byId.get(p.id);
    const id = `plugin:${p.id}`;
    if (!cur) out.push(fail(id, 'não instalado', 'aidevkit install'));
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

// ${VAR}, ${VAR:-default} (vazio também cai no default) e ${CLAUDE_PLUGIN_ROOT}.
const subst = (s, root, env) => String(s).replaceAll('${CLAUDE_PLUGIN_ROOT}', () => root)
  .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, n, dflt) => (dflt === undefined ? (env[n] ?? '') : (env[n] || dflt)));

const isEnabled = (byId, id) => Boolean(byId?.get(id)) && byId.get(id).enabled !== false;

// Servidores remotos (npx/uvx baixam pacote; http depende de rede): falha vira warn. Locais (node) seguem fail.
async function serverResult(ctx, name, s, root) {
  const slow = ctx.slowHandshakeTimeoutMs ?? 30000;
  if (s.type === 'http' || s.url) {
    const r = await (ctx.httpHandshake ?? mcpHttpHandshake)(subst(s.url, root, ctx.env), { timeoutMs: ctx.handshakeTimeoutMs ?? 5000 });
    return { ...r, remote: true };
  }
  const env = Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, subst(v, root, ctx.env)]));
  const args = (s.args ?? []).map((a) => subst(a, root, ctx.env));
  const command = subst(s.command, root, ctx.env);
  const remote = SLOW_COMMANDS.has(command);
  // Claude Code passa ao MCP o ambiente do usuário + o env do servidor; o handshake reproduz isso a partir de ctx.env
  const r = await (ctx.handshake ?? mcpHandshake)(command, args, { ...ctx.env, ...env }, { timeoutMs: remote ? slow : (ctx.handshakeTimeoutMs ?? 5000) });
  return { ...r, remote };
}

async function pluginMcpCheck(ctx, id, plugin) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(path.join(plugin.installPath, '.mcp.json'), 'utf8')); } catch (e) {
    return fail(id, `.mcp.json ilegível: ${firstLine(e.message)}`, 'aidevkit sync');
  }
  const servers = Object.entries(cfg.mcpServers ?? {});
  if (!servers.length) return ok(id, 'nenhum servidor declarado');
  const failed = [];
  const warned = [];
  for (const [name, s] of servers) {
    const r = await serverResult(ctx, name, s, plugin.installPath);
    if (r.ok) continue;
    const text = `${name}: ${r.timedOut ? `${r.error} (timeout)` : r.error}`;
    (r.remote ? warned : failed).push(text);
  }
  if (failed.length) return fail(id, [...failed, ...warned].join('; '), 'aidevkit sync');
  if (warned.length) return warn(id, warned.join('; '), 'confira rede e npx; rode aidevkit doctor de novo');
  return ok(id, `${servers.map(([n]) => n).join(', ')} responde`);
}

async function mcpChecks(ctx, byId) {
  if (!byId) return [fail('mcp:core', 'lista de plugins indisponível', 'aidevkit install')];
  const core = byId.get(CORE);
  if (!core?.installPath) return [fail('mcp:core', 'aidevkit-core não instalado', 'aidevkit install')];
  const out = [await pluginMcpCheck(ctx, 'mcp:core', core)];
  for (const [pid, id] of [[DOTNET, 'mcp:aidevkit-dotnet'], [DB, 'mcp:aidevkit-db']]) {
    if (!isEnabled(byId, pid)) continue;
    const plugin = byId.get(pid);
    if (!plugin.installPath) { out.push(warn(id, 'installPath ausente', 'aidevkit sync')); continue; }
    if (pid === DB && !ctx.env.AIDEVKIT_DB_DSN) {
      out.push(warn(id, 'AIDEVKIT_DB_DSN não definida; handshake pulado', envHint(ctx.os, 'AIDEVKIT_DB_DSN')));
      continue;
    }
    out.push(await pluginMcpCheck(ctx, id, plugin));
  }
  return out;
}

function prereqChecks(ctx, byId) {
  if (!isEnabled(byId, DB)) return [];
  const node = ctx.nodeVersion ?? process.versions.node;
  return [compareVersions(node, DB_MIN_NODE) < 0
    ? warn('plugin-prereq:aidevkit-db', `Node ${node} < 22.5 (necessário ao DBHub)`, 'atualize o Node')
    : ok('plugin-prereq:aidevkit-db', `Node ${node}`)];
}

function context7Check(ctx, byId, coreOn) {
  const cj = readJson(ctx.claudeJson);
  const official = isEnabled(byId, CONTEXT7_OFFICIAL);
  const user = !cj.error && cj.data.mcpServers && Object.hasOwn(cj.data.mcpServers, 'context7');
  return coreOn && (official || user)
    ? warn('dup-mcp:context7', `context7 duplicado (${official ? 'plugin oficial' : '~/.claude.json'}) e no aidevkit-core`, official ? `claude plugin disable ${CONTEXT7_OFFICIAL}` : 'remova context7 de ~/.claude.json')
    : ok('dup-mcp:context7', 'sem duplicata');
}

function envChecks(ctx, byId) {
  return ctx.manifest.envVars.filter((v) => !v.onlyWhenPlugin || isEnabled(byId, v.onlyWhenPlugin)).map((v) => {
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
    ? fail(`dup-hook:${l.id}`, `hook legado ${l.event}/${l.matcher} ainda em settings.json e plugin habilitado`, 'aidevkit install')
    : ok(`dup-hook:${l.id}`, found.has(l.id) ? 'legado presente, plugin não habilitado' : 'sem duplicata')));
}

function bridgeCheck(ctx, coreOn) {
  const cj = readJson(ctx.claudeJson);
  if (cj.error) return fail('dup-mcp:llm-bridge', cj.error, 'corrija o JSON de .claude.json');
  const has = cj.data.mcpServers && Object.hasOwn(cj.data.mcpServers, BRIDGE);
  // warn (não fail): D10 mantém a entrada user-scope até GEMINI_API_KEY existir; install já a reporta como ⚠.
  return has && coreOn
    ? warn('dup-mcp:llm-bridge', 'llm-bridge em user-scope e no plugin', 'defina GEMINI_API_KEY e rode aidevkit sync')
    : ok('dup-mcp:llm-bridge', 'sem duplicata');
}

function skillChecks(ctx, coreOn) {
  return ctx.manifest.skillsMigrated.map((s) => (coreOn && fs.existsSync(path.join(ctx.configDir, 'skills', s))
    ? fail(`dup-skill:${s}`, 'skill em ~/.claude/skills e no plugin', 'aidevkit sync')
    : ok(`dup-skill:${s}`, 'sem duplicata')));
}

function claudeMdCheck(ctx) {
  const file = path.join(ctx.configDir, 'CLAUDE.md');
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
  if (style === undefined) return [warn('output-style', 'nenhum estilo (default)', 'defina outputStyle ou rode aidevkit install')];
  if (style === KIT_STYLE) {
    return fs.existsSync(path.join(ctx.configDir, 'output-styles', `${KIT_STYLE}.md`))
      ? [ok('output-style', KIT_STYLE)]
      : [fail('output-style', `${KIT_STYLE} configurado, mas output-styles/${KIT_STYLE}.md ausente`, 'aidevkit sync')];
  }
  const canonical = BUILTIN_STYLES.find((b) => b.toLowerCase() === String(style).toLowerCase());
  if (canonical && canonical !== style) return [warn('output-style', `case-sensitive: use ${canonical}`, `defina outputStyle como ${canonical}`)];
  return [ok('output-style', canonical ? style : `personalizado: ${style}`)];
}

export function statuslineCheck(ctx, settings) {
  if (settings.error) return [];
  const sl = settings.data.statusLine;
  if (!sl) return [warn('statusline', 'sem statusLine configurada', 'aidevkit install')];
  if (!normalizeCommand(sl.command ?? '').includes(KIT_STATUSLINE)) return [ok('statusline', 'personalizada')];
  return fs.existsSync(path.join(ctx.configDir ?? path.join(ctx.home, '.claude'), 'statusline', 'statusline.mjs'))
    ? [ok('statusline', 'kit')]
    : [fail('statusline', 'statusline.mjs ausente em ~/.claude/statusline', 'aidevkit sync')];
}

function configCheck(ctx) {
  const { errors } = loadConfig({ cwd: ctx.cwd, configDir: ctx.configDir });
  return errors.length
    ? fail('config', errors.join('; '), 'corrija o config.json indicado')
    : ok('config', 'válida');
}

// ctx = { runner, env, home, manifest, os, cwd, handshakeTimeoutMs?, slowHandshakeTimeoutMs?, handshake?, httpHandshake?, nodeVersion? }. Somente leitura.
export async function runChecks(ctxIn) {
  // Sem conta no ctx (chamadores antigos/testes): a conta padrão de ctx.home.
  const acct = ctxIn.configDir ? null : resolveConfigDir({ home: ctxIn.home, env: ctxIn.env });
  const ctx = acct ? { ...ctxIn, configDir: acct.dir, claudeJson: acct.claudeJson } : ctxIn;
  const checks = [];
  checks.push(...(await toolChecks(ctx)));
  checks.push(await claudeCheck(ctx));
  const ml = await listJson(ctx, ['plugin', 'marketplace', 'list', '--json']);
  checks.push(...marketplaceChecks(ctx, ml));
  const pl = await listJson(ctx, ['plugin', 'list', '--json']);
  const byId = pl.list ? new Map(pl.list.map((p) => [p?.id, p])) : null;
  if (!byId) checks.push(fail('plugins', pl.error, 'aidevkit install'));
  else checks.push(...pluginChecks(ctx, byId));
  checks.push(...(await mcpChecks(ctx, byId)));
  checks.push(...envChecks(ctx, byId));
  const coreOn = Boolean(byId?.get(CORE) && byId.get(CORE).enabled !== false);
  checks.push(...prereqChecks(ctx, byId));
  checks.push(context7Check(ctx, byId, coreOn));
  const settings = readJson(path.join(ctx.configDir, 'settings.json'));
  checks.push(...hookChecks(ctx, settings, coreOn));
  checks.push(...outputStyleCheck(ctx, settings), ...statuslineCheck(ctx, settings));
  checks.push(bridgeCheck(ctx, coreOn));
  checks.push(...skillChecks(ctx, coreOn));
  checks.push(claudeMdCheck(ctx));
  checks.push(configCheck(ctx));
  checks.push(...(await projectChecks(ctx)));
  checks.push(...(await testmapChecks(ctx)));
  return checks;
}
