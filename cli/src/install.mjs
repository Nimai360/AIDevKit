import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createRunner } from './lib/exec.mjs';
import { makeSanitizer } from './lib/sanitize.mjs';
import { loadManifest } from './lib/manifest.mjs';
import { readJsonPreserving, writeJsonPreserving, InvalidJsonError } from './lib/fsx.mjs';
import { checkTools, installTool, compareVersions, refreshedPath, postInstallCommand, runToolCommand } from './install/tools.mjs';
import { envHint } from './doctor/checks.mjs';
import { mergeSettings } from './install/settings-merge.mjs';
import { createBackup, sharedItemsOf } from './install/backup.mjs';
import { syncHome } from './install/home-sync.mjs';
import { applyPlugins } from './install/plugins.mjs';
import { readState, mergeState, writeState, updatePeers } from './install/state.mjs';
import { resolveConfigDir, claudeEnv, looksLikeConfigDir } from '../../plugins/deviakit-core/hooks/lib/paths.mjs';

export const KIT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PROFILES = ['minimal', 'full'];

export class UsageError extends Error {}
export class AbortError extends Error {}

// io.out / io.err: função (string) ou objeto com write(string). Cada chamada recebe uma linha.
export function makeIo(io = {}) {
  const sink = (s, fallback) => (line) => {
    if (typeof s === 'function') s(line);
    else if (s?.write) s.write(line + '\n');
    else fallback.write(line + '\n');
  };
  return {
    out: sink(io.out, process.stdout),
    err: sink(io.err, process.stderr),
    runner: io.runner ?? createRunner(),
    env: io.env ?? process.env,
    stdin: io.stdin ?? process.stdin,
    now: io.now ?? (() => new Date()),
    os: io.os ?? process.platform,
    kitRoot: io.kitRoot ?? KIT_ROOT,
    home: io.home, // gancho de teste: substitui os.homedir() quando --home não vem
  };
}

// spec = { bool: [...], value: [...], multi?: [...] } (nomes sem "--"); multi acumula em <nome>s (ex.: configDirs).
export function parseFlags(argv, spec) {
  const o = { home: os.homedir(), homeExplicit: false, profile: 'full', dryRun: false, skipDeps: false, yes: false };
  const camel = (n) => n.replace(/-(\w)/g, (_, c) => c.toUpperCase());
  for (const m of spec.multi ?? []) o[`${camel(m)}s`] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const name = a.startsWith('--') ? a.slice(2) : null;
    if (name && spec.bool.includes(name)) o[camel(name)] = true;
    else if (name && spec.value.includes(name)) {
      if (i + 1 >= argv.length) throw new UsageError(`--${name} exige valor`);
      o[camel(name)] = argv[++i];
      if (name === 'home') o.homeExplicit = true;
    } else if (name && spec.multi?.includes(name)) {
      if (i + 1 >= argv.length) throw new UsageError(`--${name} exige valor`);
      o[`${camel(name)}s`].push(argv[++i]);
    } else throw new UsageError(`argumento desconhecido: ${a}`);
  }
  if (!PROFILES.includes(o.profile)) throw new UsageError(`--profile inválido: ${o.profile} (minimal|full)`);
  return o;
}

// Contas-alvo do comando: uma por --config-dir (deduplicadas por caminho resolvido); sem a flag, uma só (D1).
export function targets(flags, env) {
  const flagsList = flags.configDirs?.length ? flags.configDirs : [undefined];
  const seen = new Set();
  const out = [];
  for (const flag of flagsList) {
    const t = resolveConfigDir({ flag, env, home: flags.home, homeExplicit: flags.homeExplicit });
    const key = process.platform === 'win32' ? t.dir.toLowerCase() : t.dir;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

// Env dos subprocessos `claude` da conta, calculado na hora (o PATH do io.env pode ter sido atualizado).
export const childEnvOf = (io, target) => claudeEnv(target, io.env);

export function makeReporter(io, extraNames = []) {
  const state = { failed: 0 };
  const { clean, addNames } = makeSanitizer(io.env, extraNames);
  const line = (mark, action, target, detail) => io.out(clean(`${mark} ${action} ${target}${detail ? ` — ${detail}` : ''}`));
  return {
    state,
    clean,
    addNames,
    ok: (a, t, d) => line('✓', a, t, d),
    warn: (a, t, d) => line('⚠', a, t, d),
    fail: (a, t, d) => { state.failed++; line('✗', a, t, d); },
    // step de applyPlugins: ok null = dry-run
    step(s, dryRun) {
      if (s.ok === null || (dryRun && s.ok)) return line('⚠', s.action, s.target, 'dry-run');
      if (s.ok && s.warn) return line('⚠', s.action, s.target, s.detail);
      if (s.ok) return line('✓', s.action, s.target, s.detail);
      state.failed++;
      return line('✗', s.action, s.target, s.detail);
    },
  };
}

const pad3 = (v) => v.split('.').concat(['0', '0']).slice(0, 3).join('.');
const minVersion = (spec) => {
  const v = String(spec?.version ?? spec ?? '').replace(/^[^\d]*/, '');
  return v ? pad3(v) : null;
};

async function checkPrereq(runner, cmd, spec) {
  const r = await runner.run(cmd, ['--version']);
  if (r.notFound || r.code !== 0) return { ok: false, missing: true, detail: 'não encontrado' };
  const ver = (r.stdout + ' ' + r.stderr).match(/\d+\.\d+(?:\.\d+)?/)?.[0];
  const min = minVersion(spec);
  if (!ver) return { ok: false, detail: 'versão ilegível' };
  if (min && compareVersions(pad3(ver), min) < 0) return { ok: false, detail: `versão ${ver} < ${min}` };
  return { ok: true, detail: ver };
}

// Validação antes de qualquer escrita (ruling 3). Lança AbortError; devolve o contexto lido.
// settings.json da conta, relido a cada chamada (contas que linkam o mesmo arquivo enxergam a escrita da anterior).
export function loadSettings(target) {
  const settingsFile = path.join(target.dir, 'settings.json');
  let settings = { data: {}, bom: false, eol: '\n', indent: '  ', finalNewline: true };
  if (fs.existsSync(settingsFile)) settings = readJsonPreserving(settingsFile);
  return { settings, settingsFile };
}

// opts.prereqs=false: pula node/git/python (checados uma vez por comando, na 1ª conta).
export async function validate(io, flags, rep, target, { prereqs: checkPrereqs = true } = {}) {
  const problems = [];
  let manifest;
  try {
    manifest = loadManifest(io.kitRoot);
  } catch (e) {
    throw new AbortError(e.message);
  }
  rep.addNames(manifest.envVars.map((v) => v.name));
  const prereqs = manifest.prereqs ?? {};
  if (checkPrereqs) {
    for (const [name, spec] of [['node', prereqs.node], ['git', prereqs.git]]) {
      const r = await checkPrereq(io.runner, name, spec);
      if (r.ok) rep.ok('prereq', name, r.detail);
      else problems.push(`prereq ${name}: ${r.detail}`);
    }
    let py = await checkPrereq(io.runner, 'python', prereqs.python);
    if (!py.ok && py.missing) py = await checkPrereq(io.runner, 'python3', prereqs.python);
    if (py.ok) rep.ok('prereq', 'python', py.detail);
    else rep.warn('prereq', 'python', `${py.detail} (opcional)`);
  }

  if (target.explicit && !looksLikeConfigDir(target.dir)) {
    throw new AbortError(`${rep.clean(target.dir)} não parece pasta de config do Claude Code; inicialize com CLAUDE_CONFIG_DIR=${rep.clean(target.dir)} claude e /login`);
  }
  let loaded = { settings: undefined, settingsFile: path.join(target.dir, 'settings.json') };
  try {
    loaded = loadSettings(target);
    if (fs.existsSync(target.claudeJson)) readJsonPreserving(target.claudeJson);
  } catch (e) {
    if (e instanceof InvalidJsonError) problems.push(e.message);
    else throw e;
  }
  if (problems.length) throw new AbortError(problems.join('\n'));
  const fragment = JSON.parse(fs.readFileSync(path.join(io.kitRoot, 'home', 'settings.fragment.json'), 'utf8'));
  return { manifest, settings: loaded.settings, settingsFile: loaded.settingsFile, fragment };
}

export function applyHome(ctx) {
  const { io, flags, rep } = ctx;
  const r = syncHome(io.kitRoot, ctx.target.dir, { dryRun: flags.dryRun });
  for (const rel of r.copied) flags.dryRun ? rep.warn('copy', rel, 'dry-run') : rep.ok('copy', rel);
  if (r.unchanged.length) rep.ok('home', `${r.unchanged.length} arquivo(s)`, 'inalterado(s)');
  for (const c of r.conflicts) {
    (flags.dryRun ? rep.warn : rep.fail)('conflict', c.file, 'difere do kit; arquivo mantido');
    io.out(rep.clean(c.diff.split('\n').map((l) => `    ${l}`).join('\n')));
  }
  for (const f of r.failed) rep.fail('copy', f.file, f.reason);
  return r;
}

export function previewSettings(ctx) {
  const { manifest, settings, fragment } = ctx;
  return mergeSettings(settings.data, { fragment, legacyHooks: manifest.legacyHooks, kitVersion: manifest.kitVersion });
}

export function applySettings(ctx, merged = previewSettings(ctx)) {
  const { flags, rep, settings, settingsFile } = ctx;
  for (const k of merged.skipped) rep.warn('settings', k, 'mantido (valor do usuário preservado)');
  if (!merged.changed) { rep.ok('settings', 'settings.json', 'inalterado'); return merged; }
  if (flags.dryRun) { rep.warn('settings', 'settings.json', 'dry-run'); return merged; }
  const detail = merged.removedHooks.length ? `hooks legados removidos: ${merged.removedHooks.map((h) => h.id).join(',')}` : undefined;
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    writeJsonPreserving(settingsFile, merged.next, settings);
    rep.ok('settings', 'settings.json', detail);
  } catch (e) {
    rep.fail('settings', 'settings.json', e.message);
  }
  return merged;
}

export async function applyPluginsStep(ctx) {
  const { io, flags, rep, manifest, target } = ctx;
  const r = await applyPlugins(manifest, io.runner, {
    kitRoot: io.kitRoot, profile: flags.profile, env: io.env, dryRun: flags.dryRun, target: { ...target, childEnv: childEnvOf(io, target) },
  });
  for (const s of r.steps) rep.step(s, flags.dryRun);
  // Hooks legados e skills migradas já saíram (spec §5.3): sem o core, nada os substitui.
  if (!flags.dryRun && !r.coreActive) {
    rep.warn('core', 'deviakit-core@deviakit', 'não ativo: guards e skills do kit ficam inativos até rodar o install de novo');
  }
  return r;
}

// Raiz de plugins da conta: CLAUDE_CODE_PLUGIN_CACHE_DIR resolvido, senão realpath de <dir>/plugins.
export function pluginRootOf(target, env) {
  if (env?.CLAUDE_CODE_PLUGIN_CACHE_DIR) return path.resolve(env.CLAUDE_CODE_PLUGIN_CACHE_DIR);
  const p = path.join(target.dir, 'plugins');
  try { return fs.realpathSync.native(p); } catch { return p; }
}

// originBackup de cada item compartilhado: o já gravado (nesta conta ou em par ativo com o mesmo realPath);
// senão o backup desta execução. Assim o "original" não é trocado por backups posteriores ao install.
function resolveShared(prev, peerStates, items, backup) {
  const sameItem = (a) => (b) => b?.item === a.item && String(b?.realPath).toLowerCase() === String(a.realPath).toLowerCase();
  return items.map((it) => {
    const known = [prev, ...peerStates].flatMap((s) => s?.sharedItems ?? []).find((x) => sameItem(it)(x) && x.originBackup);
    const originBackup = known?.originBackup ?? backup ?? prev?.backupDir ?? null;
    return { ...it, ...(originBackup ? { originBackup } : {}) };
  });
}

export function persistState(ctx, { backup, plugins }) {
  const { io, flags, manifest } = ctx;
  const configDir = ctx.target?.dir ?? path.join(flags.home, '.claude');
  const prev = readState(configDir);
  const peers = ctx.peers ?? [];
  const allPeers = [...new Set([...(prev?.peers ?? []), ...peers])];
  const sharedRaw = ctx.target ? sharedItemsOf(ctx.target) : [];
  const sharedItems = resolveShared(prev, allPeers.map((p) => readState(p)).filter(Boolean), sharedRaw, backup);
  const next = mergeState(prev, {
    kitVersion: manifest.kitVersion, kitRoot: io.kitRoot, now: io.now(), backup,
    installed: plugins?.installed, marketplacesAdded: plugins?.marketplacesAdded,
    retired: plugins?.retired, mcpRemoved: plugins?.mcpRemoved,
    configDir, peers, sharedItems, pluginRoot: ctx.target ? pluginRootOf(ctx.target, io.env) : undefined,
  });
  writeState(configDir, next);
  for (const p of allPeers) updatePeers(p, [configDir]);
}

// ctx.report(fn): com várias contas, as linhas do backup saem depois do cabeçalho da conta (ver flushDeferred).
const emit = (ctx, fn) => (ctx.deferred ? ctx.deferred.push(fn) : fn());

export function makeBackup(ctx) {
  const { io, rep, manifest } = ctx;
  const dir = createBackup(ctx.target, {
    skills: manifest.skillsMigrated,
    now: io.now(),
    onWarn: (w) => emit(ctx, () => rep.warn('backup', w.file, w.reason)),
  });
  emit(ctx, () => rep.ok('backup', dir));
  return dir;
}

export function noBackupDryRun(ctx) {
  emit(ctx, () => ctx.rep.warn('backup', 'não criado', 'dry-run'));
}

// Caminho para exibição: sob o home vira ~/…; fora dele, o próprio caminho.
export function displayDir(dir, home) {
  const rel = path.relative(path.resolve(home), path.resolve(dir));
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return `~/${rel.split(path.sep).join('/')}`;
  return dir;
}

// Fase A (validar todas) → contextos por conta. Com 2+ contas, cada contexto leva deferred/peers.
export async function openAccounts(io, flags, rep, { requireState = false } = {}) {
  const ts = targets(flags, io.env);
  const multi = ts.length > 1;
  const ctxs = [];
  for (const [i, target] of ts.entries()) {
    if (requireState && !readState(target.dir)) {
      throw new AbortError(`sem install-state.json${multi ? ` em ${displayDir(target.dir, flags.home)}` : ''}: rode deviakit install primeiro`);
    }
    const v = await validate(io, flags, rep, target, { prereqs: i === 0 });
    ctxs.push({
      io, flags, rep, target, first: i === 0, ...v,
      peers: ts.filter((t) => t !== target).map((t) => t.dir),
      ...(multi ? { deferred: [], header: `conta: ${displayDir(target.dir, flags.home)}` } : {}),
    });
  }
  return ctxs;
}

// Início do bloco da conta (fase C): cabeçalho, linhas adiadas do backup e settings.json relido.
export function enterAccount(ctx) {
  if (ctx.header) ctx.io.out(ctx.rep.clean(ctx.header));
  for (const fn of ctx.deferred ?? []) fn();
  if (ctx.deferred) ctx.deferred.length = 0;
  Object.assign(ctx, loadSettings(ctx.target));
}

function makeConfirm(io, flags) {
  if (flags.yes) return () => true;
  if (!io.stdin?.isTTY) return () => false;
  return (tool, command) => new Promise((resolve) => {
    io.out(`Instalar ${tool.name} (${command})? [y/N]`);
    const rl = readline.createInterface({ input: io.stdin });
    rl.question('', (a) => { rl.close(); resolve(/^y(es)?$/i.test(a.trim())); });
  });
}

async function applyTools(ctx) {
  const { io, flags, rep, manifest } = ctx;
  const results = await checkTools(manifest, io.runner, { os: io.os });
  const confirm = makeConfirm(io, flags);
  for (const t of results) {
    if (t.skipped) continue;
    const label = t.version ? `${t.name} ${t.version}` : t.name;
    if (t.ok) { rep.ok('tool', label); continue; }
    if (t.optional) { rep.warn('tool', t.name, 'ausente (opcional)'); continue; }
    const why = t.expected ? `versão ${t.version ?? '?'} < ${t.expected}` : 'ausente';
    if (flags.dryRun) { rep.warn('tool', t.name, `${why}; dry-run`); continue; }
    if (flags.skipDeps) { rep.warn('tool', t.name, `${why}; --skip-deps`); continue; }
    const tool = manifest.tools.find((x) => x.name === t.name);
    const r = await installTool(tool, io.runner, { confirm, os: io.os });
    if (!r.ok) { rep.fail('tool-install', t.name, `${why}; ${r.reason}${t.installCmd ? ` (manual: ${t.installCmd})` : ''}`); continue; }
    rep.ok('tool-install', t.name);
    await refreshEnvPath(io, flags.home);
    const post = postInstallCommand(tool, io.os);
    if (!post) continue;
    const p = await runToolCommand(post, io.runner, io.os);
    if (p.ok) { rep.ok('tool-post-install', t.name, post); await refreshEnvPath(io, flags.home); }
    else rep.warn('tool-post-install', t.name, `${p.reason} (manual: ${post})`);
  }
}

// O runner real lê process.env (= io.env em produção): a próxima ferramenta já acha a recém-instalada no PATH.
async function refreshEnvPath(io, home) {
  const key = 'PATH' in io.env || !('Path' in io.env) ? 'PATH' : 'Path';
  io.env[key] = await refreshedPath(io.runner, { os: io.os, env: io.env, home });
}

function reportEnvVars(ctx) {
  const { io, rep, manifest } = ctx;
  for (const v of manifest.envVars) {
    if (io.env[v.name]) { rep.ok('env', v.name, 'definida'); continue; }
    const how = envHint(io.os, v.name);
    rep.warn('env', v.name, `ausente${v.usedBy ? `, usada por ${v.usedBy}` : ''}; defina com: ${how}`);
  }
}

// Doctor pós-install (somente leitura); falhas contam como ✗ do install. Dry-run: pula.
export async function runPostInstall(ctx) {
  const { io, flags, rep, manifest } = ctx;
  if (flags.dryRun) return;
  const { collect, formatText, hasFail } = await import('./doctor.mjs');
  // --skip-deps: ferramenta ausente já foi reportada como ⚠ pelo install; não vira ✗ de novo.
  const checks = (await collect(io, flags.home, manifest, undefined, ctx.target)).map((c) => (
    flags.skipDeps && c.status === 'fail' && c.id.startsWith('tool:') ? { ...c, status: 'warn' } : c));
  io.out('doctor:');
  formatText(checks).forEach((l) => io.out(`  ${l}`));
  if (hasFail(checks)) rep.state.failed += checks.filter((c) => c.status === 'fail').length;
}

export async function runCommand(name, argv, ioIn, body) {
  const io = makeIo(ioIn);
  let flags;
  try {
    flags = parseFlags(argv, body.spec);
    if (!flags.homeExplicit && ioIn?.home) flags.home = ioIn.home;
  } catch (e) {
    if (e instanceof UsageError) { io.err(`${e.message}\nuso: deviakit ${name} ${body.usage}`); return 2; }
    throw e;
  }
  const rep = makeReporter(io);
  try {
    await body.run({ io, flags, rep });
  } catch (e) {
    if (e instanceof UsageError) { io.err(`${rep.clean(e.message)}\nuso: deviakit ${name} ${body.usage}`); return 2; }
    io.err(rep.clean(`${name} abortado: ${e.message}`));
    return 1;
  }
  return rep.state.failed > 0 && !flags.dryRun ? 1 : 0;
}

export function main(argv, ioIn) {
  return runCommand('install', argv, ioIn, {
    usage: '[--dry-run] [--profile minimal|full] [--skip-deps] [--yes] [--home <dir>] [--config-dir <dir>]',
    spec: { bool: ['dry-run', 'skip-deps', 'yes'], value: ['profile', 'home'], multi: ['config-dir'] },
    async run({ io, flags, rep }) {
      const ctxs = await openAccounts(io, flags, rep);
      // Fase B: backup de todas as contas antes de aplicar qualquer uma.
      for (const ctx of ctxs) {
        if (flags.dryRun) noBackupDryRun(ctx);
        else ctx.backup = makeBackup(ctx);
      }
      // Fase C: ferramentas (da máquina) uma vez; depois cada conta por inteiro.
      try {
        await applyTools(ctxs[0]);
      } catch (e) {
        // O backup já existe: registra-o no estado de cada conta para o uninstall achá-lo.
        if (!flags.dryRun) for (const ctx of ctxs) persistState(ctx, { backup: ctx.backup });
        throw e;
      }
      for (const ctx of ctxs) {
        let plugins;
        enterAccount(ctx);
        try {
          applyHome(ctx);
          applySettings(ctx);
          plugins = await applyPluginsStep(ctx);
          if (ctx.first) reportEnvVars(ctx);
          await runPostInstall(ctx);
        } finally {
          if (!flags.dryRun) persistState(ctx, { backup: ctx.backup, plugins });
        }
      }
      io.out(`${rep.state.failed ? '✗' : '✓'} install ${flags.dryRun ? '(dry-run) ' : ''}concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
