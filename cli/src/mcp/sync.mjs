import { isDeepStrictEqual } from 'node:util';

// Nome de chave com cara de segredo (FR-022) e referência ${VAR} (única forma aceita de valor).
const SECRET_NAME = /key|token|secret|passw|auth|bearer|cookie/i;
const REF = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;
const BEARER = /^Bearer\s+/i;

const isLiteral = (v) => typeof v === 'string' && v !== '' && !REF.test(v.replace(BEARER, ''));
const looksSecret = (name, v) => isLiteral(v) && (SECRET_NAME.test(name) || BEARER.test(v));

// Valores literais com cara de segredo em env, headers e args: [{ field }] (nunca o valor).
export function findInlineSecrets(def) {
  const out = [];
  for (const group of ['env', 'headers']) {
    for (const [k, v] of Object.entries(def?.[group] ?? {})) {
      if (looksSecret(k, v)) out.push({ field: `${group}.${k}` });
    }
  }
  const args = Array.isArray(def?.args) ? def.args : [];
  args.forEach((a, i) => {
    if (typeof a !== 'string') return;
    const eq = /^(--?[\w-]+)=(.*)$/.exec(a);
    if (eq) {
      if (looksSecret(eq[1], eq[2])) out.push({ field: `args[${i}]` });
      return;
    }
    if (/^--?[\w-]+$/.test(a) && SECRET_NAME.test(a)) {
      const next = args[i + 1];
      if (typeof next === 'string' && !next.startsWith('-') && isLiteral(next)) out.push({ field: `args[${i + 1}]` });
    } else if (BEARER.test(a) && isLiteral(a)) {
      out.push({ field: `args[${i}]` });
    }
  });
  return out;
}

// Plano puro: nomes por ação; secret = [{ name, fields }]. Servidor com segredo nunca entra em add/update.
export function planMcpSync(fromServers, toServers, { overwrite = false, only } = {}) {
  const plan = { add: [], update: [], same: [], conflict: [], secret: [] };
  for (const [name, def] of Object.entries(fromServers ?? {})) {
    if (only && name !== only) continue;
    const secrets = findInlineSecrets(def);
    if (secrets.length) {
      plan.secret.push({ name, fields: secrets.map((s) => s.field) });
    } else if (!Object.hasOwn(toServers ?? {}, name)) {
      plan.add.push(name);
    } else if (isDeepStrictEqual(def, toServers[name])) {
      plan.same.push(name);
    } else {
      (overwrite ? plan.update : plan.conflict).push(name);
    }
  }
  return plan;
}
