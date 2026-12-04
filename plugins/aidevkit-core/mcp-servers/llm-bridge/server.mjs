#!/usr/bin/env node
// MCP stdio server exposing Google Gemini (AI Studio) as a tool.
// Key is read from the environment: GEMINI_API_KEY. No secrets in this file.
//
// Scope: large-context reading only. Gemini earns its place here because of the
// ~1M token window (measured: 170k tokens in, exact recall, 7.4s) - not because
// it reviews code well. Route review and diagnosis to Codex instead.

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

// Pinned ids, ordered by capability. "-latest" aliases are excluded on purpose:
// they 503 on the free tier far more often than pinned ids.
//
// Free-tier 503s are correlated across the flash tier - when one sheds load the
// others usually do too - so flash-lite is the last rung: it answered in tests
// while all three above it were returning 503.
const GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite"
];

const TOOLS = [
  {
    name: "ask_gemini",
    description:
      "Ask Google Gemini (gemini-3.5-flash, ~1M token context). Use for reasoning over inputs too large to read directly: whole files, whole repositories, long logs. Not for code review - Codex is better at that. Free tier returns 503 under load; the caller should retry or fall back to chunking.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The question or instruction." },
        context: {
          type: "string",
          description: "Optional large body of text (file contents, logs) to reason over."
        },
        model: {
          type: "string",
          description: `Optional override. Default ${GEMINI_MODELS[0]}.`
        }
      },
      required: ["prompt"]
    }
  }
];

function joinPrompt(prompt, context) {
  return context ? `${context}\n\n---\n\n${prompt}` : prompt;
}

async function postJson(url, headers, body, timeoutMs = 180000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON error body; keep raw text */
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

// The model id is interpolated into the request URL: only plain id characters.
const MODEL_ID = /^[\w.-]+$/;

async function askGemini({ prompt, context, model }) {
  if (model && (typeof model !== "string" || !MODEL_ID.test(model))) {
    throw new Error(`Invalid model id: ${JSON.stringify(model).slice(0, 80)} (allowed: letters, digits, _ . -)`);
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set in the environment.");

  const candidates = model ? [model] : GEMINI_MODELS;
  const failures = [];
  let sawOverload = false;

  for (const id of candidates) {
    const { ok, status, json, text } = await postJson(
      `${GEMINI_BASE}/${id}:generateContent`,
      { "X-goog-api-key": key },
      { contents: [{ parts: [{ text: joinPrompt(prompt, context) }] }] }
    );

    if (ok) {
      const parts = json?.candidates?.[0]?.content?.parts ?? [];
      const out = parts.map((p) => p.text).filter(Boolean).join("").trim();
      const used = json?.usageMetadata?.totalTokenCount;
      if (out) {
        return `[${id}${used ? `, ${used} tokens` : ""}]\n\n${out}`;
      }
      failures.push(`${id}: empty response`);
      continue;
    }

    if (status === 503) sawOverload = true;
    const msg = json?.error?.message ?? text.slice(0, 200);
    failures.push(`${id}: HTTP ${status} - ${msg}`);
  }

  // Distinguish "temporarily shed by the free tier" from a real misconfiguration,
  // so the caller knows a retry is worth it.
  const hint = sawOverload
    ? "\n\nAll candidates were overloaded (503). This is routine on the free tier: retry shortly, or split the input and read it directly."
    : "";
  throw new Error(`All Gemini attempts failed:\n${failures.join("\n")}${hint}`);
}

const HANDLERS = { ask_gemini: askGemini };

// ---- MCP stdio plumbing (JSON-RPC 2.0, newline-delimited) ----

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function reply(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handle(msg) {
  const { id, method, params } = msg;

  if (method === "initialize") {
    reply(id, {
      protocolVersion: params?.protocolVersion ?? "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "llm-bridge", version: "2.0.0" }
    });
    return;
  }

  if (method === "tools/list") {
    reply(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const handler = HANDLERS[params?.name];
    if (!handler) {
      replyError(id, -32602, `Unknown tool: ${params?.name}`);
      return;
    }
    try {
      const out = await handler(params.arguments ?? {});
      reply(id, { content: [{ type: "text", text: out }] });
    } catch (err) {
      reply(id, {
        content: [{ type: "text", text: `Error: ${err.message}` }],
        isError: true
      });
    }
    return;
  }

  // Notifications (no id) need no response.
  if (id !== undefined && id !== null) {
    replyError(id, -32601, `Method not found: ${method}`);
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    handle(msg).catch((err) => {
      if (msg?.id !== undefined && msg?.id !== null) {
        replyError(msg.id, -32603, String(err?.message ?? err));
      }
    });
  }
});
