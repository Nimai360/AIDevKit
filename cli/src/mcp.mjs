import fs from 'node:fs';
import path from 'node:path';
import { runCommand, makeIo, UsageError, AbortError, childEnvOf, displayDir } from './install.mjs';
import { readJsonPreserving } from './lib/fsx.mjs';
import { resolveConfigDir } from '../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { planMcpSync } from './mcp/sync.mjs';

const TIMEOUT_MS = 60000;
const MCP_FILE = 'claude.json.mcpServers.json';
const USAGE = 'sync --from <dir> --to <dir> [--to <dir>…] [--only <nome>] [--overwrite] [--dry-run] [--home <dir>]';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const keyOf = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

// `default` = conta padrão (<home>/.claude; o env CLAUDE_CONFIG_DIR não conta).
function account(value, flags, env) {
  if (value === 'default') return resolveConfigDir({ env: {}, home: flags.home });
  return resolveConfigDir({ flag: value, env, home: flags.home, homeExplicit: flags.homeExplicit });
}

// mcpServers de escopo user (topo do .claude.json); ausente/arquivo ausente = {}.
function readServers(target) {
  if (!fs.existsSync(target.claudeJson)) return { servers: {}, state: 'no-file' };
  const { data } = readJsonPreserving(target.claudeJson);
  const s = data && typeof data === 'object' ? data.mcpServers : undefined;
  if (s && typeof s === 'object' && !Array.isArray(s)) return { servers: s, state: 'present' };
  return { servers: {}, state: 'absent' };
}

// <to>/backups/mcp-sync-<stamp>[-n]/ com o mcpServers atual (ou marca no-file/absent). Prefixo não casa aidevkit-*.
function backupServers(target, { servers, state }, now) {
  const root = path.join(target.dir, 'backups');
  fs.mkdirSync(root, { recursive: true });
  const base = `mcp-sync-${stamp(now)}`;
  for (let n = 1; ; n++) {
    const dir = path.join(root, n === 1 ? base : `${base}-${n}`);
    try { fs.mkdirSync(dir); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    if (state === 'present') fs.writeFileSync(path.join(dir, MCP_FILE), JSON.stringify(servers));
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ createdAt: now.toISOString(), mcpServers: state }, null, 2) + '\n');
    return dir;
  }
}

const firstLine = (s) => String(s ?? '').trim().split(/\r?\n/)[0].slice(0, 200);

export async function main(argv, ioIn) {
  const [sub, ...rest] = argv;
  if (sub !== 'sync') {
    const io = makeIo(ioIn);
    io.err(`${sub ? `subcomando desconhecido: ${sub}\n` : ''}uso: aidevkit mcp ${USAGE}`);
    return 2;
  }
  return runCommand('mcp sync', rest, ioIn, {
    usage: USAGE.replace(/^sync /, ''),
    spec: { bool: ['dry-run', 'overwrite'], value: ['home', 'only'], multi: ['from', 'to'] },
    async run({ io, flags, rep }) {
      if (flags.froms.length !== 1) throw new UsageError('--from exige exatamente uma conta');
      if (!flags.tos.length) throw new UsageError('--to exige ao menos uma conta');
      const from = account(flags.froms[0], flags, io.env);
      const seen = new Set([keyOf(from.dir)]);
      const tos = [];
      for (const v of flags.tos) {
        const t = account(v, flags, io.env);
        if (keyOf(t.dir) === keyOf(from.dir)) throw new UsageError('--from e --to apontam para a mesma conta');
        if (seen.has(keyOf(t.dir))) continue;
        seen.add(keyOf(t.dir));
        tos.push(t);
      }
      if (!fs.existsSync(from.claudeJson)) throw new AbortError(`origem sem ${from.claudeJson}`);
      const src = readServers(from).servers;

      for (const to of tos) {
        const dest = readServers(to);
        const plan = planMcpSync(src, dest.servers, { overwrite: flags.overwrite, only: flags.only });
        const show = displayDir(to.dir, flags.home);
        for (const s of plan.secret) {
          for (const f of s.fields) rep.warn('mcp-secret', `${s.name}.${f}`, 'valor literal; troque por ${VAR}');
        }
        for (const n of plan.same) rep.ok('mcp', n, 'inalterado');
        for (const n of plan.conflict) rep.warn('mcp-conflict', n, 'difere no destino; use --overwrite');

        let backedUp = false;
        const run = (args) => io.runner.run('claude', args, { timeoutMs: TIMEOUT_MS, env: childEnvOf(io, to) });
        const write = async (action, name, overwrite) => {
          const json = JSON.stringify(src[name]);
          if (io.os === 'win32' && /[%\r\n]/.test(json)) return rep.warn('mcp-skip', name, 'JSON com % ou quebra de linha não passa pelo claude.cmd; adicione à mão');
          if (flags.dryRun) return rep.warn(action, name, 'dry-run');
          if (!backedUp) { backupServers(to, dest, io.now()); backedUp = true; }
          const steps = overwrite ? [['mcp', 'remove', name, '--scope', 'user']] : [];
          steps.push(['mcp', 'add-json', name, json, '--scope', 'user']);
          for (const args of steps) {
            const r = await run(args);
            if (r.notFound || r.code !== 0) {
              const why = r.notFound ? 'claude não encontrado' : r.timedOut ? 'timeout' : `código ${r.code}: ${firstLine(r.stderr)}`;
              return rep.fail(action, name, why);
            }
          }
          rep.ok(action, name, `→ ${show}`);
        };
        for (const n of plan.add) await write('mcp-add', n, false);
        for (const n of plan.update) await write('mcp-update', n, true);
      }
      io.out(`${rep.state.failed ? '✗' : '✓'} mcp sync ${flags.dryRun ? '(dry-run) ' : ''}concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
