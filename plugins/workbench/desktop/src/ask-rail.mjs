// Ask, as a conversation laid out like the chat: each question a user bubble, each answer plain reading text, one
// rounded composer with a round Send. Questions and answers stay in order; each new question is sent with the
// earlier questions and answers of this conversation (bounded) and the attached exact revision, answered with no
// tools by the model chosen beside Send (POST /ask, ask-models.mjs) or, on a backend without
// ask.models.v1, by llm.oneshot. Nothing is sent to a model when the rail opens or while typing (the model list is
// read once, when the backend offers it). Each Send is tied to a
// generation; an answer that arrives after Stop, after the rail closes, after New conversation or after the owner
// changes is dropped. The conversation is kept in memory for this app session, per owner and opening subject, so
// closing and reopening the rail on the same subject brings it back; nothing is written to disk.
import { host, writeClipboardText } from '@hermes/plugin-sdk';
import { createElement as h, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ownerKey as keyOf, ownerOf, ownerOk, UNAVAILABLE } from './api.mjs';
import { HISTORY_OMITTED, aboutText, askFailure, buildAskRequest, chipText, kindName, revisionLabel, sameSubject, savedTurns } from './ask.mjs';
import { CAN_CHOOSE, askRouteFailure, loadModels, pickModel } from './ask-models.mjs';
import { ModelPicker, useAskModel } from './model-picker.mjs';
import { askGate } from './caps.mjs';
import { canContinueInChat, continueInChat, keepForRail, takeForRail } from './chat.mjs';
import { IconButton, IconWord } from './icons.mjs';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';
import { css, retainStyle } from './style.mjs';

export const ASK_OFF = "Ask isn't available on this connection";
const STOPPED = 'Stopped. A request already sent may still finish at the provider; its answer will not be shown.';
const CLOSED = 'The panel was closed before an answer came back, so it was not shown.';
const ownerKey = () => keyOf(ownerOf(host));
const glyph = (children, size = 16) => h('svg',{viewBox:`0 0 ${size} ${size}`, 'aria-hidden':'true', focusable:'false'},children);
const arrowUp = glyph(h('path',{d:'M8 13V3.5 M3.75 7.5 8 3.25l4.25 4.25', fill:'none', stroke:'currentColor', strokeWidth:1.7, strokeLinecap:'round', strokeLinejoin:'round'}));
const stopMark = glyph(h('rect',{x:4.75, y:4.75, width:6.5, height:6.5, rx:1.5, fill:'currentColor'}));
export const askPlaceholder = subject => (!subject ? 'Ask a question' : subject.kind === 'passage' ? 'Ask about this passage' : subject.kind === 'page' ? 'Ask about this doc' : 'Ask about this document');

// Conversations of this app session, in memory only: owner + the subject the rail opened on → turns.
// Any owner change clears them all, so no question or answer from one owner is shown to another.
const threads = new Map();
const THREADS_KEPT = 24;
let watchingOwner = false;
function watchOwner() {
  if (watchingOwner) return;
  watchingOwner = true;
  for (const atom of [host.state.connectionId,host.state.profile]) atom?.listen?.(() => threads.clear());
}
const threadKey = subject => `${ownerKey()}\u0000${subject ? `${subject.kind}:${subject.id}:${subject.revision}` : '-'}`;
function keepThread(key, turns) {
  threads.delete(key);
  if (turns.length) threads.set(key,turns);
  while (threads.size > THREADS_KEPT) threads.delete(threads.keys().next().value);
}
const waiting = turn => turn.phase === 'reading' || turn.phase === 'asking';
const currentModel = () => { try { return host.state.model?.get?.() || '' } catch { return '' } };

const Answer = memo(function Answer({turn, chip, openExternal, copied, onCopy}) {
  const rendered = useMemo(() => renderMarkdown(parseMarkdown(turn.answer),h,{onExternal:openExternal}),[turn.answer,openExternal]);
  return h('div',{className:'wb-ask__answer', 'data-ask-answer':''},
    // Which version this answers, said only once the attached subject is no longer that one.
    turn.subject && !(chip && sameSubject(chip.subject,turn.subject)) && h('p',{className:'wb-ask__line', 'data-ask-about':''},aboutText(turn.subject)),
    h('div',{className:'wb-md'},rendered),
    h('div',{className:'wb-ask__tools'},h(IconButton,{icon:copied ? 'done' : 'copy', label:'Copy answer', title:copied ? 'Copied' : 'Copy answer', 'data-ask-copy':copied ? 'done' : '', onClick:() => onCopy(turn)})));
});

// The passage a thread is about, at the top of the conversation: the book's words as they are, upright, with a
// hairline at its side and no box; a long one is folded after a few lines.
const Passage = memo(function Passage({passage}) {
  const [whole,setWhole] = useState(false), long = [...String(passage.quote ?? '')].length > 420;
  return h('figure',{className:'wb-ask__passage', 'data-ask-passage':''},
    h('blockquote',{className:'wb-ask__quote', dir:'auto', 'data-folded':long && !whole ? '' : undefined},passage.quote),
    long && h('button',{type:'button', className:'wb-ask__more', 'aria-expanded':whole, onClick:() => setWhole(on => !on)},whole ? 'Show less' : 'Show more'),
    passage.note && h('figcaption',{className:'wb-ask__line', 'data-ask-passage-note':''},passage.note));
});

// Uncontrolled textarea isolated from AskRail: typing only updates questionRef and flips `hasText`
// on empty <-> non-empty transitions, so normal keystrokes perform zero React re-renders.
const AskComposer = memo(function AskComposer({initialQuestion, questionRef, setQuestionRef, inputRef, placeholder, busy, canAsk, onSend, onStop, picker}) {
  const [hasText,setHasText] = useState(() => Boolean(String(initialQuestion ?? '').trim()));
  useLayoutEffect(() => {
    setQuestionRef.current = next => {
      const text = String(next ?? '');
      questionRef.current = text;
      if (inputRef.current && inputRef.current.value !== text) inputRef.current.value = text;
      setHasText(Boolean(text.trim()));
    };
    return () => { setQuestionRef.current = null };
  },[questionRef,setQuestionRef,inputRef]);
  const readValue = () => inputRef.current?.value ?? questionRef.current ?? '';
  const onChange = event => {
    const next = event.target.value;
    questionRef.current = next;
    const filled = Boolean(next.trim());
    setHasText(old => (old === filled ? old : filled));
  };
  // Return sends (and Cmd/Ctrl+Return); Shift+Return is a new line. Nothing is sent while an input method is
  // composing, or while an answer is still coming.
  const fieldKeys = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent?.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!busy) onSend(readValue());
  };
  const canSend = !busy && hasText && canAsk;
  return h('div',{className:'wb-ask__box', onMouseDown:event => { if (event.target === event.currentTarget) { event.preventDefault(); inputRef.current?.focus() } }},
    h('textarea',{'aria-label':'Your question', ref:inputRef, className:'wb-ask__field', rows:2, defaultValue:initialQuestion, placeholder, maxLength:4000,
      'aria-keyshortcuts':'Enter', onChange, onKeyDown:fieldKeys}),
    h('div',{className:'wb-ask__bar'},
      picker,
      busy ? h('button',{type:'button', className:'wb-ask__send', 'data-stop':'', 'aria-label':'Stop', title:'Stop waiting for this answer', onClick:onStop},stopMark)
        : h('button',{type:'button', className:'wb-ask__send', 'aria-label':'Send', title:'Send (Return). Shift+Return for a new line.', disabled:!canSend, onClick:() => onSend(readValue())},arrowUp)));
});

// `caps` (a Set) or `capabilities()` (→ Promise<Set>) say what the backend offers now. Without either the rail
// is unrestricted (an embedding that has already checked). With `capabilities`, it is asked when the rail
// opens and again at each Send, and nothing is sent while context.ask.v1 is not offered.
//
// `thread` (a passage of a book, CONTRACT 7.9) keeps the conversation in a store instead of in memory:
//   {turns /* saved rows, oldest first */, capability /* the name to ask for */, build(question, history) → built,
//    begin({question, sent, model, askId}) → {askId}, finish(askId, outcome)}
// and `passage` ({quote, note}) is shown at the top of it. The look, the composer and the keys are the same.
// `api` (the plugin's backend door, api.mjs) is what the model list and POST /ask go through; without it, or without
// ask.models.v1, there is no model choice and every question goes to llm.oneshot.
export function AskRail({subject, getText, onClose, openExternal, caps, capabilities, thread = null, passage = null, api = null}) {
  watchOwner();
  // The attached subject is the one captured when the rail opened, with the reader that belongs to it.
  const [chip,setChip] = useState(() => (subject ? {subject, getText} : null));
  // A hand-off to chat that failed while this rail was away comes back here: the question and why.
  const [back] = useState(() => takeForRail(subject,ownerKey()));
  const [key] = useState(() => threadKey(subject));
  const [turns,setTurns] = useState(() => (thread ? savedTurns(thread.turns) : threads.get(key) ?? [])), turnsRef = useRef(turns);
  turnsRef.current = turns;
  const questionRef = useRef(back?.question ?? ''), setQuestionRef = useRef(null);
  const setQuestion = value => { questionRef.current = value; setQuestionRef.current?.(value) };
  const [notice,setNotice] = useState(back?.notice ?? null);
  const [handing,setHanding] = useState(false), [copied,setCopied] = useState(null), [said,setSaid] = useState('');
  const rootRef = useRef(null), [inlineStyle,setInlineStyle] = useState(false);
  useLayoutEffect(() => {
    const node = rootRef.current, doc = node?.ownerDocument;
    if (!node || !doc?.head || node.getRootNode?.() !== doc) { setInlineStyle(true); return }
    return retainStyle(doc);
  },[]);
  const [offer,setOffer] = useState(() => (caps instanceof Set ? caps : capabilities ? null : 'all'));
  useEffect(() => { if (caps instanceof Set) setOffer(caps) },[caps]);
  useEffect(() => {
    if (!capabilities || caps instanceof Set) return;
    let on = true;
    Promise.resolve().then(capabilities).then(found => { if (on) setOffer(found instanceof Set ? found : new Set()) },() => { if (on) setOffer(new Set()) });
    return () => { on = false };
  },[]);
  // The models this profile can answer with, read when the backend offers the choice; the one chosen goes with Send.
  const choosing = Boolean(api) && offer instanceof Set && offer.has(CAN_CHOOSE);
  const model = useAskModel(api,choosing), {models, chosen, chosenRef, relist} = model;
  const generation = useRef(0), input = useRef(null), live = useRef(true), end = useRef(null), seq = useRef(turns.reduce((n, turn) => Math.max(n,turn.id),0));
  const choose = useCallback(row => { model.choose(row); input.current?.focus() },[model.choose]);
  const gate = thread ? {ask:offer === 'all' || (offer instanceof Set && offer.has(thread.capability)), chat:false}
    : offer === 'all' ? {ask:true, chat:true} : offer ? askGate(offer,chip?.subject ?? subject) : {ask:false, chat:false};
  const patch = (id, change) => setTurns(rows => rows.map(row => (row.id === id ? {...row, ...change} : row)));
  // The conversation outlives the rail for this session; a question still waiting when the rail closes is marked so.
  useEffect(() => { if (!thread) keepThread(key,turns) },[turns]);
  useEffect(() => {
    live.current = true; input.current?.focus();
    // An owner change ends anything pending and clears the conversation.
    const drop = () => { generation.current += 1; threads.clear(); setTurns([]); setNotice(ownerOk(host) ? null : {tone:'alert', text:UNAVAILABLE + '.'}) };
    const stops = [host.state.connectionId,host.state.profile].filter(atom => atom?.listen).map(atom => atom.listen(drop));
    return () => {
      live.current = false; generation.current += 1; stops.forEach(stop => stop());
      // A saved question still waiting when the rail closes is saved as stopped (its late answer is not shown).
      if (thread) for (const turn of turnsRef.current) if (waiting(turn) && turn.askId && ownerOk(host)) void Promise.resolve(thread.finish(turn.askId,{status:'stopped'})).catch(() => {});
      if (!thread && threads.has(key)) keepThread(key,turnsRef.current.map(turn => (waiting(turn) ? {...turn, phase:'closed', note:CLOSED} : turn)));
    };
  },[]);
  // The latest question or answer is brought into view.
  const last = turns.at(-1);
  useEffect(() => { if (last) end.current?.scrollIntoView?.({block:'nearest'}) },[turns.length,last?.phase]);
  useEffect(() => { if (copied === null) return; const timer = setTimeout(() => { setCopied(null); setSaid('') },1500); return () => clearTimeout(timer) },[copied]);
  const differs = Boolean(subject) && (!chip || !sameSubject(subject,chip.subject));
  const pending = turns.find(waiting) ?? null, busy = Boolean(pending);

  async function send(text, {fromComposer = false, retryOf = null} = {}) {
    const ask = String(text ?? '').trim();
    // While the first capability check is still out (offer null), Return is not lost: the check at Send decides.
    if (!ask || turnsRef.current.some(waiting) || (offer !== null && !gate.ask)) return;
    const turn = ++generation.current, owner = ownerKey(), attached = thread ? null : chip, id = ++seq.current;
    // The earlier answered questions of this conversation, oldest first.
    const history = turnsRef.current.filter(row => row.phase === 'done').map(row => ({question:row.question, answer:row.answer}));
    const current = () => live.current && turn === generation.current && owner === ownerKey() && ownerOk(host);
    // Nothing came of it: the question stays, with why under it and a Retry.
    const fail = reason => patch(id,{phase:'failed', error:reason});
    const next = {id, askId:retryOf, question:ask, subject:attached?.subject ?? null, phase:'reading', notes:[], omitted:0, answer:null, error:null};
    turnsRef.current = [...turnsRef.current,next];
    setTurns(turnsRef.current); setNotice(null);
    if (fromComposer) setQuestion('');
    if (!ownerOk(host)) { fail(UNAVAILABLE + '. Nothing was sent.'); return }
    let offered = offer instanceof Set ? offer : new Set();
    if (capabilities && !(caps instanceof Set)) {
      // Asked again now: the backend may have been disabled or rolled back since the rail opened.
      let now = new Set();
      try { const found = await capabilities(); now = found instanceof Set ? found : now } catch { /* none */ }
      if (!current()) return;
      setOffer(now); offered = now;
      if (!(thread ? now.has(thread.capability) : askGate(now,attached?.subject ?? subject).ask)) { fail(`${ASK_OFF}. Nothing was sent.`); return }
    }
    // The model chosen when Send was pressed, while the backend still offers the choice; else llm.oneshot. A Send
    // before the list has come waits for it, so it goes to the default the picker is about to show.
    let via = api && offered.has(CAN_CHOOSE) ? chosenRef.current : null;
    if (api && offered.has(CAN_CHOOSE) && !via) {
      try { via = pickModel(await loadModels(api)) } catch { via = null }
      if (!current()) return;
    }
    if (thread) { await sendSaved({id, ask, history, current, fail, owner, via}); return }
    let body = '', note = null;
    if (attached) {
      try {
        const got = await attached.getText();
        if (!current()) return;
        body = typeof got?.text === 'string' ? got.text : ''; note = typeof got?.note === 'string' ? got.note : null;
      } catch {
        if (current()) fail(`Couldn't read ${revisionLabel(attached.subject)} of this ${kindName(attached.subject.kind).toLowerCase()}. Nothing was sent.`);
        return;
      }
      if (!body.trim()) { fail(`${revisionLabel(attached.subject)} has no text to send, so nothing was sent. Remove it to ask without a document.`); return }
    }
    const built = buildAskRequest({question:ask, subject:attached?.subject ?? null, text:body, boundary:crypto.randomUUID(), history});
    const notes = [attached ? null : 'No document was attached. Only your question was sent.',built.excerpt,note].filter(Boolean);
    patch(id,{phase:'asking', notes, omitted:built.historyOmitted});
    let result;
    try { result = await answer(built.request,via) }
    catch (problem) {
      if (!current()) return;
      const reason = via ? askRouteFailure(problem) : askFailure(problem);
      if (via && problem?.code === 'unknown_model') relist();
      if (reason) fail(reason);
      return;
    }
    if (!current()) return;
    const reply = typeof result?.text === 'string' ? result.text.trim() : '';
    if (!reply) { fail('The model returned no answer.'); return }
    patch(id,{phase:'done', answer:reply});
  }
  // One question to the model: the one chosen (POST /ask, which says which model answered), or llm.oneshot.
  const answer = (request, via) => (via ? api.post('/ask',{...request, provider:via.provider, model:via.model}) : host.request('llm.oneshot',request));
  const answeredBy = (result, via) => (via ? (typeof result?.model === 'string' && result.model.trim() ? result.model.trim() : via.model) : currentModel());
  // A question in a saved thread: built from the passage and the chapter around it, saved as pending before it is
  // sent, and saved again with how it ended (answered, failed, stopped). Retry asks the same saved question again.
  async function sendSaved({id, ask, history, current, fail, owner, via}) {
    const sameOwner = () => owner === ownerKey() && ownerOk(host);
    let built;
    try { built = await thread.build(ask,history) }
    catch { if (current()) fail("Couldn't read the passage from the chapter. Nothing was sent."); return }
    if (!current()) return;
    let askId = turnsRef.current.find(row => row.id === id)?.askId ?? null;
    const sent = via ? {...built.sent, route:'ask', ...(via.provider.length <= 64 ? {provider:via.provider} : {})} : built.sent;
    try { askId = (await thread.begin({question:ask, sent, model:via ? via.model : currentModel(), askId})).askId }
    catch (problem) {
      if (current()) fail(['stale_chapter','read_only','invalid_input'].includes(problem?.code) ? `${problem.message} Nothing was sent.` : "Couldn't save the question with the passage, so nothing was sent.");
      return;
    }
    patch(id,{askId});
    if (!current()) { if (sameOwner()) void Promise.resolve(thread.finish(askId,{status:'stopped'})).catch(() => {}); return }
    patch(id,{phase:'asking', notes:[], omitted:built.historyOmitted});
    const end = async (outcome, change) => {
      patch(id,change);
      try { await thread.finish(askId,outcome) }
      catch { if (live.current) patch(id,{unsaved:true}) }
    };
    let result;
    try { result = await answer(built.request,via) }
    catch (problem) {
      if (!current()) return;
      const reason = via ? askRouteFailure(problem) : askFailure(problem);
      if (via && problem?.code === 'unknown_model') relist();
      if (reason) await end({status:'failed', error:reason},{phase:'failed', error:reason});
      return;
    }
    if (!current()) return;
    const reply = typeof result?.text === 'string' ? result.text.trim() : '';
    if (!reply) { await end({status:'failed', error:'The model returned no answer.'},{phase:'failed', error:'The model returned no answer.'}); return }
    // Saved with the model that answered (POST /ask says which; llm.oneshot, the profile's as the app reports it).
    await end({status:'done', answer:reply, model:answeredBy(result,via) || undefined},{phase:'done', answer:reply});
  }
  const retry = row => {
    if (busy) return;
    turnsRef.current = turnsRef.current.filter(other => other.id !== row.id); setTurns(turnsRef.current);
    void send(row.question,{retryOf:thread ? row.askId ?? null : null});
  };
  const stop = () => {
    if (!pending) return;
    generation.current += 1; patch(pending.id,{phase:'stopped', note:STOPPED}); input.current?.focus();
    if (thread && pending.askId) void Promise.resolve(thread.finish(pending.askId,{status:'stopped'})).catch(() => {});
  };
  const fresh = () => { generation.current += 1; model.reset(); turnsRef.current = []; setTurns([]); setNotice(null); setCopied(null); input.current?.focus() };
  const copy = useCallback(async row => { await writeClipboardText(row.answer); setCopied(row.id); setSaid('Copied') },[]);
  const actionsRef = useRef(null);
  actionsRef.current = {send, stop};
  const sendFromComposer = useCallback(text => { void actionsRef.current.send(text,{fromComposer:true}) },[]);
  const onStop = useCallback(() => { actionsRef.current.stop() },[]);
  const picker = useMemo(() => (choosing && models?.models.length > 0 && chosen ? h(ModelPicker,{list:models, chosen, onChoose:choose}) : null),[choosing,models,chosen,choose]);
  // Continue in chat: a new native chat draft gets the attached exact revision as a reference, and the question
  // as its text (what is in the composer, or else the last question answered). Nothing is read or sent here;
  // the user sends from the chat. What is attached is the captured subject, not whatever revision the viewer has moved to.
  async function toChat() {
    if (!chip || handing || busy || !gate.chat) return;
    const answered = [...turns].reverse().find(row => row.phase === 'done');
    const attached = chip.subject, current = questionRef.current, held = current.trim() ? current : answered?.question || '', from = window.location.hash, owner = ownerKey();
    setHanding(true); setNotice(null);
    const out = await continueInChat(host,{subject:attached, question:held});
    if (out.ok) {
      if (!live.current) return;
      setHanding(false); setQuestion(out.carried ? '' : held);
      setNotice({tone:out.carried ? 'status' : 'alert', text:`Opened a new chat with ${chipText(attached)} attached. ${out.carried ? '' : "Your question couldn't be added to it and is still here. "}Nothing was sent.`});
      return;
    }
    const failed = {tone:'alert', text:out.reason === 'owner' ? `${UNAVAILABLE}. Nothing was sent.` : "Couldn't open a chat with this version attached. Nothing was sent, and your question is still here."};
    // Opening the draft may have taken the screen. Come back to where this rail is, with the question.
    keepForRail(attached,held,failed,owner);
    if (window.location.hash !== from) { try { host.navigate(from.replace(/^#/,'')) } catch { /* stay where the app put us */ } }
    if (live.current) { takeForRail(attached,owner); setHanding(false); setQuestion(held); setNotice(failed) }
  }
  const keys = event => {
    if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose?.() }
  };
  const line = (text, attrs = {}) => h('p',{className:'wb-ask__line', ...attrs},text);
  const turnView = row => h('div',{className:'wb-ask__turn', key:row.id, 'data-ask-turn':row.phase},
    h('div',{className:'wb-ask__bubble', 'data-ask-question':''},row.question),
    row.omitted > 0 && line(HISTORY_OMITTED,{'data-ask-trimmed':''}),
    ...(row.notes ?? []).map((text, i) => line(text,{key:`n${i}`, role:'status', 'data-ask-notice':''})),
    waiting(row) && line(row.phase === 'reading' ? 'Reading the attached version…' : 'Waiting for an answer…',{className:'wb-ask__line wb-ask__wait', 'data-ask-wait':''}),
    row.phase === 'done' && h(Answer,{turn:row, chip, openExternal, copied:copied === row.id, onCopy:copy}),
    row.unsaved && line("This answer couldn't be saved with the passage. It is shown here until the panel is closed.",{role:'status', 'data-ask-unsaved':''}),
    (row.phase === 'failed' || row.phase === 'stopped' || row.phase === 'closed') && h('div',{className:'wb-ask__fail'},
      line(row.phase === 'failed' ? row.error : row.note,{role:row.phase === 'failed' ? 'alert' : 'status', 'data-ask-notice':'', 'data-ask-error':row.phase === 'failed' ? '' : undefined}),
      h(IconWord,{icon:'retry', label:'Retry', className:'wb-ask__retry', disabled:busy || !gate.ask, onClick:() => retry(row)})));
  const kind = (chip?.subject.kind ?? 'document') === 'page' ? 'doc' : 'document';
  return h('section',{ref:rootRef, className:'wb-ask wb-ask--chat', 'aria-label':'Ask', onKeyDown:keys},
    inlineStyle && h('style',null,css),
    h('div',{className:'wb-ask__head'},
      h('h2',{className:'wb-ask__title'},'Ask'),
      thread?.toChat && h(IconButton,{icon:'toChat', label:'Continue in chat', title:'Continue in chat: put the passage and the last answer in a new chat. Nothing is sent until you send it there.',
        'data-ask-tochat':'', disabled:busy, onClick:() => thread.toChat(turnsRef.current)}),
      !thread && h(IconButton,{icon:'newChat', label:'New conversation', title:'New conversation: clear these questions and answers', disabled:!turns.length && !notice, onClick:fresh}),
      h(IconButton,{icon:'close', label:'Close', onClick:() => onClose?.()})),
    chip ? h('div',{className:'wb-ask__about', 'data-ask-chip':chip.subject.revision},
        // A passage is named by its place (the book is the one open beside it); a document by its title and version.
        h('span',{title:chipText(chip.subject)},chip.subject.kind === 'passage' ? chip.subject.label : aboutText(chip.subject)),
        !thread && h(IconButton,{icon:'detach', label:`Remove ${chip.subject.title} from this question`, title:`Remove this ${kind} from the question`, className:'wb-ask__detach', disabled:busy, onClick:() => { setChip(null); input.current?.focus() }}))
      : h('p',{className:'wb-ask__about'},'No document attached. Only your question will be sent.'),
    differs && h('div',{className:'wb-ask__about wb-ask__about--wrap'},
      h('span',null,chip ? `Now looking at ${revisionLabel(subject)}.` : `${kindName(subject.kind)} ${revisionLabel(subject)} is on screen.`),
      h('button',{type:'button', className:'wb-ask__act', disabled:busy, onClick:() => setChip({subject, getText})},`Use ${revisionLabel(subject)}`)),
    offer !== null && !gate.ask && h('p',{className:'wb-ask__line', role:'status', 'data-ask-off':''},`${ASK_OFF}.`),
    h('div',{className:'wb-ask__log', role:'log', 'aria-label':'Conversation'},passage && h(Passage,{key:'passage', passage}),turns.map(turnView),h('div',{ref:end, className:'wb-ask__end'})),
    notice && h('p',{className:'wb-ask__line', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-ask-notice':''},notice.text),
    h('p',{className:'wb-sr', role:'status', 'aria-live':'polite', 'data-ask-said':''},said),
    h('div',{className:'wb-ask__dock'},
      h(AskComposer,{initialQuestion:back?.question ?? '', questionRef, setQuestionRef, inputRef:input, placeholder:askPlaceholder(chip?.subject ?? null), busy, canAsk:gate.ask, onSend:sendFromComposer, onStop, picker}),
      canContinueInChat(host) && chip && gate.chat && h('div',{className:'wb-ask__foot'},
        h(IconWord,{icon:'open', label:'Continue in chat', 'data-ask-continue':'', disabled:busy || handing, title:'Open a new chat with this version attached. Nothing is sent until you send it there.', onClick:() => void toChat()}))));
}
