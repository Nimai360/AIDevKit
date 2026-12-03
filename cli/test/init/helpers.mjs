import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const REAL_KIT = fileURLToPath(new URL('../../../', import.meta.url));
const TEST_EMAIL = `dev@${'acme.test'}`;

export const tmpDir = (prefix = 'acme-init-') => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

export function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

export function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', `user.email=${TEST_EMAIL}`, '-c', 'user.name=Acme', '-C', cwd, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

// Projeto temporário. files: { 'caminho': 'conteúdo' }. git: repositório real com 1 commit.
export function makeProject({ dotnet = false, ts = false, git: useGit = false, files = {} } = {}) {
  const root = tmpDir();
  if (dotnet) write(path.join(root, 'Acme.sln'), '');
  if (ts) {
    write(path.join(root, 'web', 'package.json'), '{}\n');
    write(path.join(root, 'web', 'tsconfig.json'), '{}\n');
  }
  for (const [rel, content] of Object.entries(files)) write(path.join(root, rel), content);
  if (useGit) {
    git(root, 'init', '-q', '-b', 'main');
    if (!fs.readdirSync(root).some((n) => n !== '.git')) write(path.join(root, 'README.md'), 'Acme\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'init');
  }
  return root;
}

// sha256 de todos os arquivos exceto .git/; caminhos normalizados (/) e ordenados.
export function treeHash(dir) {
  const items = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) continue;
      if (e.isDirectory()) walk(full);
      else items.push([rel, fs.readFileSync(full)]);
    }
  };
  walk(dir);
  items.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const h = crypto.createHash('sha256');
  for (const [rel, buf] of items) {
    h.update(rel);
    h.update('\0');
    h.update(buf);
    h.update('\0');
  }
  return h.digest('hex');
}

// Runner falso com efeitos em disco: entrada = Result | (args, opts) => Result | { effect(args, opts), ...Result }.
export function effectRunner(table = {}) {
  const wrapped = {};
  for (const [k, v] of Object.entries(table)) {
    wrapped[k] = v && typeof v === 'object' && typeof v.effect === 'function'
      ? (args, opts) => { const { effect, ...result } = v; effect(args, opts); return result; }
      : v;
  }
  return fakeRunner(wrapped);
}

// kitRoot temporário com cópia do manifest e um diretório plugins/deviakit-<a> por adapter disponível.
export function fakeKit({ adapters = [] } = {}) {
  const kit = tmpDir('acme-kit-');
  fs.copyFileSync(path.join(REAL_KIT, 'deviakit.manifest.json'), path.join(kit, 'deviakit.manifest.json'));
  for (const a of adapters) write(path.join(kit, 'plugins', a, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: a }));
  return kit;
}
