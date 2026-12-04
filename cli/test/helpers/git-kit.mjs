// Clone de kit com origin = repositório bare local (sem rede), para testes de atualização.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

export function git(cwd, ...a) {
  const r = spawnSync('git', ['-c', `user.email=${'dev'}@${'acme.test'}`, '-c', 'user.name=Acme', '-C', cwd, ...a], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

// Cria origin bare + clone com um commit por tag (a tag aponta para o seu commit).
// files(tag) → { caminho: conteúdo } gravado no commit daquela tag.
export function kitWithOrigin(tags = ['v1.0.0', 'v1.1.0'], files = () => ({})) {
  const origin = tmp('acme-origin-');
  git(origin, 'init', '-q', '--bare');
  const kit = tmp('acme-kit-');
  git(kit, 'init', '-q', '-b', 'main');
  for (const t of tags) {
    fs.writeFileSync(path.join(kit, 'version.txt'), `${t}\n`);
    for (const [f, c] of Object.entries(files(t))) {
      fs.mkdirSync(path.dirname(path.join(kit, f)), { recursive: true });
      fs.writeFileSync(path.join(kit, f), c);
    }
    git(kit, 'add', '.');
    git(kit, 'commit', '-q', '-m', t);
    git(kit, 'tag', t);
  }
  git(kit, 'remote', 'add', 'origin', origin);
  git(kit, 'push', '-q', 'origin', 'main', '--tags');
  return { kit, origin };
}
