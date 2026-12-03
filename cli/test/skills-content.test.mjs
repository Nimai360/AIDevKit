import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../plugins/deviakit-core/skills/", import.meta.url));
const load = (n) => {
  const p = join(root, n, "SKILL.md");
  assert.ok(existsSync(p), `${n}/SKILL.md ausente`);
  return readFileSync(p, "utf8").replace(/\r\n/g, "\n");
};
const allMatch = (text, res) => { for (const re of res) assert.match(text, re); };

test("skills-content: large-context-gemini", () => {
  allMatch(load("large-context-gemini"), [/ask_gemini/, /170k/, /503/, /pergunta fechada/i, /Codex/, /GEMINI_API_KEY/, /\bcontext\b/, /\bprompt\b/]);
});

test("skills-content: code-navigation", () => {
  const t = load("code-navigation");
  allMatch(t, [/find_symbol/, /find_referencing_symbols/, /find_implementations/, /graphify path/, /\[EXTRACTED\]/, /\[INFERRED\]/,
    /dispatches_to/, /graphify query/, /--budget/, /graphify update \./, /graphify install --project/, /--code-only/,
    /graphify hook install/, /GRAPH_REPORT\.md/, /Explore/, /Dockerfile/, /fora do ar/i]);
  assert.doesNotMatch(t, /DI não vira aresta/i);
});

test("skills-content: security-checklist", () => {
  allMatch(load("security-checklist"), [/IDOR/, /mass-assignment/i, /CSRF/, /XSS/, /SSRF/, /rate limit/i, /CSP/, /JWT/, /upload/i, /frontend/i]);
});

test("skills-content: performance-checklist", () => {
  allMatch(load("performance-checklist"), [/N\+1/, /EXPLAIN ANALYZE/, /pagina/i, /pool/i, /cache/i, /lazy/i, /me[çc]a antes|measure before/i]);
});

test("skills-content: web-ui-checklist", () => {
  allMatch(load("web-ui-checklist"), [/WCAG 2\.1 AA/, /skeleton/i, /noindex/, /canonical/, /sitemap\.xml/, /robots\.txt/, /JSON-LD/, /Open Graph/, /Core Web Vitals/, /\bH1\b/]);
});

test("skills-content: dotnet-gdrive-artifacts", () => {
  const t = load("dotnet-gdrive-artifacts");
  allMatch(t, [/--artifacts-path/, /apphost/i, /UnauthorizedAccessException/, /syncedPaths/, /guard-dotnet-gdrive|H12/, /\bobj\b/, /\bbin\b/]);
  assert.doesNotMatch(t, /Meu Drive|My Drive/);
});

test("skills-content: codex-collaboration", () => {
  const t = load("codex-collaboration");
  const i = t.indexOf("## Contrato de delegação");
  assert.ok(i >= 0, "heading ausente");
  const rest = t.slice(i + 3);
  const j = rest.search(/\n## /);
  const sec = j < 0 ? rest : rest.slice(0, j);
  allMatch(sec, [/MODE/, /FILES/, /DO_NOT_CHANGE/, /ACCEPT/, /VALIDATE/, /antes de delegar/i, /consultiv/i]);
  allMatch(t, [/no máximo (UMA|uma|1) vez/, /N[ÃA]O delegue/i]);
});
