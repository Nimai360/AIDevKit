import fs from 'node:fs';
import path from 'node:path';

export const id = 'suggest';
export const order = 80;

// Só texto (Outcomes ok); nunca executa comando.
export async function run(ctx) {
  const lines = [
    'peça à IA: "preparar projeto para IA" (skill context-bootstrap gera CLAUDE.md por módulo e memórias flow-*)',
    'inicie uma feature com /dk-dossier <nome> (dossiê de estado vivo, reinjetado após /clear)',
  ];
  if (fs.existsSync(path.join(ctx.kitRoot, 'plugins', 'aidevkit-core', 'skills', 'architecture-rules'))) {
    lines.push('skill architecture-rules disponível: defina as fronteiras de módulos do projeto');
  }
  for (const s of ctx.suggestions ?? []) if (!lines.includes(s)) lines.push(s);
  return lines.map((target) => ({ level: 'ok', action: 'sugestão', target }));
}
