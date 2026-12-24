// Books (CONTRACT.md 7.10): send highlights to a Page in Spaces, and continue a passage in the app's chat.
//
// Send to a Page writes Markdown through the same doors the Pages use (create_page, and a commit on the head that was
// read), so nothing new is asked of the backend. The text is: the book's title and author as the heading (a new Page
// only), a subheading per chapter with its contents path, then each highlight as a block quote, its location line, its
// note in plain text and its saved question (bold) and answer (plain). Nothing is italic: the book's words, notes and
// questions are escaped, and an answer's Markdown is written again without its emphasis.
//
// The duplicate rule (readable, nothing hidden): a highlight is already on a Page when the Page has a block quote
// whose text begins with the highlight's first 60 characters (spaces collapsed, Markdown escapes read as text) and,
// as the next line after that quote, the highlight's location line. Appending skips those and says how many.
//
// Continue in chat opens a new chat draft and inserts the passage, the book and the place, and the last question and
// answer as quoted text (passage and answer at most 2,000 characters each, said in the text when cut). It never sends.
import { ownerOk } from '../api.mjs';
import { parseMarkdown } from '../markdown.mjs';
import { authorsText } from './helpers.mjs';

export const PASSAGE_CAP = 2000, ANSWER_CAP = 2000, MARK_CHARS = 60, PAGE_LIMIT = 256 * 1024;
const encoder = new TextEncoder();

// Plain text that the Markdown reader reads back as the same words: every mark that could start emphasis, a link,
// code, a table cell or a heading is escaped, and so is a line that would start a list or a quote.
export function escapeText(raw) {
  return String(raw ?? '').replace(/\r\n?/g,'\n').split('\n').map(line => line
    .replace(/[\\`*_~[\]<>|#]/g,'\\$&')
    .replace(/^(\s*)([-+])(?=\s|$)/,'$1\\$2')
    .replace(/^(\s*\d{1,9})([.)])/,'$1\\$2')).join('\n');
}
// Text in a block quote: every line quoted, blank lines kept as an empty quoted line.
const quoted = text => text.split('\n').map(line => (line.trim() ? `> ${line}` : '>')).join('\n');
const oneLine = text => String(text ?? '').replace(/\s+/g,' ').trim();

// An answer's Markdown again, without emphasis (its words kept) and with everything else it can say: paragraphs,
// bold, code, links, lists, quotes, code blocks, rules; a heading becomes a bold line. Tables become their cells' text.
function inlineOut(nodes) {
  return (nodes ?? []).map(node => {
    if (node.type === 'text') return escapeText(node.text).replace(/\n/g,' ');
    if (node.type === 'break') return '\n';
    if (node.type === 'code') return `\`${node.text.replace(/`/g,'ˋ')}\``;
    if (node.type === 'strong') return `**${inlineOut(node.children)}**`;
    if (node.type === 'link') return node.image ? inlineOut(node.children) : `[${inlineOut(node.children)}](${String(node.href ?? '').replace(/[()\s]/g,encodeURIComponent)})`;
    return inlineOut(node.children);   // emphasis and strike: the words only
  }).join('');
}
function blocksOut(blocks) {
  return (blocks ?? []).map(block => {
    if (block.type === 'heading') return `**${inlineOut(block.children)}**`;
    if (block.type === 'code') return `\`\`\`\n${block.text.replace(/^```/gm,'ˋˋˋ')}\n\`\`\``;
    if (block.type === 'rule') return '---';
    if (block.type === 'quote') return quoted(blocksOut(block.children));
    if (block.type === 'list') return block.items.map((item, k) => {
      const mark = block.ordered ? `${(block.start ?? 1) + k}. ` : '- ', pad = ' '.repeat(mark.length);
      return mark + blocksOut(item.children).split('\n').map((line, n) => (n && line ? pad + line : line)).join('\n');
    }).join('\n');
    if (block.type === 'table') return [block.header,...(block.rows ?? [])].filter(Boolean).map(row => row.map(cell => inlineOut(cell)).join(' · ')).join('\n\n');
    return inlineOut(block.children);
  }).filter(text => text.trim()).join('\n\n');
}
export const answerMarkdown = markdown => blocksOut(parseMarkdown(String(markdown ?? '')));

// The last question that has an answer, from a highlight's saved asks (oldest first) or the rail's turns.
export function lastAnswered(asks) {
  const rows = Array.isArray(asks) ? asks : [];
  for (let k = rows.length - 1; k >= 0; k--) {
    const row = rows[k], answer = typeof row?.answer === 'string' ? row.answer.trim() : '';
    if (answer && (row.status === 'done' || row.phase === 'done') && typeof row.question === 'string' && row.question.trim()) return {question:row.question.trim(), answer};
  }
  return null;
}

// One highlight: the quote, its location line, its note, and each answered question with its answer.
export function highlightMarkdown(item, location) {
  const parts = [quoted(escapeText(String(item.quote ?? '').trim())), escapeText(oneLine(location))];
  if (typeof item.note === 'string' && item.note.trim()) parts.push(escapeText(item.note.trim()));
  for (const ask of Array.isArray(item.asks) ? item.asks : []) {
    const answer = typeof ask?.answer === 'string' ? ask.answer.trim() : '';
    if (ask?.status !== 'done' || !answer || !String(ask.question ?? '').trim()) continue;
    parts.push(`**${escapeText(oneLine(ask.question))}**`, answerMarkdown(answer));
  }
  return parts.filter(Boolean).join('\n\n');
}

// The marker of a highlight: its first words and its location, as the duplicate rule reads them.
const unescape = text => String(text ?? '').replace(/\\([!-/:-@[-`{-~])/g,'$1');
const norm = text => oneLine(unescape(text));
export const markerOf = (quote, location) => `${oneLine(quote).slice(0,MARK_CHARS)}\n${oneLine(location)}`;
// Every marker a Page's Markdown already holds: each block quote's text with the line that follows it.
export function markersIn(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g,'\n').split('\n'), found = new Set();
  for (let i = 0; i < lines.length;) {
    if (!/^ {0,3}>/.test(lines[i])) { i++; continue }
    const body = [];
    for (; i < lines.length && /^ {0,3}>/.test(lines[i]); i++) body.push(lines[i].replace(/^ {0,3}>\s?/,''));
    let next = i;
    while (next < lines.length && !lines[next].trim()) next++;
    if (next < lines.length) found.add(`${norm(body.join(' ')).slice(0,MARK_CHARS)}\n${norm(lines[next])}`);
  }
  return found;
}

// The highlights in groups per chapter, in reading order, each with its place. `where(item)` is the item's
// location line and `chapter(spineIdx, item)` the chapter's contents path.
export function groupsOf(items, {where, chapter}) {
  const groups = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (item.anchorState === 'orphaned' || typeof item.spineIdx !== 'number') continue;
    const last = groups.at(-1), location = where(item) || item.chapterTitle || '';
    if (last && last.spineIdx === item.spineIdx) last.items.push({item, location});
    else groups.push({spineIdx:item.spineIdx, title:chapter(item.spineIdx,item) || item.chapterTitle || `Chapter ${item.spineIdx + 1}`, items:[{item, location}]});
  }
  return groups;
}

// The Markdown to write: for a new Page the whole text; for an existing one what is added after its text.
// → {markdown, added, skipped}
export function planMarkdown({book, groups, existing = null}) {
  const have = existing === null ? new Set() : markersIn(existing), out = [];
  let added = 0, skipped = 0;
  if (existing === null) {
    out.push(`# ${escapeText(oneLine(book.title) || 'Untitled book')}`);
    const author = authorsText(book.authors);
    if (author) out.push(escapeText(author));
  }
  for (const group of groups) {
    const fresh = group.items.filter(({item, location}) => {
      const key = markerOf(item.quote,location);
      if (have.has(key)) { skipped++; return false }
      have.add(key); return true;
    });
    if (!fresh.length) continue;
    out.push(`## ${escapeText(oneLine(group.title))}`);
    for (const {item, location} of fresh) { out.push(highlightMarkdown(item,location)); added++ }
  }
  const text = out.join('\n\n');
  if (existing === null) return {markdown:`${text}\n`, added, skipped};
  const base = String(existing).replace(/\s+$/,'');
  return {markdown:added ? `${base}${base ? '\n\n' : ''}${text}\n` : String(existing), added, skipped};
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const titleOf = raw => { const text = oneLine(String(raw ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')); return [...text].length > 100 ? [...text].slice(0,99).join('').trimEnd() + '…' : text || 'Untitled book' };

// What the confirmation line says.
export function sentText({created, title, added, skipped}) {
  if (created) return `Sent ${plural(added,'highlight')} to a new doc, “${title}”.`;
  if (!added) return `${skipped === 1 ? 'That highlight is' : `All ${plural(skipped,'highlight')} are`} already on “${title}”. Nothing was added.`;
  return `Added ${plural(added,'highlight')} to “${title}”.${skipped ? ` Skipped ${skipped.toLocaleString()} already there.` : ''}`;
}

// Send: `target` is 'new' or a Page ID. A new Page is created at the top level, titled with the book's title.
// An append reads the Page's head, adds after its text what is not there yet, and commits on that head (a newer
// head is read once more and the plan made again). → {ok:true, pageId, title, created, added, skipped} | {ok:false, message}
export async function sendToPage(api, {target, book, groups, operationId, retryId}) {
  const tooBig = text => encoder.encode(text).length > PAGE_LIMIT;
  try {
    if (target === 'new') {
      const plan = planMarkdown({book, groups});
      if (!plan.added) return {ok:false, message:'There are no highlights to send.'};
      if (tooBig(plan.markdown)) return {ok:false, message:'These highlights are more than a doc can hold (256 KiB). Send one chapter at a time.'};
      const title = titleOf(book.title);
      const receipt = await api.command('create_page',{title, parentId:null, markdown:plan.markdown},operationId);
      return {ok:true, pageId:receipt.nodeId, title, created:true, added:plan.added, skipped:0};
    }
    for (let round = 0; round < 2; round++) {
      const node = await api.node(target), revision = node.revision ?? {};
      const title = node.title ?? revision.title ?? 'Untitled';
      const plan = planMarkdown({book, groups, existing:String(revision.markdown ?? '')});
      if (!plan.added) return {ok:true, pageId:target, title, created:false, added:0, skipped:plan.skipped};
      if (tooBig(plan.markdown)) return {ok:false, message:`With these highlights “${title}” would be over the 256 KiB a doc can hold. Nothing was added.`};
      try {
        await api.post(`/pages/${target}/commit`,{operationId:round ? retryId : operationId, expectedHead:node.head, title:revision.title ?? title, markdown:plan.markdown, refs:revision.refs ?? []});
        return {ok:true, pageId:target, title, created:false, added:plan.added, skipped:plan.skipped};
      } catch (problem) { if (problem?.code !== 'stale_base' || round) throw problem }
    }
  } catch (problem) {
    if (problem?.code === 'stale_base') return {ok:false, message:'The doc changed while sending. Nothing was added; try again.'};
    if (problem?.unreachable) return {ok:false, message:'Artifacts isn’t available on this connection. Nothing was sent.'};
    if (problem?.code === 'busy') return {ok:false, message:'Artifacts is busy. Try again in a moment.'};
    return {ok:false, message:problem?.code === 'invalid_input' && problem?.message ? problem.message : 'Couldn’t send the highlights to the doc.'};
  }
  return {ok:false, message:'Couldn’t send the highlights to the doc.'};
}

// ---- Continue in chat ------------------------------------------------------------------------------------------------
const cap = (text, limit) => { const points = [...text]; return points.length > limit ? {text:points.slice(0,limit).join('').trimEnd() + '…', cut:true} : {text, cut:false} };
const asQuote = text => text.split('\n').map(line => (line.trim() ? `> ${line}` : '>')).join('\n');

// The text put in the composer: the passage quoted, the book and the place beneath it, and the last question and
// its answer quoted after. Cut passages and answers say so in the text. → {text, cut:{passage, answer}}
export function chatText({book, location, quote, question = '', answer = ''}) {
  const passage = cap(String(quote ?? '').replace(/\r\n?/g,'\n').trim(),PASSAGE_CAP);
  const author = authorsText(book?.authors), source = [oneLine(book?.title) || 'Untitled book',author ? `by ${author}` : '',oneLine(location)].filter(Boolean).join(', ');
  const parts = [asQuote(passage.text),`From ${source}.${passage.cut ? ` (The passage was cut to its first ${PASSAGE_CAP.toLocaleString()} characters.)` : ''}`];
  const said = cap(String(answer ?? '').replace(/\r\n?/g,'\n').trim(),ANSWER_CAP), asked = oneLine(question);
  if (asked && said.text) parts.push(asQuote(`I asked: ${asked}\n\nThe answer: ${said.text}`) + (said.cut ? `\n\n(The answer was cut to its first ${ANSWER_CAP.toLocaleString()} characters.)` : ''));
  return {text:`${parts.join('\n\n')}\n\n`, cut:{passage:passage.cut, answer:Boolean(asked && said.cut)}};
}

export const canChat = host => typeof host?.newChat === 'function' && typeof host?.composer?.insertText === 'function';
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

// A new chat draft, with the text inserted into its composer (retried while the draft comes on screen). It never
// sends. → {ok:true, cut} | {ok:false, reason}
export async function continueBookInChat(host, spec, {attempts = 25, wait = 120, sleep = pause} = {}) {
  if (!canChat(host)) return {ok:false, reason:'unsupported'};
  if (!ownerOk(host)) return {ok:false, reason:'owner'};
  const {text, cut} = chatText(spec);
  try { host.newChat() } catch { return {ok:false, reason:'draft'} }
  let put = false;
  for (let turn = 0; turn < attempts && !put; turn++) {
    if (turn) await sleep(wait);
    try { put = (await host.composer.insertText('new',text,{mode:'block'})) === true } catch { put = false }
  }
  if (!put) return {ok:false, reason:'insert'};
  try { host.composer.focus?.('new') } catch { /* focus is a courtesy */ }
  return {ok:true, cut};
}
