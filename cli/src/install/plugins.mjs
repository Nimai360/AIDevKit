import { join, resolve } from 'node:path';
import { compareVersions } from './tools.mjs';
import { readJsonPreserving } from '../lib/fsx.mjs';

const TIMEOUT_MS = 120000;
const CORE = 'aidevkit-core@aidevkit';
const MINIMAL = new Set([CORE, 'superpowers@claude-plugins-official']);
const BRIDGE = 'llm-bridge';
const KEY_ENV = 'GEMINI_API_KEY';

const firstLine = (s) => String(s ?? '').trim().split(/\r?\n/)[0].slice(0, 200);

function failDetail(r) {
  if (r.notFound) return 'claude não encontrado';
  if (r.timedOut) return 'timeout';
  const msg = firstLine(r.stderr);
  return msg ? `código ${r.code}: ${msg}` : `código ${r.code}`;
}

function parseArray(stdout) {
  try {
    const v = JSON.parse(stdout);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function marketplaceArg(source, kitRoot) {
  if (source.startsWith('local:')) return resolve(source.slice(6).replace('${KIT_ROOT}', () => kitRoot));
  if (source.startsWith('github:')) return source.slice(7);
  return source;
}

function hasUserBridge(claudeJson) {
  if (!claudeJson) return false;
  try {
    const { data } = readJsonPreserving(claudeJson);
    return Boolean(data?.mcpServers && Object.hasOwn(data.mcpServers, BRIDGE));
  } catch {
    return false;
  }
}

export async function applyPlugins(manifest, runner, { kitRoot, profile = 'full', env = {}, home, target, dryRun = false } = {}) {
  const steps = [];
  const installed = [];
  const marketplacesAdded = [];
  const retired = [];
  const mcpRemoved = [];
  let coreActive = false; // core instalado e habilitado ao fim (dry-run: seria)
  const result = () => ({ steps, installed, marketplacesAdded, retired, mcpRemoved, coreActive });
  // target: { claudeJson, childEnv }; legado: só home → <home>/.claude.json e env do processo.
  const claudeJson = target?.claudeJson ?? (home ? join(home, '.claude.json') : null);
  const run = (args) => runner.run('claude', args, { timeoutMs: TIMEOUT_MS, ...(target?.childEnv ? { env: target.childEnv } : {}) });
  const push = (action, target, ok, extra = {}) => steps.push({ action, target, ok, ...extra });
  // Executa um comando de escrita; dryRun => ok:null sem rodar. Retorna true/false/null.
  const write = async (action, target, args) => {
    if (dryRun) { push(action, target, null); return null; }
    const r = await run(args);
    const ok = !r.notFound && r.code === 0;
    push(action, target, ok, ok ? {} : { detail: failDetail(r) });
    return ok;
  };
  const unexpected = (action, target, cmd) => push(action, target, false, { detail: `saída inesperada de ${cmd}` });

  // 1. versão do claude
  const v = await run(['--version']);
  const min = String(manifest.prereqs?.claudeCode ?? '').replace(/^[^\d]*/, '');
  const ver = String(v.stdout).match(/\d+\.\d+\.\d+/)?.[0];
  if (v.notFound || v.code !== 0) {
    push('check-claude', 'claude', false, { detail: v.notFound ? 'claude não encontrado' : failDetail(v) });
    return result();
  }
  if (!ver || (min && compareVersions(ver, min) < 0)) {
    push('check-claude', 'claude', false, { detail: ver ? `versão ${ver} < ${min}` : 'saída inesperada de claude --version' });
    return result();
  }
  push('check-claude', 'claude', true, { detail: ver });

  // 2. marketplaces
  const ml = await run(['plugin', 'marketplace', 'list', '--json']);
  const known = ml.code === 0 ? parseArray(ml.stdout) : null;
  const failedMarkets = new Set();
  if (!known) {
    if (ml.code !== 0) push('list', 'claude plugin marketplace list', false, { detail: failDetail(ml) });
    else unexpected('list', 'claude plugin marketplace list', 'claude plugin marketplace list');
  } else {
    const present = new Set(known.map((m) => m?.name));
    for (const m of manifest.marketplaces) {
      if (m.source === 'builtin' || present.has(m.name)) continue;
      const ok = await write('marketplace-add', m.name, ['plugin', 'marketplace', 'add', marketplaceArg(m.source, kitRoot), '--scope', 'user']);
      if (ok) marketplacesAdded.push(m.name);
      if (ok === false) failedMarkets.add(m.name);
    }
  }

  // 3. atualiza marketplace do kit
  if (!failedMarkets.has('aidevkit')) {
    await write('marketplace-update', 'aidevkit', ['plugin', 'marketplace', 'update', 'aidevkit']);
  }

  // 4. plugins
  const pl = await run(['plugin', 'list', '--json']);
  const list = pl.code === 0 ? parseArray(pl.stdout) : null;
  if (!list) {
    if (pl.code !== 0) push('list', 'claude plugin list', false, { detail: failDetail(pl) });
    else unexpected('list', 'claude plugin list', 'claude plugin list');
  } else {
    const byId = new Map(list.map((p) => [p?.id, p]));
    const wanted = manifest.plugins.filter((p) => !p.enableWhen && (profile === 'minimal' ? MINIMAL.has(p.id) : p.default === true));
    let coreAvailable = byId.has(CORE);
    coreActive = coreAvailable && byId.get(CORE)?.enabled !== false;
    for (const p of wanted) {
      const cur = byId.get(p.id);
      if (!cur) {
        const ok = await write('plugin-install', p.id, ['plugin', 'install', p.id, '--scope', 'user', '--json']);
        if (ok) installed.push(p.id);
        if (p.id === CORE && ok !== false) coreAvailable = coreActive = true;
      } else if (cur.enabled === false) {
        const ok = await write('plugin-enable', p.id, ['plugin', 'enable', p.id]);
        if (p.id === CORE && ok !== false) coreActive = true;
      }
    }
    if (coreAvailable && wanted.some((p) => p.id === CORE)) {
      await write('plugin-update', CORE, ['plugin', 'update', CORE]);
    }

    // 5. retire
    for (const id of manifest.retire ?? []) {
      const cur = byId.get(id);
      if (cur && cur.enabled !== false) {
        const ok = await write('plugin-disable', id, ['plugin', 'disable', id]);
        if (ok) retired.push(id);
      }
    }
  }

  // 6. llm-bridge legado (D10)
  if (hasUserBridge(claudeJson)) {
    if (env[KEY_ENV]) {
      const ok = await write('mcp-remove', BRIDGE, ['mcp', 'remove', BRIDGE, '--scope', 'user']);
      if (ok) mcpRemoved.push(BRIDGE);
    } else {
      push('mcp-keep', BRIDGE, true, { warn: true, detail: `defina ${KEY_ENV} e rode aidevkit sync` });
    }
  }

  return result();
}
