// Ask about a passage (CONTRACT.md 7.9): the Spaces Ask rail, opened beside the reading column with the passage at
// the top of its conversation. The thread belongs to the passage's highlight and lives in the book store: the first
// question on a selection that is not yet a highlight makes one (so the question has an anchor), each question is
// saved before it is sent and again with how it ended, and reopening the highlight continues the same thread.
// What is sent is built by buildPassageRequest (../ask.mjs) from the passage and the chapter text around it, read
// from the rendered chapter when the rail opens; the answer comes, with no tools, from the model chosen in the rail
// (POST /ask) or, on a backend without ask.models.v1, from llm.oneshot, as for a Page.
import { createElement as h, useMemo, useRef } from 'react';
import { AskRail } from '../ask-rail.mjs';
import { buildPassageRequest, passageNote } from '../ask.mjs';
import { negotiate } from '../caps.mjs';
import { cps } from './anchors.mjs';

export const CAN_ASK = 'books.ask.v1';
// Chapter text read around a passage when the rail opens: more than the request can carry (it is cut to about
// 6 KiB before and 3 KiB after, on paragraph boundaries), in code points.
export const CONTEXT_BEFORE = 12000, CONTEXT_AFTER = 6000;

// The passage of a saved highlight, in the shape the selection control hands to its actions (passageOf).
export const passageOfItem = (book, item, chapterTitle) => Object.freeze({bookId:book.id, bookTitle:book.title, spineIdx:item.spineIdx, spineHref:item.spineHref,
  chapterTitle:chapterTitle ?? item.chapterTitle ?? null, digest:item.chapterDigest ?? null, start:item.start, end:item.end, quote:item.quote,
  prefix:item.prefix ?? '', suffix:item.suffix ?? ''});

// asking: {passage, highlightId, turns, context:{before, after}, shown?}; `shown` is the passage's words as the rail
// quotes them (without verse numbers; the stored quote and what is sent keep them). onSaved({highlight?}) after each write, so the
// chapter repaints and the card and the drawer show the new question.
export function AskSide({api, book, asking, top, onClose, onSaved, openExternal, onChat = null}) {
  const passage = asking.passage, made = useRef(asking.highlightId ?? null);
  const thread = useMemo(() => ({
    turns:asking.turns ?? [],
    capability:CAN_ASK,
    toChat:onChat,
    build:async (question, history) => buildPassageRequest({question, history, boundary:crypto.randomUUID(),
      passage:{bookTitle:book.title, authors:book.authors, chapterTitle:passage.chapterTitle, start:passage.start, end:passage.end, quote:passage.quote},
      before:asking.context?.before ?? '', after:asking.context?.after ?? ''}),
    async begin({question, sent, model, askId}) {
      if (askId) {
        await api.put(`/books/${book.id}/asks/${askId}`,{status:'pending', sent, model:model || undefined});
        onSaved({});
        return {askId};
      }
      const where = made.current ? {highlightId:made.current}
        : {spineHref:passage.spineHref, start:passage.start, end:passage.end, quote:passage.quote, digest:passage.digest ?? undefined};
      const out = await api.post(`/books/${book.id}/asks`,{...where, question, sent, model:model || undefined});
      made.current = out.highlight.id;
      onSaved({highlight:out.highlight});
      return {askId:out.ask.id};
    },
    async finish(askId, outcome) { await api.put(`/books/${book.id}/asks/${askId}`,outcome); onSaved({}) }
  }),[]);
  const subject = useMemo(() => ({kind:'passage', id:asking.highlightId ?? `${passage.spineHref}#${passage.start}-${passage.end}`, revision:passage.digest ?? '',
    title:book.title, label:passage.chapterTitle || 'this chapter'}),[]);
  const shown = useMemo(() => ({quote:typeof asking.shown === 'string' && asking.shown.trim() ? asking.shown : passage.quote, note:passageNote(cps(passage.quote))}),[]);
  const capabilities = useMemo(() => () => api.get('/capabilities').then(out => negotiate(out).caps),[api]);
  return h('aside',{className:'bk-drawer bk-askside', id:'bk-ask', 'aria-label':'Ask about this passage', 'data-ask-side':'', style:{top:`${top}px`}},
    h(AskRail,{subject, onClose, thread, passage:shown, capabilities, openExternal, api}));
}
