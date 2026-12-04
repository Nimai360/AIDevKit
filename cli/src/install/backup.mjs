import fs from 'node:fs';
import path from 'node:path';
import { readJsonPreserving, writeJsonPreserving, writeAtomic } from '../lib/fsx.mjs';

// Conta como { dir, claudeJson }; string = home legado (conta padrão: <home>/.claude e <home>/.claude.json).
export function asTarget(t) {
  if (typeof t !== 'string') return t;
  return { dir: path.join(t, '.claude'), home: t, explicit: false, claudeJson: path.join(t, '.claude.json') };
}

// Itens do kit cujo destino real (seguindo links, mesmo de ancestral existente) fica fora da pasta da conta:
// [{ item, realPath }]. São compartilhados com quem linka a mesma pasta base.
export function sharedItemsOf(targetIn) {
  const target = asTarget(targetIn);
  let dirReal;
  try { dirReal = fs.realpathSync.native(target.dir); } catch { return []; }
  const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const out = [];
  for (const rel of ITEMS) {
    let q = path.join(target.dir, rel);
    const rest = [];
    while (!fs.existsSync(q) && !isLink(q) && q !== target.dir) { rest.unshift(path.basename(q)); q = path.dirname(q); }
    let real;
    try { real = path.join(fs.realpathSync.native(q), ...rest); } catch { continue; }
    const r = path.relative(key(dirReal), key(real));
    if (r.startsWith('..') || path.isAbsolute(r)) out.push({ item: rel, realPath: real });
  }
  return out;
}

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

const ITEMS = ['CLAUDE.md', 'RTK.md', 'settings.json', 'output-styles', 'statusline', 'rules/aidevkit'];
const PREFIX = 'aidevkit-';
const PRE_PREFIX = 'pre-restore-';
const MCP_FILE = 'claude.json.mcpServers.json';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

// Desempate por nome: timestamp, depois sufixo numérico (-2, -3...; sem sufixo = 1). -10 > -9.
function sortKey(name) {
  const m = /^aidevkit-(\d{8}-\d{6})(?:-(\d+))?$/.exec(name);
  return m ? [m[1], Number(m[2] ?? 1)] : null;
}
const cmpKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);

const LINK_AS_CONTENT = 'link copiado como conteúdo: sem permissão para criar symlink';

// Node 20 no Windows entrega ao `filter` do cpSync o caminho no namespace `\\?\` (e `\\?\UNC\` para rede):
// o aviso mostra o caminho comum que o usuário reconhece.
export const plainPath = (p) => String(p).replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');

// Copia a árvore; links aninhados viram links com o alvo literal (sem seguir: ciclo não dá ELOOP).
// Sem permissão para criar symlink (EPERM/EACCES), aquele link é copiado pelo conteúdo e avisado.
// opts.symlink e opts.onWarn: injeção para teste e para o relatório; default real.
function copyTree(src, dst, { symlink = fs.symlinkSync, onWarn = () => {} } = {}) {
  const root = path.resolve(src);
  fs.cpSync(src, dst, {
    recursive: true,
    verbatimSymlinks: true,
    filter(from, to) {
      if (path.resolve(from) === root || !fs.lstatSync(from).isSymbolicLink()) return true;
      const isDir = fs.statSync(from, { throwIfNoEntry: false })?.isDirectory() ?? false;
      try {
        symlink(fs.readlinkSync(from), to, isDir ? 'dir' : 'file');
      } catch (e) {
        if (e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
        fs.cpSync(from, to, { recursive: true, dereference: true });
        onWarn({ file: plainPath(from), reason: LINK_AS_CONTENT });
      }
      return false;
    },
  });
}

function moveDir(src, dst, opts) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.renameSync(src, dst);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    copyTree(src, dst, opts);
    fs.rmSync(src, { recursive: true, force: true });
  }
}

function makeBackupDir(root, prefix, now) {
  fs.mkdirSync(root, { recursive: true });
  const base = `${prefix}${stamp(now)}`;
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

// Copia ITEMS + mcpServers para dir; devolve o manifest (já gravado, sem skills).
function snapshot(target, dir, now, cjData, opts) {
  const claude = target.dir;
  const manifest = {
    createdAt: now.toISOString(), existed: [], missing: [], mcpServers: 'no-file', skillsMoved: [],
  };
  try { fs.lstatSync(path.join(claude, 'rules')); manifest.rulesDirCreated = false; } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    manifest.rulesDirCreated = true;
  }
  for (const rel of ITEMS) {
    const src = path.join(claude, rel);
    if (fs.existsSync(src)) {
      // Item de topo que é symlink entra no backup pelo conteúdo do alvo; links aninhados ficam links.
      const real = fs.lstatSync(src).isSymbolicLink() ? fs.realpathSync.native(src) : src;
      copyTree(real, path.join(dir, 'files', rel), opts);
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
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

// Nome de skill é um único segmento: sem separador, sem '.'/'..' (não escapa de skills/).
const validSkill = (s) => typeof s === 'string' && s !== '' && s !== '.' && s !== '..' && !/[\\/]/.test(s);

export function createBackup(targetIn, { skills = [], now = new Date(), ...opts } = {}) {
  for (const s of skills) {
    if (!validSkill(s)) throw new Error(`nome de skill inválido: ${s}`);
  }
  const target = asTarget(targetIn);
  const claude = target.dir;
  const cj = target.claudeJson;
  // Valida .claude.json antes de criar qualquer coisa: JSON inválido aborta sem efeito colateral.
  const cjData = fs.existsSync(cj) ? readJsonPreserving(cj).data : undefined;

  const dir = makeBackupDir(path.join(claude, 'backups'), PREFIX, now);
  const manifest = snapshot(target, dir, now, cjData, opts);
  for (const s of skills) {
    const src = path.join(claude, 'skills', s);
    if (!fs.existsSync(src)) continue;
    moveDir(src, path.join(dir, 'skills', s), opts);
    manifest.skillsMoved.push(s);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'); // crash no meio não perde o rastro
  }
  return dir;
}

function readManifest(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`manifest ilegível: ${file}: ${e.message}`);
  }
}

// Backups do kit (nunca pre-restore-*), ordenados por createdAt ISO, desempate por nome.
// Manifest ilegível: backup pulado e anotado em corrupt ({ file, reason }).
function listBackups(targetIn, corrupt = []) {
  const root = path.join(asTarget(targetIn).dir, 'backups');
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root)) {
    if (!sortKey(name)) continue;
    const mf = path.join(root, name, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    try {
      out.push({ name, dir: path.join(root, name), man: readManifest(mf) });
    } catch (e) {
      corrupt.push({ file: mf, reason: e.message });
    }
  }
  return out.sort((a, b) =>
    a.man.createdAt < b.man.createdAt ? -1 : a.man.createdAt > b.man.createdAt ? 1 : cmpKey(sortKey(a.name), sortKey(b.name)));
}

export function restoreLatest(target, opts) {
  const all = listBackups(target);
  return all.length ? restoreBackup(target, all.at(-1).dir, opts) : null;
}

// opts: { symlink, onWarn } — ver copyTree; skipItems: Set de itens a não tocar (compartilhados com par ativo);
// originFor(rel): backup de origem de um item compartilhado sem par ativo.
export function restoreBackup(targetIn, dir, opts = {}) {
  const target = asTarget(targetIn);
  const claude = target.dir;
  dir = path.resolve(dir);
  const man = readManifest(path.join(dir, 'manifest.json'));

  // 1) VALIDAÇÃO: tudo antes de tocar em qualquer coisa.
  // Manifest adulterado não pode apontar restore/remoção para fora de ~/.claude: só ITEMS e skills de um segmento.
  const badManifest = (file, what) => new Error(`manifest inválido: ${file}: ${what}`);
  const mfFile = path.join(dir, 'manifest.json');
  for (const key of ['existed', 'missing']) {
    for (const rel of man[key]) if (!ITEMS.includes(rel)) throw badManifest(mfFile, `${key} contém "${rel}" fora dos itens do kit`);
  }

  // Skills: união de dir e backups posteriores (createdAt >=), cada uma do backup mais antigo que a guarda.
  const skillSrc = new Map();
  const corrupt = [];
  const addSkills = (bdir, list) => {
    for (const s of list) {
      if (!validSkill(s)) throw badManifest(path.join(bdir, 'manifest.json'), `skillsMoved contém "${s}" inválido`);
      if (!skillSrc.has(s)) skillSrc.set(s, path.join(bdir, 'skills', s));
    }
  };
  for (const b of listBackups(target, corrupt)) {
    if (b.man.createdAt >= man.createdAt) addSkills(b.dir, b.man.skillsMoved);
  }
  addSkills(dir, man.skillsMoved);

  for (const rel of man.existed) {
    if (!fs.existsSync(path.join(dir, 'files', rel))) throw new Error(`backup corrompido: falta files/${rel} em ${dir}`);
  }
  let mcpValue;
  if (man.mcpServers === 'present') {
    const f = path.join(dir, MCP_FILE);
    try { mcpValue = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {
      throw new Error(`backup corrompido: ${f} ilegível: ${e.message}`);
    }
  }
  const cj = target.claudeJson;
  let cjState = null;
  if (man.mcpServers !== 'no-file' && fs.existsSync(cj)) {
    cjState = readJsonPreserving(cj); // lança InvalidJsonError
    if (cjState.data === null || typeof cjState.data !== 'object' || Array.isArray(cjState.data)) {
      throw new Error(`${cj} não é um objeto JSON`);
    }
  }

  // Plano por item: restaurar de um backup ou remover. Backup legado: rules/aidevkit fora de existed/missing
  // é pasta do kit, tratada como ausente.
  const missing = man.existed.includes('rules/aidevkit') || man.missing.includes('rules/aidevkit')
    ? man.missing : [...man.missing, 'rules/aidevkit'];
  const plan = new Map();
  for (const rel of man.existed) plan.set(rel, { op: 'restore', src: path.join(dir, 'files', rel) });
  for (const rel of missing) plan.set(rel, { op: 'remove' });
  // Item compartilhado sem par ativo: o "original" vem do backup de origem (originFor), não deste.
  for (const rel of ITEMS) {
    const od = opts.originFor?.(rel);
    if (!od || opts.skipItems?.has(rel)) continue;
    const origin = path.resolve(od);
    if (path.basename(path.dirname(origin)) !== 'backups' || !fs.existsSync(path.join(origin, 'manifest.json'))) {
      opts.onWarn?.({ file: origin, reason: `backup de origem de ${rel} ausente; usando o backup desta conta` });
      continue;
    }
    const om = readManifest(path.join(origin, 'manifest.json'));
    if (Array.isArray(om.existed) && om.existed.includes(rel)) {
      const src = path.join(origin, 'files', rel);
      if (!fs.existsSync(src)) throw new Error(`backup corrompido: falta files/${rel} em ${origin}`);
      plan.set(rel, { op: 'restore', src });
    } else if (Array.isArray(om.missing) && om.missing.includes(rel)) {
      plan.set(rel, { op: 'remove' });
    }
  }
  for (const rel of opts.skipItems ?? []) plan.delete(rel);

  // 2) snapshot do estado atual (rede de segurança)
  const preRestoreDir = makeBackupDir(path.join(claude, 'backups'), PRE_PREFIX, new Date());
  snapshot(target, preRestoreDir, new Date(), cjState ? cjState.data : undefined, opts);

  const restored = [];
  const failed = [];

  // 3) MUTAÇÃO
  for (const [rel, p] of plan) {
    if (p.op !== 'restore') continue;
    restoreItem(p.src, path.join(claude, rel), opts);
    restored.push(rel);
  }
  for (const [rel, p] of plan) {
    if (p.op !== 'remove') continue;
    const dst = path.join(claude, rel);
    if (fs.existsSync(dst)) {
      fs.rmSync(dst, { recursive: true, force: true });
      restored.push(rel);
    }
  }
  if (man.rulesDirCreated === true) {
    const rd = path.join(claude, 'rules');
    const l = fs.lstatSync(rd, { throwIfNoEntry: false });
    if (l && !l.isSymbolicLink() && l.isDirectory() && fs.readdirSync(rd).length === 0) {
      fs.rmdirSync(rd);
      restored.push('rules');
    }
  }

  if (man.mcpServers === 'present') {
    if (cjState) {
      writeJsonPreserving(cj, withKeyAt(cjState.data, 'mcpServers', mcpValue, man.mcpServersIndex), cjState);
    } else {
      writeJsonPreserving(cj, { mcpServers: mcpValue });
    }
    restored.push('mcpServers');
  } else if (man.mcpServers === 'absent' && cjState && Object.hasOwn(cjState.data, 'mcpServers')) {
    delete cjState.data.mcpServers;
    writeJsonPreserving(cj, cjState.data, cjState);
    restored.push('mcpServers');
  }

  for (const [s, src] of skillSrc) {
    const item = `skills/${s}`;
    const dst = path.join(claude, 'skills', s);
    // Marca gravada no backup após mover a skill de volta: só ela prova que dst veio deste backup.
    const mark = path.join(path.dirname(path.dirname(src)), 'restored-skills', s);
    try {
      if (!fs.existsSync(src) && fs.existsSync(dst) && fs.existsSync(mark)) {
        restored.push(item); // já movida de volta por um restore anterior
      } else if (!fs.existsSync(src)) {
        failed.push({ item, reason: `origem ${src} não existe; nada restaurado` });
      } else if (fs.existsSync(dst)) {
        failed.push({ item, reason: `${dst} já existe e não foi sobrescrito; o backup permanece em ${src}` });
      } else {
        moveDir(src, dst, opts);
        fs.mkdirSync(path.dirname(mark), { recursive: true });
        fs.writeFileSync(mark, `${dst}\n`);
        restored.push(item);
      }
    } catch (e) {
      failed.push({ item, reason: `falha ao mover ${src} para ${dst}: ${e.message}` });
    }
  }
  return { dir, restored, failed, preRestoreDir, corrupt };
}

// Symlink do usuário é preservado: arquivo é regravado através do link (writeAtomic segue o link,
// e o destino nunca fica ausente se a escrita falhar); diretório-link tem o conteúdo do ALVO
// trocado pelo do backup. Fora isso, destino de tipo diferente do backup é substituído.
function restoreItem(src, dst, opts) {
  let lst = null;
  try { lst = fs.lstatSync(dst); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let target = dst;
  if (lst?.isSymbolicLink()) {
    try { target = fs.realpathSync.native(dst); } catch { target = null; } // link quebrado
  }
  const tst = target ? fs.statSync(target, { throwIfNoEntry: false }) : null;
  if (fs.statSync(src).isDirectory()) {
    if (tst?.isDirectory() && target !== dst) {
      for (const e of fs.readdirSync(target)) fs.rmSync(path.join(target, e), { recursive: true, force: true });
      copyTree(src, target, opts);
      return;
    }
    fs.rmSync(dst, { recursive: true, force: true });
    copyTree(src, dst, opts);
    return;
  }
  if (!target || tst?.isDirectory()) {
    fs.rmSync(dst, { recursive: true, force: true });
    target = dst;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeAtomic(target, fs.readFileSync(src));
}

// Define key na posição original (idx), movendo-a se já existir noutra posição.
function withKeyAt(obj, key, value, idx) {
  const entries = Object.entries(obj).filter(([k]) => k !== key);
  const at = Number.isInteger(idx) ? Math.min(idx, entries.length) : entries.length;
  entries.splice(at, 0, [key, value]);
  return Object.fromEntries(entries);
}
