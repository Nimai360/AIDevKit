import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fail = (path, msg = 'obrigatório') => {
  throw new Error(`manifest inválido: ${path} ${msg}`);
};
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isArr = Array.isArray;

export function loadManifest(kitRoot) {
  const file = join(kitRoot, 'deviakit.manifest.json');
  let m;
  try {
    m = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`manifest ilegível (${file}): ${e.message}`);
  }
  if (!isStr(m.kitVersion)) fail('kitVersion');
  if (typeof m.prereqs !== 'object' || m.prereqs === null) fail('prereqs');
  if (!isArr(m.tools)) fail('tools');
  m.tools.forEach((t, i) => {
    if (!isStr(t.name)) fail(`tools[${i}].name`);
    if (!isStr(t.check)) fail(`tools[${i}].check`);
    if (!('install' in t)) fail(`tools[${i}].install`);
    if (t.install !== null && typeof t.install !== 'object') fail(`tools[${i}].install`, 'deve ser objeto ou null');
    if (!('pin' in t)) fail(`tools[${i}].pin`);
    if (t.pin !== null && !(typeof t.pin === 'string' && /^\d+\.\d+\.\d+/.test(t.pin))) fail(`tools[${i}].pin`, 'deve ser null ou versão x.y.z');
  });
  for (const key of ['marketplaces', 'plugins', 'retire', 'envVars', 'skillsMigrated', 'legacyHooks']) {
    if (!isArr(m[key])) fail(key);
  }
  m.marketplaces.forEach((x, i) => {
    if (!isStr(x.name)) fail(`marketplaces[${i}].name`);
    if (!isStr(x.source)) fail(`marketplaces[${i}].source`);
  });
  m.plugins.forEach((x, i) => { if (!isStr(x.id)) fail(`plugins[${i}].id`); });
  m.legacyHooks.forEach((x, i) => {
    for (const k of ['id', 'event', 'matcher', 'command']) if (!isStr(x[k])) fail(`legacyHooks[${i}].${k}`);
  });
  return m;
}
