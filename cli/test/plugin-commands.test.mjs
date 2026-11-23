import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { PRIVATE, loadDenylist } from "./helpers/privacy.mjs";

const pluginRoot = fileURLToPath(new URL("../../plugins/deviakit-core/", import.meta.url));
const COMMANDS = ["dk-lesson", "dk-metrics"];

function parse(name) {
  const text = readFileSync(join(pluginRoot, "commands", `${name}.md`), "utf8").replace(/\r\n/g, "\n");
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(m, `frontmatter ausente em ${name}`);
  return { fm: m[1], body: m[2], text };
}

test("dk-lesson: frontmatter e skill", () => {
  const { fm, body } = parse("dk-lesson");
  assert.match(fm, /^description:\s*\S/m);
  assert.match(fm, /^disable-model-invocation:\s*true\s*$/m);
  assert.ok(body.includes("lesson-loop"));
  assert.ok(body.includes("$ARGUMENTS"));
});

test("dk-metrics: chama o CLI do kit", () => {
  const { fm, body } = parse("dk-metrics");
  assert.ok(body.includes('${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" metrics $ARGUMENTS'));
  assert.match(fm, /^allowed-tools:\s*Bash\(node \*\)\s*$/m);
});

test("dk-metrics: caminho do CLI resolve no repo", () => {
  assert.ok(existsSync(resolve(pluginRoot, "../../cli/bin/deviakit.mjs")));
});

test("comandos: higiene", () => {
  const denylist = loadDenylist();
  for (const c of COMMANDS) {
    const { text } = parse(c);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, `${c}: ${label}`);
    for (const term of denylist) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), "termo da denylist local presente");
  }
});

test("plugin.json não declara commands", () => {
  const j = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(j.commands, undefined);
});
