import fs from 'node:fs';
import path from 'node:path';

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const posix = (p) => p.split(path.sep).join('/');

export function listTranscripts(projectsDir, opts = {}) {
  const { since, project } = opts;
  const needle = project ? norm(project) : null;
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(full);
    }
  };
  let projects;
  try { projects = fs.readdirSync(projectsDir, { withFileTypes: true }); } catch { return []; }
  for (const p of projects) {
    if (!p.isDirectory()) continue;
    if (needle && !norm(p.name).includes(needle)) continue;
    walk(path.join(projectsDir, p.name));
  }
  return out
    .filter((f) => !since || fs.statSync(f).mtime >= since)
    .sort();
}

function projectOf(file, isSubagent) {
  const up = isSubagent ? path.dirname(path.dirname(path.dirname(file))) : path.dirname(file);
  return path.basename(up);
}

function resultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('');
  }
  return '';
}

export function parseTranscript(file) {
  const isSubagent = posix(file).includes('/subagents/');
  const session = {
    sessionId: path.basename(file, '.jsonl'),
    project: projectOf(file, isSubagent),
    isSubagent,
    skippedLines: 0,
    usage: [],
    events: [],
  };
  let sawSessionId = false;
  const seen = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { session.skippedLines++; continue; }
    if (!o || typeof o !== 'object') { session.skippedLines++; continue; }
    if (!sawSessionId && typeof o.sessionId === 'string') { session.sessionId = o.sessionId; sawSessionId = true; }
    const ts = o.timestamp;
    const msg = o.message;
    if (o.type === 'assistant' && msg) {
      const u = msg.usage;
      if (u && msg.id) {
        const key = `${msg.id}:${o.requestId}`;
        if (!seen.has(key)) {
          seen.add(key);
          session.usage.push({
            key, model: msg.model, ts,
            input: u.input_tokens || 0,
            output: u.output_tokens || 0,
            cacheRead: u.cache_read_input_tokens || 0,
            cacheWrite: u.cache_creation_input_tokens || 0,
          });
        }
      }
      if (Array.isArray(msg.content)) {
        for (const b of msg.content) {
          if (b && b.type === 'tool_use') {
            session.events.push({ kind: 'tool_use', ts, toolName: b.name, toolUseId: b.id, input: b.input });
          }
        }
      }
    } else if (o.type === 'user' && msg) {
      const c = msg.content;
      if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) {
        for (const b of c) {
          if (b && b.type === 'tool_result') {
            const text = resultText(b.content);
            session.events.push({ kind: 'tool_result', ts, toolUseId: b.tool_use_id, bytes: Buffer.byteLength(text), lines: text ? text.replace(/\n$/, '').split('\n').length : 0 });
          }
        }
      } else if (o.isMeta !== true && (typeof c === 'string' || Array.isArray(c))) {
        const text = typeof c === 'string' ? c : resultText(c);
        session.events.push({ kind: 'prompt', ts, text });
      }
    }
  }
  return session;
}
