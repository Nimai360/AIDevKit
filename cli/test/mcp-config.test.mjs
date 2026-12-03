import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const PLUGINS = path.join(KIT, 'plugins');
const SECRET = /sk-|postgres:\/\/|mysql:\/\/|Bearer /;
const ENV_REF = /^\$\{[A-Za-z0-9_]+(:-[^}]*)?\}$/;
const PINNED = /@\d+\.\d+\.\d+$/;

// Invariantes 1-5 de contracts/mcp-servers.md. Devolve a lista de erros (vazia = válido).
export function validateMcpConfig(json, where = '.mcp.json') {
  const errors = [];
  if (typeof json?.mcpServers !== 'object' || json.mcpServers === null || Array.isArray(json.mcpServers)) {
    return [`${where}: mcpServers deve ser objeto`];
  }
  for (const [name, s] of Object.entries(json.mcpServers)) {
    const at = `${where}: ${name}`;
    if ('url' in s) {
      if (!['http', 'sse', 'ws'].includes(s.type)) errors.push(`${at}: entrada com url exige type http|sse|ws`);
    } else if (typeof s.command !== 'string') {
      errors.push(`${at}: entrada sem url exige command`);
    }
    if (s.command === 'npx') {
      const args = s.args ?? [];
      const pkgAt = args.findIndex((a) => !a.startsWith('-'));
      if (pkgAt < 0) errors.push(`${at}: npx sem pacote`);
      else {
        if (!args.slice(0, pkgAt).includes('-y')) errors.push(`${at}: -y antes do pacote`);
        if (!PINNED.test(args[pkgAt])) errors.push(`${at}: versão fixada @x.y.z ausente em ${args[pkgAt]}`);
      }
    }
    for (const [k, v] of Object.entries(s.env ?? {})) {
      if (typeof v !== 'string' || !ENV_REF.test(v)) errors.push(`${at}: env ${k} deve ser \${VAR} ou \${VAR:-default}`);
    }
  }
  if (SECRET.test(JSON.stringify(json))) errors.push(`${where}: contém segredo ou DSN literal`);
  return errors;
}

const readMcp = (plugin) => JSON.parse(fs.readFileSync(path.join(PLUGINS, plugin, '.mcp.json'), 'utf8'));

test('core declara llm-bridge e context7', () => {
  const { mcpServers } = readMcp('deviakit-core');
  assert.ok(mcpServers['llm-bridge']);
  assert.deepEqual(mcpServers.context7, {
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp@4.7.3'],
    env: { CONTEXT7_API_KEY: '${CONTEXT7_API_KEY:-}' },
  });
});

test('invariantes valem para todo plugins/*/.mcp.json', () => {
  const files = fs.readdirSync(PLUGINS).filter((d) => fs.existsSync(path.join(PLUGINS, d, '.mcp.json')));
  assert.ok(files.includes('deviakit-core'));
  for (const d of files) assert.deepEqual(validateMcpConfig(readMcp(d), `${d}/.mcp.json`), []);
});

test('teste detecta violação (não é vácuo)', () => {
  const e1 = validateMcpConfig({ mcpServers: { x: { command: 'npx', args: ['-y', 'pacote'] } } });
  assert.ok(e1.some((e) => e.includes('versão fixada')));
  assert.ok(validateMcpConfig({ mcpServers: { x: { url: 'https://a.example' } } }).some((e) => e.includes('type')));
  assert.ok(validateMcpConfig({ mcpServers: { x: { command: 'node', env: { A: 'literal' } } } }).some((e) => e.includes('env A')));
  assert.ok(validateMcpConfig({ mcpServers: { x: { command: 'node', args: ['postgres://u@h/d'] } } }).some((e) => e.includes('segredo')));
});

test('dotnet declara microsoft-learn http', () => {
  const { mcpServers } = readMcp('deviakit-dotnet');
  assert.deepEqual(mcpServers['microsoft-learn'], { type: 'http', url: 'https://learn.microsoft.com/api/mcp' });
});

// Invariante 6 de contracts/mcp-servers.md: parse mínimo dos blocos [[sources]]/[[tools]] do dbhub.toml.
export function validateDbhubToml(text) {
  const errors = [];
  const blocks = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const head = line.match(/^\[\[(\w+)\]\]$/);
    if (head) { cur = { kind: head[1], keys: {} }; blocks.push(cur); continue; }
    const kv = line.match(/^(\w+)\s*=\s*(.+)$/);
    if (kv && cur) cur.keys[kv[1]] = kv[2].trim();
  }
  const unq = (v) => v?.replace(/^"(.*)"$/, '$1');
  for (const b of blocks.filter((x) => x.kind === 'tools')) {
    const name = unq(b.keys.name);
    if (name === 'execute_sql' && b.keys.readonly !== 'true') errors.push('execute_sql sem readonly');
    if (['explain_sql', 'health_check'].includes(name)) errors.push(`ferramenta proibida: ${name}`);
    if ('statement' in b.keys) errors.push(`custom tool com statement: ${name}`);
  }
  const sources = blocks.filter((x) => x.kind === 'sources');
  if (sources.length === 0) errors.push('sem [[sources]]');
  for (const s of sources) if (s.keys.dsn !== '"${DEVIAKIT_DB_DSN}"') errors.push(`dsn deve ser "\${DEVIAKIT_DB_DSN}" (fonte ${unq(s.keys.id)})`);
  return errors;
}

const DB = path.join(PLUGINS, 'deviakit-db');
const DSN_LITERAL = /:\/\/[^$\s"]*@/;

test('db: .mcp.json', () => {
  const { mcpServers } = readMcp('deviakit-db');
  assert.deepEqual(mcpServers.dbhub, {
    command: 'npx',
    args: ['-y', '@bytebase/dbhub@2.1.0', '--config', '${CLAUDE_PLUGIN_ROOT}/dbhub.toml'],
    env: { DEVIAKIT_DB_DSN: '${DEVIAKIT_DB_DSN}' },
  });
});

test('db: toml somente leitura', () => {
  const text = fs.readFileSync(path.join(DB, 'dbhub.toml'), 'utf8');
  assert.deepEqual(validateDbhubToml(text), []);
  assert.match(text, /^\[\[tools\]\]\s*\nname = "execute_sql"\s*\nsource = "main"\s*\nreadonly = true/m);
});

test('db: sem DSN literal', () => {
  for (const f of ['dbhub.toml', '.mcp.json']) assert.doesNotMatch(fs.readFileSync(path.join(DB, f), 'utf8'), DSN_LITERAL, f);
});

test('marketplace lista deviakit-db', () => {
  const m = JSON.parse(fs.readFileSync(path.join(KIT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const p = m.plugins.find((x) => x.name === 'deviakit-db');
  assert.ok(p, 'deviakit-db ausente do marketplace');
  assert.ok(fs.existsSync(path.join(KIT, p.source)), p.source);
  const pj = JSON.parse(fs.readFileSync(path.join(KIT, p.source, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(pj.name, 'deviakit-db');
  assert.equal(pj.license, 'MIT');
});

test('manifest: deviakit-db opt-in', () => {
  const man = JSON.parse(fs.readFileSync(path.join(KIT, 'deviakit.manifest.json'), 'utf8'));
  const db = man.plugins.find((p) => p.id === 'deviakit-db@deviakit');
  assert.equal(db.default, false);
  assert.ok(!('enableWhen' in db));
});

test('teste do toml detecta violação (não é vácuo)', () => {
  const ok = '[[sources]]\nid = "main"\ndsn = "${DEVIAKIT_DB_DSN}"\n';
  assert.ok(validateDbhubToml(`${ok}[[tools]]\nname = "execute_sql"\nsource = "main"\n`).includes('execute_sql sem readonly'));
  assert.ok(validateDbhubToml(`${ok}[[tools]]\nname = "execute_sql"\nreadonly = false\n`).includes('execute_sql sem readonly'));
  assert.ok(validateDbhubToml(`${ok}[[tools]]\nname = "health_check"\n`).some((e) => e.includes('health_check')));
  assert.ok(validateDbhubToml(`${ok}[[tools]]\nname = "x"\nstatement = "DELETE FROM t"\n`).some((e) => e.includes('statement')));
  assert.ok(validateDbhubToml('[[sources]]\nid = "main"\ndsn = "postgres://u:p@h/d"\n').some((e) => e.includes('dsn')));
  assert.match('postgres://acme:s3cr3t@h/db', DSN_LITERAL);
  assert.doesNotMatch('${DEVIAKIT_DB_DSN}', DSN_LITERAL);
});
