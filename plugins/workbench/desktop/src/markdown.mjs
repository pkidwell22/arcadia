// A small Markdown reader for Pages and for answers in the Ask rail.
// It builds a tree of plain data and then elements. There is no HTML path at all: tags, `MEDIA:` lines
// and `::directives` in the text are text. A link does nothing on its own. http and https links open only
// from an explicit click, through the handler the caller passes; a `hermes-ref:` link becomes a reference
// card only when its ID is in the refs of the revision being shown; everything else is an inert label.
export const REF_SCHEME = 'hermes-ref:';
const REF_ID = /^ref_[0-9a-f]{12,32}$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const BULLET = /^( {0,3})([-*+])\s+(.*)$/;
const NUMBER = /^( {0,3})(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const MAX_DEPTH = 6;

export function classifyLink(href, refs) {
  const target = String(href ?? '').trim();
  if (target.toLowerCase().startsWith(REF_SCHEME)) {
    const id = target.slice(REF_SCHEME.length);
    const ref = REF_ID.test(id) && Array.isArray(refs) ? refs.find(row => row && row.refId === id) : null;
    return ref ? {kind:'ref', ref} : {kind:'inert'};
  }
  if (/^https?:\/\//i.test(target)) {
    try {
      const url = new URL(target);
      if (url.protocol === 'http:' || url.protocol === 'https:') return {kind:'external', href:url.href};
    } catch { /* not a URL: inert */ }
  }
  return {kind:'inert'};
}

const cells = line => line.trim().replace(/^\|/,'').replace(/\|$/,'').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g,'|'));

export function parseMarkdown(source, depth = 0) {
  const lines = String(source ?? '').replace(/\r\n?/g,'\n').split('\n'), blocks = [];
  let i = 0;
  const blank = line => line === undefined || !line.trim();
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) { i++; continue }
    const fence = FENCE.exec(line);
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`), body = [];
      for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
      i++;
      blocks.push({type:'code', lang:fence[2].slice(0,40), text:body.join('\n')});
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) { blocks.push({type:'heading', level:heading[1].length, children:parseInline(heading[2])}); i++; continue }
    if (RULE.test(line)) { blocks.push({type:'rule'}); i++; continue }
    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      const body = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(QUOTE.exec(lines[i])[1]);
      blocks.push({type:'quote', children:parseMarkdown(body.join('\n'),depth + 1)});
      continue;
    }
    const item = BULLET.exec(line) || NUMBER.exec(line);
    if (item && depth < MAX_DEPTH) {
      const ordered = !BULLET.test(line), marker = ordered ? NUMBER : BULLET, items = [];
      const start = ordered ? Number(item[2]) : null;
      while (i < lines.length) {
        const found = marker.exec(lines[i]);
        if (!found || (ordered ? BULLET.test(lines[i]) : false)) break;
        const body = [found[3]];
        for (i++; i < lines.length; i++) {
          if (/^ {2,}\S/.test(lines[i])) body.push(lines[i].replace(/^ {2,4}/,''));
          else if (blank(lines[i]) && /^ {2,}\S/.test(lines[i + 1] ?? '')) body.push('');
          else break;
        }
        const task = /^\[([ xX])\]\s+(.*)$/s.exec(body[0]);
        if (task) body[0] = task[2];
        items.push({checked:task ? task[1] !== ' ' : null, children:parseMarkdown(body.join('\n'),depth + 1)});
        while (blank(lines[i]) && i < lines.length && marker.test(lines[i + 1] ?? '')) i++;
      }
      blocks.push({type:'list', ordered, start, items});
      continue;
    }
    if (line.includes('|') && TABLE_RULE.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-')) {
      const header = cells(line).map(parseInline), rows = [];
      for (i += 2; i < lines.length && !blank(lines[i]) && lines[i].includes('|'); i++) rows.push(cells(lines[i]).slice(0,header.length).map(parseInline));
      blocks.push({type:'table', header, rows});
      continue;
    }
    const body = [];
    for (; i < lines.length && !blank(lines[i]); i++) {
      if (body.length && (FENCE.test(lines[i]) || HEADING.test(lines[i]) || RULE.test(lines[i]) || QUOTE.test(lines[i]) || BULLET.test(lines[i]) || NUMBER.test(lines[i]))) break;
      body.push(lines[i].trim());
    }
    blocks.push({type:'paragraph', children:parseInline(body.join('\n'))});
  }
  return blocks;
}

function closing(text, from, mark) {
  for (let at = text.indexOf(mark,from); at >= 0; at = text.indexOf(mark,at + 1)) {
    if (text[at - 1] === '\\' || /\s/.test(text[at - 1] ?? ' ')) continue;
    if (mark === '_' && /\w/.test(text[at + 1] ?? '')) continue;
    if (mark.length === 1 && (text[at + 1] === mark || text[at - 1] === mark)) continue;
    return at;
  }
  return -1;
}

export function parseInline(source, depth = 0) {
  const text = String(source ?? ''), out = [];
  let plain = '';
  const flush = () => { if (plain) { out.push({type:'text', text:plain}); plain = '' } };
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '\\' && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) { plain += text[i + 1]; i += 2; continue }
    if (ch === '\n') { flush(); out.push({type:'break'}); i++; continue }
    if (ch === '`') {
      const run = /^`+/.exec(text.slice(i))[0], end = text.indexOf(run,i + run.length);
      if (end > 0) { flush(); out.push({type:'code', text:text.slice(i + run.length,end).replace(/\n/g,' ')}); i = end + run.length; continue }
    }
    if ((ch === '[' || (ch === '!' && text[i + 1] === '[')) && depth < MAX_DEPTH) {
      const open = ch === '!' ? i + 1 : i;
      let level = 0, close = -1;
      for (let j = open; j < text.length; j++) {
        if (text[j] === '\\') { j++; continue }
        if (text[j] === '[') level++;
        else if (text[j] === ']' && --level === 0) { close = j; break }
      }
      if (close > 0 && text[close + 1] === '(') {
        let paren = 0, end = -1;
        for (let j = close + 1; j < text.length; j++) {
          if (text[j] === '\\') { j++; continue }
          if (text[j] === '(') paren++;
          else if (text[j] === ')' && --paren === 0) { end = j; break }
        }
        if (end > 0) {
          const inside = text.slice(close + 2,end).trim(), href = inside.replace(/\s+(["']).*\1\s*$/s,'').replace(/^<(.*)>$/,'$1').trim();
          const label = text.slice(open + 1,close);
          flush();
          out.push({type:'link', href, image:ch === '!', children:ch === '!' ? [{type:'text', text:label || href}] : parseInline(label,depth + 1)});
          i = end + 1; continue;
        }
      }
    }
    if (ch === '<') {
      const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(text.slice(i));
      if (auto) { flush(); out.push({type:'link', href:auto[1], children:[{type:'text', text:auto[1]}]}); i += auto[0].length; continue }
    }
    if ((ch === 'h' || ch === 'H') && !/\w/.test(text[i - 1] ?? '')) {
      const bare = /^https?:\/\/[^\s<>]+/i.exec(text.slice(i));
      if (bare) {
        const url = bare[0].replace(/[.,;:!?)\]'"]+$/,'');
        flush(); out.push({type:'link', href:url, children:[{type:'text', text:url}]}); i += url.length; continue;
      }
    }
    if ((ch === '*' || ch === '_' || ch === '~') && depth < MAX_DEPTH && !/\s/.test(text[i + 1] ?? ' ')) {
      const double = text[i + 1] === ch, mark = double ? ch + ch : ch;
      const wordy = ch === '_' && /\w/.test(text[i - 1] ?? '');
      if (!(ch === '~' && !double) && !wordy && !/\s/.test(text[i + mark.length] ?? ' ')) {
        const end = closing(text,i + mark.length,mark);
        if (end > i + mark.length - 1 && end >= i + mark.length) {
          flush();
          out.push({type:ch === '~' ? 'strike' : double ? 'strong' : 'emphasis', children:parseInline(text.slice(i + mark.length,end),depth + 1)});
          i = end + mark.length; continue;
        }
      }
    }
    plain += ch; i++;
  }
  flush();
  return out;
}

export const plainText = nodes => (nodes ?? []).map(node => node.type === 'text' || node.type === 'code' ? node.text : node.type === 'break' ? ' ' : plainText(node.children)).join('');

// Every hermes-ref ID written in the text, in order. A commit keeps only the refs the text still uses.
export function refIdsIn(markdown) {
  const ids = [], visit = nodes => { for (const node of nodes ?? []) {
    if (node.type === 'link' && node.href.toLowerCase().startsWith(REF_SCHEME) && REF_ID.test(node.href.slice(REF_SCHEME.length))) ids.push(node.href.slice(REF_SCHEME.length));
    if (node.children) visit(node.children);
    if (node.items) node.items.forEach(item => visit(item.children));
    if (node.header) node.header.forEach(visit);
    if (node.rows) node.rows.forEach(row => row.forEach(visit));
  } };
  visit(parseMarkdown(markdown));
  return [...new Set(ids)];
}

// h is React.createElement (or anything with its shape). options: {refs, onExternal(href), renderRef(ref, label, key)}.
export function renderMarkdown(blocks, h, options = {}) {
  const {refs = [], onExternal, renderRef} = options;
  let serial = 0;
  const key = () => `m${serial++}`;
  const inline = nodes => {
    const out = [];
    (nodes ?? []).forEach((node,index) => {
      if (node.type === 'text') {
        const next = nodes[index + 1];
        // "Related document: [name](hermes-ref:…)" (or the older "Related artifact:") reads once: the card carries the words.
        const lead = renderRef && next?.type === 'link' && classifyLink(next.href,refs).kind === 'ref';
        out.push(lead ? node.text.replace(/related (?:artifact|document):\s*$/i,'') : node.text);
      } else if (node.type === 'break') out.push(' ');
      else if (node.type === 'code') out.push(h('code',{key:key(), className:'wb-md__code'},node.text));
      else if (node.type === 'strong') out.push(h('strong',{key:key()},...inline(node.children)));
      else if (node.type === 'emphasis') out.push(h('em',{key:key()},...inline(node.children)));
      else if (node.type === 'strike') out.push(h('del',{key:key()},...inline(node.children)));
      else if (node.type === 'link') {
        const link = classifyLink(node.href,refs), label = plainText(node.children);
        if (link.kind === 'ref' && renderRef) out.push(renderRef(link.ref,label,key()));
        else if (link.kind === 'external' && onExternal) {
          const open = event => { event.preventDefault(); onExternal(link.href) };
          out.push(h('a',{key:key(), className:'wb-md__link', role:'link', tabIndex:0, title:link.href, 'data-external':link.href,
            onClick:open, onKeyDown:event => { if (event.key === 'Enter') open(event) }},...inline(node.children)));
        } else out.push(h('span',{key:key(), className:'wb-md__inert', 'data-inert-link':''},...inline(node.children)));
      }
    });
    return out;
  };
  const block = node => {
    if (node.type === 'heading') return h(`h${Math.min(6,node.level + 1)}`,{key:key(), className:`wb-md__h wb-md__h${node.level}`},...inline(node.children));
    if (node.type === 'paragraph') return h('p',{key:key()},...inline(node.children));
    if (node.type === 'code') return h('pre',{key:key(), className:'wb-md__pre', 'data-lang':node.lang || undefined},h('code',null,node.text));
    if (node.type === 'rule') return h('hr',{key:key()});
    if (node.type === 'quote') return h('blockquote',{key:key()},...node.children.map(block));
    if (node.type === 'list') return h(node.ordered ? 'ol' : 'ul',{key:key(), start:node.ordered && node.start !== 1 ? node.start : undefined},
      ...node.items.map(item => {
        const tight = item.children.length === 1 && item.children[0].type === 'paragraph';
        const body = tight ? inline(item.children[0].children) : item.children.map(block);
        return h('li',{key:key(), className:item.checked === null ? undefined : 'wb-md__task'},
          ...(item.checked === null ? [] : [h('span',{key:key(), className:'wb-md__box', role:'img', 'aria-label':item.checked ? 'Done' : 'Not done'},item.checked ? '✓' : '')]),...body);
      }));
    if (node.type === 'table') return h('div',{key:key(), className:'wb-md__tablewrap'},h('table',null,
      h('thead',null,h('tr',null,...node.header.map(cell => h('th',{key:key(), scope:'col'},...inline(cell))))),
      h('tbody',null,...node.rows.map(row => h('tr',{key:key()},...row.map(cell => h('td',{key:key()},...inline(cell))))))));
    return null;
  };
  return blocks.map(block);
}
