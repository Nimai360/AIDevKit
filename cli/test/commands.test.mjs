import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';test('commands phase4',()=>assert.ok(fs.existsSync('plugins/deviakit-core/commands/dk-dossier.md')));
