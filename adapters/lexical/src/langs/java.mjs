import { braceBlocks } from '../blocks.mjs';
import { matchClose, splitTop } from '../expr.mjs';

const KW = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'else', 'try', 'do', 'return', 'new', 'throw', 'assert']);
const CLASS = /\b(?:class|interface|enum|record)\s+(\w+)/d;
const METHOD = /(\w+)\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*(?:throws\s+[\w.,\s<>]+?)?\s*$/d;
// Kotlin: fun [<T>] [Receiver.]nome(args)[: Tipo]
const KFUN = /\bfun\s+(?:<[^>]*>\s*)?(?:[\w<>?,]+\.)?(\w+)\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*(?::\s*[^{=]+)?$/d;
const ANON =/\bnew\s+\w[\w.<>]*\s*\([^)]*\)\s*$/;

function classify(header, hs, parent) {
  const c = CLASS.exec(header);
  if (c) return { kind: 'class', name: c[1], start: hs + c.indices[1][0] };
  if (parent?.kind !== 'class' || ANON.test(header)) return null;
  const m = METHOD.exec(header) ?? KFUN.exec(header);
  if (!m || KW.has(m[1])) return null;
  return { kind: 'fn', name: m[1], cls: parent.name, start: hs + m.indices[1][0] };
}

const MAPPING = /@(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|Path|GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b(\s*\()?/g;
const SPRING_VERB = { GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', DeleteMapping: 'DELETE', PatchMapping: 'PATCH' };
const REST_VERBS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
const TEMPLATE_VERB = { getForObject: 'GET', getForEntity: 'GET', postForObject: 'POST', postForEntity: 'POST', postForLocation: 'POST', put: 'PUT', delete: 'DELETE', patchForObject: 'PATCH', headForHeaders: 'HEAD' };
const TEMPLATE_CALL = /((?:[\w$]+\s*\.\s*)*[\w$]+)\s*\.\s*(getForObject|getForEntity|postForObject|postForEntity|postForLocation|put|delete|patchForObject|headForHeaders|exchange|execute)\s*\(/g;
const WEBCLIENT_CALL = /((?:[\w$]+\s*\.\s*)*[\w$]+(?:\s*\(\s*\))?)\s*\.\s*(get|post|put|delete|patch|head|options)\s*\(\s*\)\s*\.\s*uri\s*\(/g;
const STEREOTYPE = /@(?:Service|Component|Repository|Controller|RestController)\b/;
const SEND = /\b\w*(kafka|rabbit)template\s*\.\s*(?:send|convertAndSend)\s*\(/gi;
const LISTENER = /@(?:KafkaListener|RabbitListener)\s*\(/g;
const stripGenerics = (t) => { for (let p = ''; p !== t;) { p = t; t = t.replace(/<[^<>]*>/g, ''); } return t; };
const joinPath =(a, b) => `${a ?? ''}${a && b && !a.endsWith('/') && !b.startsWith('/') ? '/' : ''}${b ?? ''}` || '/';

export default {
  name: 'java',
  scanLang: 'java',
  prefix: 'java',
  exts: ['.java', '.kt'],
  clients: ['*resttemplate', '*template', '*webclient', '*restclient', '*client'],
  classFallback: true,
  blocks: ({ masked }) => braceBlocks(masked, classify),
  // passada 1: interfaces declaradas no projeto (alvo de binding Spring DI)
  index(ctx) {
    for (const b of ctx.blocks) if (b.kind === 'class' && /\binterface\s+$/.test(ctx.masked.slice(Math.max(0, b.start - 20), b.start))) ctx.declareType(b.name, b.start);
  },
  analyze(ctx) {
    const { masked } = ctx;
    // Spring DI: @Service/@Component/@Repository/@Controller com `implements I` (Kotlin: `: I`) → di_binds I → classe
    const kotlin = ctx.rel.endsWith('.kt');
    for (const b of ctx.blocks) {
      if (b.kind !== 'class' || !STEREOTYPE.test(masked.slice(b.hdrStart, b.start))) continue;
      const open = masked.indexOf('{', b.start);
      let sig = masked.slice(b.start + b.name.length, open < 0 ? b.start + 400 : open);
      sig = stripGenerics(sig);
      let supers = null;
      if (kotlin) {
        const p = sig.indexOf('(');
        if (p >= 0 && /^\s*$/.test(sig.slice(0, p))) { const c = matchClose(sig, p); sig = c < 0 ? '' : sig.slice(c + 1); }
        supers = /^\s*:\s*([\s\S]*)$/.exec(sig)?.[1];
      } else supers = /\bimplements\s+([\s\S]*)$/.exec(sig)?.[1];
      if (!supers) continue;
      for (const s of splitTop(supers, ',')) {
        const name = s.replace(/\([\s\S]*$/, '').trim().split('.').pop();
        if (/^\w+$/.test(name)) ctx.diBind(name, ctx.ownerOfBlock(b), b.start);
      }
    }
    // mensageria: kafkaTemplate.send / rabbitTemplate.convertAndSend publicam; @KafkaListener / @RabbitListener consomem
    for (const m of masked.matchAll(SEND)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const a = m[1].toLowerCase() === 'rabbit' && args.length >= 3 ? args[1] : args[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.publishes(name, m.index); else ctx.unresolved();
    }
    for (const m of masked.matchAll(LISTENER)) {
      const b = ctx.headerBlock(m.index);
      if (!b) continue;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const named = args.map((a) => /^(?:topics|queues|value)\s*=\s*([\s\S]+)$/.exec(a.text)?.[1]).find(Boolean);
      const text = named ?? args.find((a) => !/^\w+\s*=(?!=)/.test(a.text))?.text ?? '';
      const names = [...text.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      if (!names.length) { ctx.unresolved(); continue; }
      for (const name of names) ctx.consumes(name, ctx.ownerOfBlock(b), m.index);
    }
    // anotações agrupadas por bloco (classe → prefixo; método → verbo + caminho)
    const byBlock = new Map();
    for (const m of masked.matchAll(MAPPING)) {
      const b = ctx.headerBlock(m.index);
      if (!b) continue;
      const args = m[2] ? ctx.callArgs(m.index + m[0].length - 1) : [];
      const list = byBlock.get(b) ?? [];
      list.push({ name: m[1], args, off: m.index });
      byBlock.set(b, list);
    }
    const pathOf = (args) => {
      const named = args.map((a) => /^(?:value|path)\s*=\s*([\s\S]+)$/.exec(a.text)?.[1]).find(Boolean);
      const t = named ?? args.find((a) => !/^\w+\s*=(?!=)/.test(a.text))?.text;
      if (!t) return '';
      const arr = /^\{\s*([\s\S]*?)\s*\}$/.exec(t);
      return ctx.url(arr ? arr[1].split(',')[0] : t)?.raw ?? '';
    };
    const prefixOf = (b) => {
      for (const a of byBlock.get(b) ?? []) if (a.name === 'RequestMapping' || a.name === 'Path') return pathOf(a.args);
      return '';
    };
    for (const [b, anns] of byBlock) {
      if (b.kind !== 'fn') continue;
      const prefix = b.parent?.kind === 'class' ? prefixOf(b.parent) : '';
      const subPath = anns.find((a) => a.name === 'Path');
      const verbs = [];
      for (const a of anns) {
        if (SPRING_VERB[a.name]) verbs.push([SPRING_VERB[a.name], pathOf(a.args)]);
        else if (REST_VERBS.has(a.name)) verbs.push([a.name, subPath ? pathOf(subPath.args) : '']);
        else if (a.name === 'RequestMapping') {
          const ms = [...a.args.map((x) => x.text).join(',').matchAll(/RequestMethod\s*\.\s*(\w+)/g)].map((x) => x[1]);
          if (!ms.length) { verbs.push(['ANY', pathOf(a.args)]); continue; }
          for (const method of ms) verbs.push([method, pathOf(a.args)]);
        }
      }
      for (const [method, p] of verbs) ctx.serve(method, joinPath(prefix, p), ctx.ownerOfBlock(b), anns[0].off);
    }
    for (const m of masked.matchAll(TEMPLATE_CALL)) {
      const client = ctx.matchClient(m[1]);
      if (!client) continue;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      if (!args.length) continue;
      let method = TEMPLATE_VERB[m[2]];
      if (!method) method = /HttpMethod\s*\.\s*(\w+)/.exec(args[1]?.text ?? '')?.[1]?.toUpperCase();
      ctx.call(method, ctx.url(args[0].text), client, m.index);
    }
    for (const m of masked.matchAll(WEBCLIENT_CALL)) {
      const client = ctx.matchClient(m[1]);
      if (!client) continue;
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      ctx.call(m[2].toUpperCase(), a ? ctx.url(a.text) : null, client, m.index);
    }
    for (const m of masked.matchAll(/\bSystem\s*\.\s*getenv\s*\(/g)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.env(name, m.index);
    }
    for (const m of masked.matchAll(/@Value\s*\(/g)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      const key = a && /\$\{\s*([^}:\s]+)/.exec(a.text)?.[1];
      if (key) ctx.cfgKey(key, m.index);
    }
  },
};
