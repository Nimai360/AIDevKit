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
