import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// <dir>/aidevkit: pasta do kit dentro de uma pasta de config (conta) do Claude Code.
export function kitDir(configDir) {
  return path.join(configDir, 'aidevkit');
}

export function kitHome(home = os.homedir()) {
  return kitDir(path.join(home, '.claude'));
}

// Normaliza para comparação: "\" → "/", drive em minúscula, sem "/" final.
export function normPath(p) {
  let s = String(p).replace(/\\/g, '/');
  s = s.replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase() + ':');
  if (s.length > 1 && s.endsWith('/') && !/^[a-z]:\/$/.test(s)) s = s.replace(/\/+$/, '');
  return s;
}

// Forma canônica para EXECUTAR (argv, cwd, chave de grupo): no win32 o drive vai em maiúscula,
// como o Node resolve módulos; b:\ vs B:\ carregaria o mesmo pacote duas vezes. Fora do win32
// a caixa importa e nada muda. Difere de normPath, que é só para comparar.
export function canonPath(p, { platform = process.platform } = {}) {
  const s = String(p);
  return platform === 'win32' ? s.replace(/^([a-z]):/, (_, d) => d.toUpperCase() + ':') : s;
}

function expand(value, home) {
  const v = String(value);
  if (v === '~') return path.resolve(home);
  if (/^~[\\/]/.test(v)) return path.resolve(home, v.slice(2));
  return path.resolve(v);
}

function sameDir(a, b) {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

// Pasta de config da conta: flag > CLAUDE_CONFIG_DIR (se --home/AIDEVKIT_HOME não explícito) > <home>/.claude.
export function resolveConfigDir({ flag, env = process.env, home, homeExplicit = false } = {}) {
  const h = path.resolve(home ?? os.homedir());
  const fromEnv = !homeExplicit && env?.CLAUDE_CONFIG_DIR ? env.CLAUDE_CONFIG_DIR : '';
  const raw = flag ? flag : fromEnv;
  const dir = raw ? expand(raw, h) : path.join(h, '.claude');
  const explicit = !sameDir(dir, path.join(h, '.claude'));
  return { dir, home: h, explicit, claudeJson: explicit ? path.join(dir, '.claude.json') : path.join(h, '.claude.json'), kitHome: kitDir(dir) };
}

// Pasta de config da sessão (hooks e comandos de projeto).
export function sessionConfigDir(env = process.env) {
  if (env.AIDEVKIT_HOME) return path.join(env.AIDEVKIT_HOME, '.claude');
  if (env.CLAUDE_CONFIG_DIR) return env.CLAUDE_CONFIG_DIR;
  return path.join(os.homedir(), '.claude');
}

// `.claude.json` da conta (sem fallback: arquivo ausente não muda o caminho).
export function claudeJsonPath(target) {
  return target.explicit ? path.join(target.dir, '.claude.json') : path.join(target.home, '.claude.json');
}

// Env dos subprocessos `claude`: conta explícita define a variável; padrão não a leva.
export function claudeEnv(target, baseEnv = process.env) {
  const env = { ...baseEnv };
  if (target.explicit) env.CLAUDE_CONFIG_DIR = target.dir;
  else delete env.CLAUDE_CONFIG_DIR;
  return env;
}

// Parece pasta de config do Claude Code (credenciais, .claude.json ou plugins/), não pasta base de links.
export function looksLikeConfigDir(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  return ['.credentials.json', '.claude.json', 'plugins'].some((n) => fs.existsSync(path.join(dir, n)));
}
