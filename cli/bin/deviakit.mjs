#!/usr/bin/env node
const COMMANDS = ['metrics', 'install', 'sync', 'uninstall', 'doctor', 'init', 'dossier', 'docs-ingest'];
const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || !COMMANDS.includes(cmd)) {
  console.error(`Comando desconhecido${cmd ? `: ${cmd}` : ''}. Disponíveis: ${COMMANDS.join(', ')}`);
  process.exit(2);
}
const m = await import(`../src/${cmd}.mjs`);
process.exitCode = await m.main(rest);
