// Worker do aviso de atualização (disparado destacado pelo H6): consulta o origin e grava o cache.
// Uso: node update-check-worker.mjs <configDir>. Silencioso; erro não tem para onde ir.
import { runWorker } from './lib/update-check.mjs';

const configDir = process.argv[2];
if (configDir) {
  try { await runWorker(configDir); } catch { /* fail-open: a próxima sessão tenta de novo */ }
}
