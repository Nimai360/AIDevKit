import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { homedir } from "node:os";

const root = fileURLToPath(new URL("../../plugins/deviakit-core/", import.meta.url));
const SKILLS = ["codex-collaboration", "codex-review-gate", "parallel-worktrees", "pentest-protection"];
const PRIVATE = [
  [/C:[\\/]+Users/i, "caminho de usuário Windows"],
  [/\/home\/[^\s/]+/, "caminho /home/<x>"],
  [/\/Users\/[^\s/]+/, "caminho /Users/<x>"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, "e-mail"],
  [/~\/\.claude\/skills\//, "referência a ~/.claude/skills/"],
  [/Ap[êe]ndice [CD]\b/, "apêndices de engajamento real removidos"],
];

// Denylist local opcional (fora do repo): um termo por linha.
let denylist = [];
try {
  denylist = readFileSync(join(homedir(), ".claude", "deviakit", "denylist.txt"), "utf8")
    .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
} catch {}

for (const s of SKILLS) {
  const path = join(root, "skills", s, "SKILL.md");
  test(`skill ${s}: frontmatter name e description`, () => {
    assert.ok(existsSync(path));
    const m = readFileSync(path, "utf8").replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---/);
    assert.ok(m, "frontmatter ausente");
    assert.ok(m[1].split(/\r?\n/).includes(`name: ${s}`));
    assert.match(m[1], /^description:\s*\S/m);
  });
  test(`skill ${s}: higiene (sem dados pessoais)`, () => {
    const text = readFileSync(path, "utf8");
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, label);
    for (const term of denylist) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), "termo da denylist local presente");
  });
}

for (const rel of ["mcp-servers/llm-bridge/server.mjs", ".mcp.json"]) {
  test(`higiene: ${rel}`, () => {
    const text = readFileSync(join(root, rel), "utf8");
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, label);
    for (const term of denylist) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), "termo da denylist local presente");
  });
}

test(".mcp.json declara llm-bridge (D5)", () => {
  const j = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8"));
  assert.deepEqual(j.mcpServers["llm-bridge"], {
    command: "node",
    args: ["${CLAUDE_PLUGIN_ROOT}/mcp-servers/llm-bridge/server.mjs"],
    env: { GEMINI_API_KEY: "${GEMINI_API_KEY}" },
  });
});

test("llm-bridge responde initialize sem GEMINI_API_KEY", async () => {
  const env = { ...process.env };
  delete env.GEMINI_API_KEY;
  const p = spawn(process.execPath, [join(root, "mcp-servers/llm-bridge/server.mjs")], { env, stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "";
  p.stderr.on("data", (d) => { stderr += d; });
  try {
    const line = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout 5s; stderr: ${stderr}`)), 5000);
      let buf = "";
      p.stdout.on("data", (d) => {
        buf += d;
        const i = buf.indexOf("\n");
        if (i >= 0) { clearTimeout(t); resolve(buf.slice(0, i)); }
      });
      p.on("error", reject);
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "t", version: "0" } } }) + "\n");
    });
    const msg = JSON.parse(line);
    assert.ok(msg.result.serverInfo, `sem serverInfo; stderr: ${stderr}`);
  } finally {
    p.kill();
  }
});

const NEW_SKILLS = [
  "large-context-gemini", "code-navigation", "security-checklist",
  "performance-checklist", "web-ui-checklist", "dotnet-gdrive-artifacts",
];
for (const s of NEW_SKILLS) {
  const path = join(root, "skills", s, "SKILL.md");
  const read = () => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  test(`new skill ${s}: frontmatter`, () => {
    assert.ok(existsSync(path), "SKILL.md ausente");
    const m = read().match(/^---\n([\s\S]*?)\n---/);
    assert.ok(m, "frontmatter ausente");
    assert.ok(m[1].split("\n").includes(`name: ${s}`));
    const d = m[1].match(/^description:\s*(.+)$/m);
    assert.ok(d, "description ausente");
    assert.match(d[1], /^["']?Use /);
    assert.ok(d[1].length >= 40, "description curta");
  });
  test(`new skill ${s}: corpo <= 200 linhas`, () => {
    assert.ok(existsSync(path), "SKILL.md ausente");
    const body = read().replace(/^---\n[\s\S]*?\n---\n?/, "");
    assert.ok(body.split("\n").length <= 200);
  });
  test(`new skill ${s}: higiene`, () => {
    assert.ok(existsSync(path), "SKILL.md ausente");
    const text = read();
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, label);
    assert.doesNotMatch(text, /\b[A-Z]:[\\/]/, "caminho de unidade");
    for (const term of denylist) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), "termo da denylist local presente");
  });
}
