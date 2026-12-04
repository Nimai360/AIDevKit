// `aidevkit update`: leva o clone do kit à versão mais nova e reaplica o install.
// Clone em tag (instalação do README): checkout da maior tag vX.Y.Z do origin.
// Clone num branch (acompanha main): pull --ff-only.
// O install roda num processo novo: este já carregou os módulos da versão antiga.
import fs from 'node:fs';
import path from 'node:path';
import { runCommand, AbortError } from './install.mjs';
import { latestTag, cmpVersion } from '../../plugins/aidevkit-core/hooks/lib/update-check.mjs';

const GIT_TIMEOUT_MS = 120000;
const INSTALL_TIMEOUT_MS = 30 * 60000;

function kitVersion(kitRoot) {
  try {
    return JSON.parse(fs.readFileSync(path.join(kitRoot, 'aidevkit.manifest.json'), 'utf8')).kitVersion ?? null;
  } catch {
    return null;
  }
}

// Flags repassadas ao install; --profile só quando veio na linha (senão o install decide).
function installArgs(argv, flags) {
  const a = ['--yes'];
  if (argv.includes('--profile')) a.push('--profile', flags.profile);
  if (flags.skipDeps) a.push('--skip-deps');
  if (flags.homeExplicit) a.push('--home', flags.home);
  for (const d of flags.configDirs ?? []) a.push('--config-dir', d);
  return a;
}

const print = (sink, text) => { for (const l of String(text ?? '').split(/\r?\n/)) if (l) sink(l); };

export function main(argv, ioIn) {
  return runCommand('update', argv, ioIn, {
    usage: '[--check] [--dry-run] [--profile minimal|full] [--skip-deps] [--home <dir>] [--config-dir <dir>]',
    spec: { bool: ['check', 'dry-run', 'skip-deps'], value: ['profile', 'home'], multi: ['config-dir'] },
    async run({ io, flags }) {
      const kit = io.kitRoot;
      const git = async (args, what = args[0]) => {
        const r = await io.runner.run('git', ['-C', kit, ...args], { timeoutMs: GIT_TIMEOUT_MS, env: { ...io.env, GIT_TERMINAL_PROMPT: '0' } });
        if (r.notFound) throw new AbortError('git não encontrado');
        return { ...r, fail: () => new AbortError(`git ${what} falhou: ${(r.stderr || r.stdout).trim() || `código ${r.code}`}`) };
      };

      const status = await git(['status', '--porcelain']);
      if (status.code !== 0) throw status.fail();
      if (status.stdout.trim()) throw new AbortError(`o clone do kit (${kit}) tem alterações locais; faça commit/stash e rode de novo`);

      const fetch = await git(['fetch', '--tags', '--quiet', 'origin'], 'fetch');
      if (fetch.code !== 0) throw fetch.fail();

      const current = kitVersion(kit) ?? '?';
      const branch = await git(['symbolic-ref', '-q', '--short', 'HEAD']);
      let step;
      if (branch.code === 0) {
        const name = branch.stdout.trim();
        const behind = await git(['rev-list', '--count', 'HEAD..@{u}'], 'rev-list');
        if (behind.code !== 0) throw new AbortError(`branch ${name} sem upstream: faça checkout de uma tag (git checkout vX.Y.Z) ou configure o upstream`);
        const n = Number(behind.stdout.trim());
        if (!n) { io.out(`✓ ${name} já está em dia (${current})`); return; }
        if (flags.check) { io.out(`${name}: ${n} commit(s) novo(s) no origin (atual ${current})`); return; }
        io.out(`atualizando: ${name} +${n} commit(s) (atual ${current})`);
        step = ['pull', '--ff-only', '--quiet'];
      } else {
        const latest = latestTag((await git(['tag', '-l', 'v*'])).stdout);
        if (!latest || (current !== '?' && cmpVersion(latest.version, current) <= 0)) {
          io.out(`✓ já está na versão mais nova (${current})`);
          return;
        }
        if (flags.check) { io.out(`${latest.tag} disponível (atual ${current})`); return; }
        io.out(`atualizando: ${current} → ${latest.tag}`);
        step = ['checkout', '--quiet', latest.tag];
      }

      const cli = path.join(kit, 'cli', 'bin', 'aidevkit.mjs');
      const install = ['install', ...installArgs(argv, flags)];
      if (flags.dryRun) {
        io.out(`(dry-run) git ${step.join(' ')}`);
        io.out(`(dry-run) aidevkit ${install.join(' ')}`);
        return;
      }
      const moved = await git(step);
      if (moved.code !== 0) throw moved.fail();

      const node = (args) => io.runner.run(process.execPath, [cli, ...args], { timeoutMs: INSTALL_TIMEOUT_MS, env: io.env });
      const inst = await node(install);
      print(io.out, inst.stdout);
      if (inst.code !== 0) {
        print(io.err, inst.stderr);
        throw new AbortError(`install falhou (código ${inst.code}); o clone já está na versão nova: rode \`aidevkit install\` de novo`);
      }
      const doc = await node(['doctor']);
      print(io.out, doc.stdout);
      if (doc.code !== 0) io.err('doctor apontou pendências (acima); a atualização foi aplicada');
      io.out(`✓ kit atualizado para ${kitVersion(kit) ?? '?'}. Rode \`aidevkit init\` em cada projeto para ativar plugins e linguagens novos.`);
    },
  });
}
