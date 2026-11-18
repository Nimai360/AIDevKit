import fs from 'node:fs';
import path from 'node:path';
import { readJsonPreserving, writeJsonPreserving, writeAtomic } from '../lib/fsx.mjs';

const ITEMS = ['CLAUDE.md', 'RTK.md', 'settings.json', 'output-styles', 'statusline'];
const PREFIX = 'deviakit-';
const MCP_FILE = 'claude.json.mcpServers.json';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

// Ordem: timestamp, depois sufixo numérico (-2, -3...; sem sufixo = 1). Comparação numérica: -10 > -9.
function sortKey(name) {
  const m = /^deviakit-(\d{8}-\d{6})(?:-(\d+))?$/.exec(name);
  return m ? [m[1], Number(m[2] ?? 1)] : null;
}
const cmpKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);

function moveDir(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.renameSync(src, dst);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.cpSync(src, dst, { recursive: true });
    fs.rmSync(src, { recursive: true, force: true });
  }
}

function makeBackupDir(root, now) {
  fs.mkdirSync(root, { recursive: true });
  const base = `${PREFIX}${stamp(now)}`;
  for (let n = 1; ; n++) {
    const dir = path.join(root, n === 1 ? base : `${base}-${n}`);
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

export function createBackup(home, { skills = [], now = new Date() } = {}) {
  for (const s of skills) {
    if (!s || s === '.' || s === '..' || /[\\/]/.test(s)) throw new Error(`nome de skill inválido: ${s}`);
  }
  const claude = path.join(home, '.claude');
  const cj = path.join(home, '.claude.json');
  // Lê/valida .claude.json antes de criar qualquer coisa: JSON inválido aborta sem efeito colateral.
  const cjData = fs.existsSync(cj) ? readJsonPreserving(cj).data : undefined;

  const dir = makeBackupDir(path.join(claude, 'backups'), now);
  const manifest = {
    createdAt: now.toISOString(), existed: [], missing: [], mcpServers: 'no-file', skillsMoved: [],
  };
  const saveManifest = () => fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  for (const rel of ITEMS) {
    const src = path.join(claude, rel);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(dir, 'files', rel), { recursive: true });
      manifest.existed.push(rel);
    } else {
      manifest.missing.push(rel);
    }
  }

  if (cjData !== undefined) {
    if (cjData && typeof cjData === 'object' && Object.hasOwn(cjData, 'mcpServers')) {
      fs.writeFileSync(path.join(dir, MCP_FILE), JSON.stringify(cjData.mcpServers));
      manifest.mcpServers = 'present';
      manifest.mcpServersIndex = Object.keys(cjData).indexOf('mcpServers');
    } else {
      manifest.mcpServers = 'absent';
    }
  }
  saveManifest();

  for (const s of skills) {
    const src = path.join(claude, 'skills', s);
    if (!fs.existsSync(src)) continue;
    moveDir(src, path.join(dir, 'skills', s));
    manifest.skillsMoved.push(s);
    saveManifest(); // a cada move: crash no meio não perde o rastro
  }
  return dir;
}

export function restoreLatest(home) {
  const claude = path.join(home, '.claude');
  const root = path.join(claude, 'backups');
  if (!fs.existsSync(root)) return null;
  const names = fs.readdirSync(root)
    .filter((n) => sortKey(n) && fs.existsSync(path.join(root, n, 'manifest.json')))
    .sort((a, b) => cmpKey(sortKey(a), sortKey(b)));
  if (!names.length) return null;
  const dir = path.join(root, names.at(-1));
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

  // 1) validar tudo antes de tocar em qualquer coisa
  const cj = path.join(home, '.claude.json');
  let cjState = null;
  if (man.mcpServers !== 'no-file' && fs.existsSync(cj)) {
    cjState = readJsonPreserving(cj); // lança InvalidJsonError
    if (cjState.data === null || typeof cjState.data !== 'object' || Array.isArray(cjState.data)) {
      throw new Error(`${cj} não é um objeto JSON`);
    }
  }

  const restored = [];
  const failed = [];

  // 2) aplicar
  for (const rel of man.existed) {
    const dst = path.join(claude, rel);
    const src = path.join(dir, 'files', rel);
    fs.rmSync(dst, { recursive: true, force: true });
    if (fs.statSync(src).isDirectory()) {
      fs.cpSync(src, dst, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      writeAtomic(dst, fs.readFileSync(src));
    }
    restored.push(rel);
  }
  for (const rel of man.missing) {
    const dst = path.join(claude, rel);
    if (fs.existsSync(dst)) {
      fs.rmSync(dst, { recursive: true, force: true });
      restored.push(rel);
    }
  }

  if (man.mcpServers === 'present') {
    const value = JSON.parse(fs.readFileSync(path.join(dir, MCP_FILE), 'utf8'));
    if (cjState) {
      writeJsonPreserving(cj, withKeyAt(cjState.data, 'mcpServers', value, man.mcpServersIndex), cjState);
    } else {
      writeJsonPreserving(cj, { mcpServers: value });
    }
    restored.push('mcpServers');
  } else if (man.mcpServers === 'absent' && cjState && Object.hasOwn(cjState.data, 'mcpServers')) {
    delete cjState.data.mcpServers;
    writeJsonPreserving(cj, cjState.data, cjState);
    restored.push('mcpServers');
  }

  for (const s of man.skillsMoved) {
    const dst = path.join(claude, 'skills', s);
    if (fs.existsSync(dst)) {
      failed.push({ item: `skills/${s}`, reason: `${dst} já existe; cópia mantida em ${path.join(dir, 'skills', s)}` });
      continue;
    }
    moveDir(path.join(dir, 'skills', s), dst);
    restored.push(`skills/${s}`);
  }
  return { dir, restored, failed };
}

// Define key na posição original (idx), movendo-a se já existir noutra posição.
function withKeyAt(obj, key, value, idx) {
  const entries = Object.entries(obj).filter(([k]) => k !== key);
  const at = Number.isInteger(idx) ? Math.min(idx, entries.length) : entries.length;
  entries.splice(at, 0, [key, value]);
  return Object.fromEntries(entries);
}
