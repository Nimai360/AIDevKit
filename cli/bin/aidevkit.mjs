#!/usr/bin/env node
const COMMANDS = ['metrics', 'install', 'sync', 'uninstall', 'doctor', 'init', 'dossier', 'index', 'route', 'impl', 'flow', 'impact', 'docs-ingest', 'tests-for', 'mcp', 'update'];
// Comandos planejados: nome → fase que os entrega (a fase remove daqui ao implementar).
const RESERVED = {};
const [cmd, ...rest] = process.argv.slice(2);
if (cmd && Object.hasOwn(RESERVED, cmd)) {
  console.error(`${cmd} planejado para a ${RESERVED[cmd]}`);
  process.exit(2);
}
if (!cmd || !COMMANDS.includes(cmd)) {
  console.error(`Comando desconhecido${cmd ? `: ${cmd}` : ''}. Disponíveis: ${COMMANDS.join(', ')}`);
  process.exit(2);
}
const m = await import(`../src/${cmd}.mjs`);
process.exitCode = await m.main(rest);
