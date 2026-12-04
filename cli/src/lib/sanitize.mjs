const SECRET_NAME = /KEY|TOKEN|SECRET|PASS|CRED/i;

// Valores de env sensíveis (por nome) ou declarados (extraNames) nunca saem na saída.
export function makeSanitizer(env, extraNames = []) {
  const names = new Set(extraNames);
  const clean = (text) => {
    let t = String(text ?? '');
    for (const [k, v] of Object.entries(env ?? {})) {
      if (typeof v === 'string' && v.length >= 3 && (SECRET_NAME.test(k) || names.has(k))) t = t.split(v).join('***');
    }
    return t;
  };
  return { clean, addNames: (n) => n.forEach((x) => names.add(x)) };
}
