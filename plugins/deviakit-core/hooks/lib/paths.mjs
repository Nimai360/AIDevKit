import os from 'node:os';
import path from 'node:path';

export function kitHome(home = os.homedir()) {
  return path.join(home, '.claude', 'deviakit');
}

// Normaliza para comparação: "\" → "/", drive em minúscula, sem "/" final.
export function normPath(p) {
  let s = String(p).replace(/\\/g, '/');
  s = s.replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase() + ':');
  if (s.length > 1 && s.endsWith('/') && !/^[a-z]:\/$/.test(s)) s = s.replace(/\/+$/, '');
  return s;
}
