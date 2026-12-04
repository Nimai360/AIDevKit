import { pythonBlocks } from '../blocks.mjs';
import { joinUrl } from '../expr.mjs';

const VERBS = 'get|post|put|delete|patch|head|options';
const DECORATOR = new RegExp(`^[ \\t]*@\\s*([\\w.]+)\\.(${VERBS}|route|api_route)\\s*\\(`, 'gm');
const GROUP = /(\w+)\s*=\s*(?:[\w.]+\.)?(APIRouter|Blueprint)\s*\(/g;
const INCLUDE = /\.\s*(?:include_router|register_blueprint)\s*\(/g;
const CELERY_TASK = /^[ \t]*@\s*(?:shared_task|[\w.]+\.task)\b/gm;
const CELERY_CALL = /(\w+)\s*\.\s*(?:delay|apply_async)\s*\(/g;
const PRODUCER_CALL = /(\w*producer\w*)\s*\.\s*(?:send|produce)\s*\(/gi;
const CALL = new RegExp(`(?<![\\w.])((?:\\w+\\.)*\\w+)\\.(${VERBS}|request)\\s*\\(`, 'g');
const kw = (args, names) => {
  for (const a of args) {
    const m = new RegExp(`^(?:${names})\\s*=\\s*([\\s\\S]+)$`).exec(a.text);
    if (m) return m[1];
  }
  return null;
};

export default {
  name: 'python',
  scanLang: 'python',
  prefix: 'py',
  exts: ['.py'],
  clients: ['requests', 'httpx'],
  classFallback: false,
  blocks: ({ masked, lineStarts, strNl }) => pythonBlocks(masked, lineStarts, strNl),
  analyze(ctx) {
    const { masked } = ctx;
    // prefixo por variável de roteador: APIRouter(prefix=) / Blueprint(url_prefix=) (+ include_router(r, prefix=))
    const groups = new Map();
    for (const m of masked.matchAll(GROUP)) {
      const p = kw(ctx.callArgs(m.index + m[0].length - 1), 'prefix|url_prefix');
      const v = p && ctx.lit(p);
      if (v) groups.set(m[1], v);
    }
    for (const m of masked.matchAll(INCLUDE)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const v = args[0]?.text;
      const p = kw(args, 'prefix|url_prefix');
      const extra = p && ctx.lit(p);
      if (v && extra && /^\w+$/.test(v)) groups.set(v, joinUrl(extra, groups.get(v)));
    }
    for (const m of masked.matchAll(DECORATOR)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const positional = args.find((a) => !/^\w+\s*=(?!=)/.test(a.text));
      const pathText = kw(args, 'path|rule|value') ?? positional?.text;
      const raw = pathText ? ctx.url(pathText)?.raw : null;
      const owner = ctx.nextFn(m.index);
      if (!owner) continue;
      if (raw == null) { ctx.unresolved(); continue; }
      const full = joinUrl(groups.get(m[1]), raw);
      let methods = [m[2].toUpperCase()];
      if (m[2] === 'route' || m[2] === 'api_route') {
        const ms = kw(args, 'methods');
        methods = ms ? [...ms.matchAll(/["']([A-Za-z]+)["']/g)].map((x) => x[1].toUpperCase()) : ['GET'];
        if (!methods.length) methods = ['GET'];
      }
      for (const method of methods) ctx.serve(method, full, owner, m.index);
    }
    // Celery: tarefa consome msg:celery:<nome>; .delay()/.apply_async() publica nela
    for (const m of masked.matchAll(CELERY_TASK)) {
      const owner = ctx.nextFn(m.index);
      if (owner) ctx.consumes(`celery:${owner.name.split('.').pop()}`, owner, m.index);
    }
    for (const m of masked.matchAll(CELERY_CALL)) ctx.publishes(`celery:${m[1]}`, m.index);
    // Kafka: producer.send/produce("t", ...) publica; KafkaConsumer("t", ...) consome (dono do ponto)
    for (const m of masked.matchAll(PRODUCER_CALL)) {
      const t = ctx.callArgs(m.index + m[0].length - 1)[0];
      const name = t && ctx.lit(t.text);
      if (name) ctx.publishes(name, m.index);
    }
    for (const m of masked.matchAll(/\bKafkaConsumer\s*\(/g)) {
      const t = ctx.callArgs(m.index + m[0].length - 1)[0];
      const name = t && ctx.lit(t.text);
      if (name) ctx.consumes(name, ctx.ownerAt(m.index), m.index);
    }
    for (const m of masked.matchAll(CALL)) {
      const client = ctx.matchClient(m[1]);
      if (!client) continue;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      if (m[2] === 'request') {
        ctx.call(args[0] && ctx.lit(args[0].text)?.toUpperCase(), args[1] && ctx.url(args[1].text), client, m.index);
      } else {
        const urlText = kw(args, 'url') ?? args[0]?.text;
        ctx.call(m[2].toUpperCase(), urlText ? ctx.url(urlText) : null, client, m.index);
      }
    }
    for (const m of masked.matchAll(/\bos\s*\.\s*(?:getenv\s*\(|environ\s*\.\s*get\s*\(|environ\s*\[)/g)) {
      const name = ctx.argsAfter(m)[0] && ctx.lit(ctx.argsAfter(m)[0].text);
      if (name) ctx.env(name, m.index);
    }
  },
};
