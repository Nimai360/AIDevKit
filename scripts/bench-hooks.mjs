#!/usr/bin/env node
// Benchmark de latencia dos guards do plugin aidevkit-core (decisao D12: "1 processo Node").
//
// Uso:  node scripts/bench-hooks.mjs [--n 30] [--json]
//
// Variantes medidas (cada uma N vezes, wall-clock de spawnSync, 1 aquecimento descartado):
//   a  node -e 0                      piso: custo de subir o Node
//   b  <guard>                        cada guard real isolado, com payload de fixture
//   c  <guard> sem imports            o mesmo guard com os imports de ./lib/* trocados por stubs
//                                     (mede o peso dos imports; os stubs ficam em tmpdir)
//   d  dispatcher (prototipo)         um unico processo que importa TODOS os guards e despacha
//                                     pelo tool_name (arquivo temporario; nao existe no repo)
//
// Saida: p50 / p95 / max em ms por variante (tabela, ou JSON com --json).
// Nada e escrito no repo nem em ~/.claude: AIDEVKIT_HOME aponta para um tmpdir descartavel.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = path.join(ROOT, 'plugins', 'aidevkit-core', 'hooks');
const FIXTURES = path.join(HOOKS, 'fixtures');
const CWD = path.join(ROOT, 'cli', 'test', 'fixtures');

const GUARDS = ['guard-grep-symbol', 'guard-shell-grep', 'guard-read', 'guard-throwaway', 'guard-dotnet-gdrive'];

function parseArgs(argv) {
  const o = { n: 30, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--n') o.n = Number(argv[++i]);
    else if (argv[i] === '--json') o.json = true;
    else throw new Error(`argumento desconhecido: ${argv[i]}`);
  }
  if (!Number.isInteger(o.n) || o.n < 1) throw new Error('--n deve ser inteiro >= 1');
  return o;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// Payload tipico (caso que NAO bloqueia: e o que roda na imensa maioria das chamadas).
function payloads() {
  const shell = readJson(path.join(FIXTURES, 'shell-grep-cases.json'));
  const grep = readJson(path.join(FIXTURES, 'grep-symbol-cases.json'));
  const base = { hook_event_name: 'PreToolUse', cwd: CWD };
  return {
    'guard-grep-symbol': { ...base, tool_name: 'Grep', tool_input: grep.allow[0] },
    'guard-shell-grep': { ...base, tool_name: 'Bash', tool_input: { command: shell.allow[0] } },
    'guard-dotnet-gdrive': { ...base, tool_name: 'Bash', tool_input: { command: shell.allow[0] } },
    'guard-read': { ...base, tool_name: 'Read', tool_input: { file_path: path.join(ROOT, 'package.json') } },
    'guard-throwaway': { ...base, tool_name: 'Write', tool_input: { file_path: path.join(ROOT, 'docs', 'nota.md') } },
  };
}

function run(file, args, input, env) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [...args, file].filter(Boolean), { input, encoding: 'utf8', env });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms, ok: r.status === 0 };
}

function measure(label, file, args, input, env, n) {
  run(file, args, input, env); // aquecimento
  const times = [];
  let errors = 0;
  for (let i = 0; i < n; i++) {
    const r = run(file, args, input, env);
    times.push(r.ms);
    if (!r.ok) errors++;
  }
  times.sort((a, b) => a - b);
  const pick = (q) => times[Math.min(times.length - 1, Math.ceil(q * times.length) - 1)];
  return { label, n, p50: pick(0.5), p95: pick(0.95), max: times.at(-1), errors };
}

// (c) copia o guard com os imports de ./lib/* apontando para stubs vazios.
function makeNoImports(guard, dir) {
  const src = fs.readFileSync(path.join(HOOKS, `${guard}.mjs`), 'utf8');
  const libDir = path.join(dir, 'lib');
  fs.mkdirSync(libDir, { recursive: true });
  const out = src.replace(/import \{([^}]+)\} from '\.\/lib\/([\w-]+\.mjs)';/g, (_, names, mod) => {
    const list = names.split(',').map((s) => s.trim()).filter(Boolean);
    const body = list.map((n) => (n === 'runHook'
      ? 'export async function runHook() { for await (const _ of process.stdin) { /* drena */ } process.exit(0); }'
      : `export const ${n} = function () {};`)).join('\n');
    fs.writeFileSync(path.join(libDir, mod), body + '\n');
    return `import {${names}} from './lib/${mod}';`;
  });
  const file = path.join(dir, `${guard}.mjs`);
  fs.writeFileSync(file, out);
  return file;
}

// (d) guards convertidos em modulos (sem rodar runHook no import) + dispatcher unico.
function makeDispatcher(dir) {
  fs.cpSync(path.join(HOOKS, 'lib'), path.join(dir, 'lib'), { recursive: true });
  for (const g of GUARDS) {
    const src = fs.readFileSync(path.join(HOOKS, `${g}.mjs`), 'utf8')
      .replace('await runHook(', 'export const __h = [')
      .replace(/\}, \{ timeoutMs: 8000 \}\);\s*$/, '}, { timeoutMs: 8000 }];\n');
    fs.writeFileSync(path.join(dir, `${g}.mjs`), src);
  }
  const imports = GUARDS.map((g, i) => `import { __h as h${i} } from './${g}.mjs';`).join('\n');
  const code = `${imports}
import os from 'node:os';
import { loadConfig } from './lib/config.mjs';
const BY_TOOL = { Bash: [h1, h4], PowerShell: [h1, h4], Grep: [h0], Read: [h2], Write: [h3] };
let s = '';
process.stdin.setEncoding('utf8');
for await (const c of process.stdin) s += c;
try {
  const payload = JSON.parse(s);
  const home = process.env.AIDEVKIT_HOME || os.homedir();
  const { config } = loadConfig({ cwd: payload.cwd, home });
  for (const [, handler] of BY_TOOL[payload.tool_name] ?? []) {
    try {
      const d = await handler(payload, { config, home, cwd: payload.cwd });
      if (d && d.decision !== 'allow') { process.stdout.write(JSON.stringify(d)); break; }
    } catch { /* fail-open por guard */ }
  }
} catch { /* fail-open */ }
process.exit(0);
`;
  const file = path.join(dir, 'dispatch.mjs');
  fs.writeFileSync(file, code);
  return file;
}

function main() {
  const { n, json } = parseArgs(process.argv.slice(2));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-bench-'));
  const env = { ...process.env, AIDEVKIT_HOME: path.join(tmp, 'home') };
  fs.mkdirSync(env.AIDEVKIT_HOME, { recursive: true });
  const pl = payloads();
  const rows = [];
  try {
    rows.push(measure('a: node -e 0', '0', ['-e'], '', env, n));
    for (const g of GUARDS) rows.push(measure(`b: ${g}`, path.join(HOOKS, `${g}.mjs`), [], JSON.stringify(pl[g]), env, n));
    for (const g of GUARDS) {
      const dir = path.join(tmp, `noimp-${g}`);
      fs.mkdirSync(dir, { recursive: true });
      rows.push(measure(`c: ${g} sem imports`, makeNoImports(g, dir), [], JSON.stringify(pl[g]), env, n));
    }
    const dispDir = path.join(tmp, 'dispatch');
    fs.mkdirSync(dispDir, { recursive: true });
    const disp = makeDispatcher(dispDir);
    for (const [label, g] of [['Bash', 'guard-shell-grep'], ['Read', 'guard-read']]) {
      rows.push(measure(`d: dispatcher (${label})`, disp, [], JSON.stringify(pl[g]), env, n));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (json) {
    process.stdout.write(JSON.stringify({ node: process.version, platform: `${os.platform()} ${os.release()}`, n, rows }, null, 2) + '\n');
    return;
  }
  const f = (x) => x.toFixed(1).padStart(8);
  console.log(`node ${process.version} | ${os.platform()} ${os.release()} | N=${n}`);
  console.log(`${'variante'.padEnd(40)}${'p50'.padStart(8)}${'p95'.padStart(8)}${'max'.padStart(8)}  erros`);
  for (const r of rows) console.log(`${r.label.padEnd(40)}${f(r.p50)}${f(r.p95)}${f(r.max)}  ${r.errors}`);
}

main();
