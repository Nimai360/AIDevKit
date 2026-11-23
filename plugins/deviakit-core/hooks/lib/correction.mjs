// Detecção de correção do usuário: substring sem diferenciar maiúsculas.
// Fonte única para o H11 (lesson-nudge) e o `deviakit metrics` (FR-013).
export function matchesCorrection(text, patterns) {
  if (typeof text !== 'string' || !Array.isArray(patterns) || patterns.length === 0) return false;
  const t = text.toLowerCase();
  return patterns.some((p) => typeof p === 'string' && p.length > 0 && t.includes(p.toLowerCase()));
}
