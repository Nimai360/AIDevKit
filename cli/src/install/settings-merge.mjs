// Merge estruturado de settings.json (spec §5.4). Puro: não toca em disco.

// $HOME/${HOME} são case-sensitive (shell); %USERPROFILE% não.
const HOME_RE = /\$\{HOME\}|\$HOME(?![A-Za-z0-9_])/g;
const USERPROFILE_RE = /%USERPROFILE%/gi;

// Colapsa espaços, tira aspas, unifica HOME -> ~ e \ -> /.
export function normalizeCommand(cmd) {
  return String(cmd)
    .replace(/["']/g, '')
    .replace(HOME_RE, '~')
    .replace(USERPROFILE_RE, '~')
    .replace(/[\\]/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

// Chaves "macias": o usuario pode ter a sua; so sobrescreve se ausente ou se ja for do kit.
// "Do kit" inclui o valor anterior (node "$HOME/.claude/statusline/statusline.mjs"): contem KIT_STATUSLINE e é
// trocado pelo atual do fragmento (${CLAUDE_CONFIG_DIR:-$HOME/.claude}); comando sem esse trecho é do usuário.
const KIT_STATUSLINE = 'statusline/statusline.mjs';
const SOFT_KEYS = {
  statusLine: (cur) => cur === undefined
    || (typeof cur?.command === 'string' && normalizeCommand(cur.command).includes(KIT_STATUSLINE)),
  outputStyle: (cur, mine) => cur === undefined || cur === mine,
};

const clone = (v) => structuredClone(v);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function mergeSettings(current, { fragment = {}, legacyHooks = [], kitVersion } = {}) {
  if (typeof kitVersion !== 'string' || kitVersion === '') throw new Error('kitVersion deve ser string não vazia');
  for (const reserved of ['hooks', '_aidevkit']) {
    if (Object.hasOwn(fragment, reserved)) throw new Error(`fragment não pode conter "${reserved}"`);
  }
  const next = clone(current);
  const removedHooks = [];
  const skipped = [];
  const owned = [];

  const legacyByKey = new Map();
  for (const l of legacyHooks) {
    legacyByKey.set(`${l.event}\u0000${l.matcher ?? ''}\u0000${normalizeCommand(l.command)}`, l);
  }

  if (next.hooks && typeof next.hooks === 'object') {
    for (const event of Object.keys(next.hooks)) {
      const groups = next.hooks[event];
      if (!Array.isArray(groups)) continue;
      let touched = false;
      const kept = [];
      for (const group of groups) {
        if (!group || !Array.isArray(group.hooks)) { kept.push(group); continue; }
        const before = group.hooks.length;
        const keptHooks = group.hooks.filter((h) => {
          if (!h || typeof h.command !== 'string') return true;
          const hit = legacyByKey.get(`${event}\u0000${group.matcher ?? ''}\u0000${normalizeCommand(h.command)}`);
          if (!hit) return true;
          removedHooks.push({ id: hit.id, event, matcher: group.matcher });
          return false;
        });
        if (keptHooks.length === before) { kept.push(group); continue; }
        touched = true;
        if (keptHooks.length > 0) kept.push({ ...group, hooks: keptHooks });
      }
      if (!touched) continue;
      if (kept.length > 0) next.hooks[event] = kept;
      else delete next.hooks[event];
    }
  }

  for (const [k, v] of Object.entries(fragment)) {
    if (Object.hasOwn(SOFT_KEYS, k) && !SOFT_KEYS[k](current[k], v)) { skipped.push(k); continue; }
    next[k] = clone(v);
    owned.push(k);
  }
  next._aidevkit = { version: kitVersion, owned };

  return { next, removedHooks, skipped, changed: !sameJson(current, next) };
}
