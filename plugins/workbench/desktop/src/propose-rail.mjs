// Propose change: select part of one exact committed Page revision, ask llm.oneshot (no tools) for a
// replacement, review it as a diff, and Apply it as a new revision. Separate from Ask, which stays read-only.
// Nothing is requested when the panel opens or while typing; the model is asked only on Propose change, and
// the Page changes only on Apply. Each request is tied to a generation and an owner: a reply that arrives
// after Cancel, after the panel closed, after a newer request or after the owner changed is dropped.
import { host, writeClipboardText } from '@hermes/plugin-sdk';
import { createElement as h, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { newOperationId, ownerKey as keyOf, ownerOf, ownerOk, UNAVAILABLE } from './api.mjs';
import { CAN_CHOOSE, askRouteFailure, loadModels, pickModel } from './ask-models.mjs';
import { ASK_LIMIT, kib } from './bound.mjs';
import { negotiate } from './caps.mjs';
import { diffLines, diffSummary } from './diff.mjs';
import { ModelPicker, useAskModel } from './model-picker.mjs';
import { INSTRUCTION_LIMIT, PAGE_LIMIT, applyProposal, asksToRemove, buildProposeRequest, buildUniversalProposeRequest, canonical, captureSelection, captureTextSelection, commitAndReadBack, confirmLost, findOnce,
  initialProposal, isBusy, lineRange, linesLabel, makeProposal, makeUniversalProposal, proposalStep, universalProvenanceFor, validateEdited, validateReply, validateUniversalEdited, validateUniversalReply } from './propose.mjs';
import { IconButton } from './icons.mjs';
import { css, retainStyle } from './style.mjs';
import { Dialog, plural } from './ui.mjs';

// The source is a native textarea that cannot be changed. It is not `readonly`, because Chromium gives a
// readonly textarea no caret, so a keyboard user could not select part of it; every edit is refused instead
// (and the value is controlled, and checked against the revision when the selection is taken).
const guarded = new WeakSet();
const refuseEdit = event => event.preventDefault();
function guardSource(node) {
  if (!node || guarded.has(node)) return;
  guarded.add(node);
  for (const type of ['beforeinput','paste','cut','drop']) node.addEventListener(type,refuseEdit);
}
const ownerKey = () => keyOf(ownerOf(host));
const NO_MODEL = "Couldn't get a proposal. No model may be connected for this profile. Your instruction and selection are still here.";

function DiffRows({before, after, label}) {
  const rows = diffLines(before,after), sum = diffSummary(rows);
  return h('div',null,
    h('p',{className:'wb-ask__note', 'data-propose-summary':''},after === '' ? 'The selection would be removed.' : `${plural(sum.removed,'line')} removed, ${plural(sum.added,'line')} added.`),
    h('div',{className:'wb-diff wb-prop__diff', role:'group', 'aria-label':label, tabIndex:0, 'data-propose-diff':''},rows.map((row,i) => h('div',{key:i, className:'wb-diff__line', 'data-op':row.op},
      h('span',{className:'wb-diff__mark', 'aria-hidden':'true'},row.op === 'added' ? '+' : row.op === 'removed' ? '−' : ''),
      h('span',null,row.op === 'same' ? null : h('span',{className:'wb-sr'},row.op === 'added' ? 'Added: ' : 'Removed: '),row.text)))));
}

// Where the selected text is in a newer version, when that can be told: it occurs there exactly once.
function placeIn(revision, selection) {
  const text = canonical(revision.markdown), found = findOnce(text,selection.text);
  if (found.count !== 1) return {text:null, note:found.count === 0 ? `The selected text no longer appears in version ${revision.sequence}.` : `The selected text appears more than once in version ${revision.sequence}, so its place can't be told.`};
  const end = found.at + selection.text.length, lines = lineRange(text,found.at,end);
  const from = text.lastIndexOf('\n',found.at - 1) + 1, to = text.indexOf('\n',end - (selection.text.endsWith('\n') ? 1 : 0));
  return {text:text.slice(from,to === -1 ? text.length : to), note:`In version ${revision.sequence} now, ${linesLabel(lines)}`, at:found.at, end};
}

function Compare({selection, current, proposal, onClose}) {
  const place = placeIn(current,selection);
  const pane = (title, body, attr, note) => h('div',null,h('h3',null,title),note && h('p',{className:'wb-ask__note', style:{margin:'0 0 6px'}},note),
    h('pre',{tabIndex:0, 'data-propose-compare':attr, 'aria-label':title},body));
  return h(Dialog,{title:'Compare the proposal with the latest version', onClose, wide:true},
    h('div',{className:'wb-compare'},
      pane(`Selected in version ${selection.baseSequence}, ${linesLabel(selection.lines)}`,selection.text,'base'),
      pane(place.text === null ? `Version ${current.sequence} now` : place.note,place.text ?? '',  'current',place.text === null ? place.note : null),
      pane('Proposed replacement',proposal.replacement,'proposal',proposal.replacement === '' ? 'The proposal removes the selection.' : null)),
    h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', onClick:onClose},'Close')));
}

// `showDialog(element | null)` lets the Page draw the Compare dialog over the whole view rather than inside the rail.
export function ProposeRail({api, pageId, head, viewing = null, editorDirty = false, onSaveEditor, onApplied, onStale, onClose, memory, refsFor, showDialog}) {
  // What the panel remembers while it is closed (in memory only, for this Page view): never a request in flight.
  // A finished Apply is not kept: the panel reopens on the current version.
  const kept = memory?.current?.pageId === pageId && memory.current.state.phase !== 'applied' ? memory.current : null;
  const [state,dispatch] = useReducer(proposalStep,null,() => {
    const back = kept?.state ?? initialProposal();
    if (back.phase === 'asking') return {...back, phase:back.selection ? 'ready' : 'selecting', notice:{tone:'status', text:'The panel was closed before a proposal came back, so it was not shown. Nothing was changed.'}};
    if (back.phase === 'applying') return {...back, phase:'confirming', notice:{tone:'alert', text:"The panel was closed while the change was being applied. Couldn't confirm it yet."}};
    return back;
  });
  const [base,setBase] = useState(() => kept?.base ?? head);
  const [pending,setPending] = useState(() => kept?.pending ?? null);   // the exact commit body of this Apply
  const [handEdit,setHandEdit] = useState(null), [showPage,setShowPage] = useState(false), [compare,setCompare] = useState(false);
  const source = useRef(null), instructionBox = useRef(null), live = useRef(true), stateRef = useRef(state), preselect = useRef(kept?.preselect ?? null);
  stateRef.current = state;
  useEffect(() => { if (memory) memory.current = {pageId, state, base, pending, preselect:preselect.current} },[state,base,pending]);
  useEffect(() => {
    live.current = true;
    (state.phase === 'selecting' ? source.current : instructionBox.current)?.focus();
    const drop = () => dispatch({type:'cancel'});
    const stops = [host.state.connectionId,host.state.profile].filter(atom => atom?.listen).map(atom => atom.listen(drop));
    return () => { live.current = false; stops.forEach(stop => stop()) };
  },[]);
  // While nothing is selected, the panel follows the latest saved version. Once text is selected it stays fixed.
  useEffect(() => { if (state.phase === 'selecting' && head && (!base || head.sequence > base.sequence)) setBase(head) },[head?.revisionId,state.phase]);
  // A new selection in the source replaces an old refusal (the native event also covers a programmatic selection).
  useEffect(() => {
    const box = source.current;
    if (!box) return;
    const fresh = () => dispatch({type:'dismiss'});
    box.addEventListener('select',fresh);
    return () => box.removeEventListener('select',fresh);
  },[state.phase === 'selecting']);
  // Focus moves with the step: to the instruction once text is selected, back to the source for a new selection.
  const want = useRef(null);
  useLayoutEffect(() => {
    const target = want.current === 'instruction' ? instructionBox.current : want.current === 'source' ? source.current : null;
    if (target) { want.current = null; target.focus() }
    if (state.phase !== 'selecting' || !preselect.current || !source.current) return;
    const [from,to] = preselect.current; preselect.current = null;
    source.current.focus(); source.current.setSelectionRange(from,to);
  });
  const model = (() => { try { return host.state.model?.get?.() || '' } catch { return '' } })();
  const text = canonical(base?.markdown);
  const busy = isBusy(state), sel = state.selection, prop = state.proposal, check = state.check;

  function takeSelection() {
    const box = source.current;
    if (!box) return;
    if (editorDirty) { dispatch({type:'refuse', message:"Your edits aren't saved yet. Save them first, then select the text to change."}); return }
    const out = captureSelection({pageId, revision:base, shownText:box.value, startUnit:box.selectionStart, endUnit:box.selectionEnd});
    if (out.error) { dispatch({type:'refuse', message:out.message}); box.focus(); return }
    dispatch({type:'select', selection:out.selection});
    want.current = 'instruction';
  }
  async function propose() {
    const now = stateRef.current;
    if (!now.selection || isBusy(now) || !now.instruction.trim()) return;
    if (!ownerOk(host)) { dispatch({type:'refuse', message:`${UNAVAILABLE}. Nothing was sent.`}); return }
    const boundary = crypto.randomUUID();
    const built = buildProposeRequest({instruction:now.instruction, selection:now.selection, documentText:base.markdown, boundary});
    if (built.error) { dispatch({type:'refuse', message:`${built.message} Nothing was sent.`}); return }
    const turn = now.generation + 1, owner = ownerKey();
    dispatch({type:'ask', note:built.note});
    setHandEdit(null); setShowPage(false);
    const current = () => live.current && stateRef.current.generation === turn && stateRef.current.phase === 'asking' && owner === ownerKey() && ownerOk(host);
    let result;
    try { result = await host.request('llm.oneshot',built.request) }
    catch { if (current()) dispatch({type:'fail', generation:turn, message:NO_MODEL}); return }
    if (!current()) return;
    const checked = validateReply(result?.text,{selection:now.selection, instruction:now.instruction, pageText:base.markdown, boundary});
    dispatch({type:'reply', generation:turn, check:checked, note:[built.note,checked.stripped ? 'A code fence the model put around its reply was removed.' : null].filter(Boolean).join(' ') || null,
      proposal:checked.ok ? makeProposal({selection:now.selection, replacement:checked.replacement, instruction:now.instruction}) : null});
  }
  function takeEdited() {
    const checked = validateEdited(handEdit,{selection:sel, pageText:base.markdown});
    if (!checked.ok) { dispatch({type:'refuse', message:checked.message}); return }
    dispatch({type:'edit', check:checked, proposal:makeProposal({selection:sel, replacement:checked.replacement, instruction:state.instruction})});
    setHandEdit(null);
  }
  async function settle(out) {
    if (!live.current) {
      // The panel closed while this ran. The Page still learns of a new version; a lost reply keeps its exact body.
      if (out.kind === 'applied') { onApplied?.(out.node); if (memory) memory.current = null }
      else if (out.kind === 'lost' && out.body && memory?.current) memory.current = {...memory.current, pending:out.body};
      return;
    }
    if (out.kind === 'applied') {
      setPending(null);
      const n = out.revision.sequence, later = out.node.head !== out.receipt.head;
      dispatch({type:'applied', result:{sequence:n, revisionId:out.revision.revisionId, attributed:out.attributed},
        message:`Applied as version ${n}.${later ? ' A newer version has been saved since.' : ''}${out.attributed ? '' : " This connection didn't record that it came from a proposal."}`});
      onApplied?.(out.node);
    } else if (out.kind === 'stale') {
      setPending(null);
      dispatch({type:'stale', head:out.node?.revision ?? null});
      if (out.node) onStale?.(out.node);
    } else if (out.kind === 'lost' || out.kind === 'unreachable') {
      if (out.body) setPending(out.body);
      if (out.kind === 'unreachable') dispatch({type:'refused', message:"Couldn't reach Meadows to check the latest version. Nothing was applied. Try again."});
      else dispatch({type:'lost', message:"Couldn't confirm the change. Your proposal is still here. Retry sends the same change again; it can't be applied twice."});
    } else if (out.kind === 'moved') {
      setPending(null);
      dispatch({type:'refused', message:'The selected text is no longer at the same place in this version. Nothing was applied. Select the text again.'});
    } else if (out.kind === 'owner') {
      dispatch({type:'refused', message:`${UNAVAILABLE}. Nothing was applied.`});
    } else {
      setPending(null);
      dispatch({type:'refused', message:`${out.problem?.message || "Couldn't apply the change."} Nothing was applied.`});
    }
  }
  async function apply() {
    const now = stateRef.current;
    if (!now.proposal || now.check?.unchanged || isBusy(now)) return;
    const operationId = now.operationId ?? pending?.operationId ?? newOperationId();
    dispatch({type:'apply', operationId});
    const check = () => ownerOk(host), proposal = now.proposal;
    let out;
    if (pending && pending.operationId === operationId) {
      // A retry after a lost reply: ask for the receipt first, then send exactly the same commit (same
      // operation ID, same text, same change record). The store's receipt makes it one revision at most.
      out = await confirmLost({api, proposal, body:pending, ownerOk:check});
      if (out.kind === 'not_committed' || out.kind === 'lost') out = await commitAndReadBack({api, proposal, body:pending, ownerOk:check});
    } else {
      out = await applyProposal({api, proposal, ownerOk:check, operationId, refsFor});
      if (out.kind === 'lost' && live.current) {
        dispatch({type:'checking'});
        const checked = await confirmLost({api, proposal, body:out.body, ownerOk:check});
        out = checked.kind === 'not_committed' || checked.kind === 'lost' ? {...checked, kind:'lost', body:out.body} : checked;
      }
    }
    await settle(out);
  }
  function againOnLatest() {
    const latest = state.stale ?? head;
    if (!latest) return;
    const found = findOnce(canonical(latest.markdown),sel?.text ?? '');
    preselect.current = found.count === 1 ? [found.at,found.at + sel.text.length] : null;
    setBase(latest); setPending(null); setHandEdit(null); setShowPage(false); setCompare(false);
    dispatch({type:'restart'});
    dispatch({type:'hint', message:found.count === 1 ? `Now selecting in version ${latest.sequence}. The same text was found once and is selected: check it, then press Use selection.` : `Now selecting in version ${latest.sequence}. Select the text to change.`});
  }
  const copy = async () => { await writeClipboardText(prop?.replacement ?? ''); setCopied(true) };
  const [copied,setCopied] = useState(false);
  useEffect(() => { setCopied(false) },[prop?.candidateDigest,state.phase]);
  const key = event => {
    if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose?.() }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && event.target === instructionBox.current) { event.preventDefault(); void propose() }
  };
  const dialog = compare && state.phase === 'stale' && state.stale && prop ? h(Compare,{selection:sel, current:state.stale, proposal:prop, onClose:() => setCompare(false)}) : null;
  useEffect(() => { showDialog?.(dialog) },[compare,state.phase,prop?.candidateDigest]);
  useEffect(() => () => showDialog?.(null),[]);
  const phase = state.phase, reviewing = phase === 'review' || phase === 'applying' || phase === 'confirming';
  const stale = phase === 'stale' ? state.stale : null;

  return h('section',{className:'wb-ask wb-prop', 'aria-label':'Propose change', 'data-propose-phase':phase, onKeyDown:key},
    h('div',{className:'wb-ask__head'},
      h('h2',{className:'wb-ask__title'},'Propose change ',h('small',null,'· Review first')),
      h(IconButton,{icon:'close', label:'Close', onClick:() => onClose?.()})),
    editorDirty && h('div',{className:'wb-prop__box', role:'alert', 'data-propose-dirty':''},
      h('p',{className:'wb-ask__note'},"Your edits aren't saved yet. Save them first: a change can only be proposed on a saved version."),
      onSaveEditor && h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn', onClick:() => void onSaveEditor()},'Save now'))),
    phase === 'selecting' && base && h('div',{className:'wb-prop__step'},
      h('p',{className:'wb-ask__note'},`Select the text to change in version ${base.sequence}${base.revisionId === head?.revisionId ? ', the current version' : ''}.${viewing && viewing !== base.sequence ? ` You are viewing version ${viewing}; changes are proposed on the current version.` : ''}`),
      h('label',{className:'wb-field__label', htmlFor:'wb-prop-source'},'Select the text to change'),
      h('textarea',{id:'wb-prop-source', ref:node => { source.current = node; guardSource(node) }, className:'wb-prop__source', 'aria-readonly':'true', value:text, onChange:() => {}, spellCheck:false, autoComplete:'off', 'data-propose-source':base.revisionId,
        'aria-describedby':'wb-prop-source-hint'}),
      h('p',{id:'wb-prop-source-hint', className:'wb-ask__note'},`Markdown source of version ${base.sequence}, read only.`),
      h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:editorDirty, onClick:takeSelection},'Use selection'))),
    sel && phase !== 'selecting' && h('div',{className:'wb-prop__step', 'data-propose-selection':`${sel.start}-${sel.end}`},
      h('div',{className:'wb-ask__row'},
        h('p',{className:'wb-ask__note', style:{flex:1}},`Selected: ${linesLabel(sel.lines)} of version ${sel.baseSequence}`),
        h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => { setHandEdit(null); setShowPage(false); setPending(null); want.current = 'source'; dispatch({type:'clear'}) }},'Change selection')),
      h('pre',{className:'wb-prop__sel', tabIndex:0, 'aria-label':`Selected text, ${linesLabel(sel.lines)}`},sel.text),
      h('label',{className:'wb-field__label', htmlFor:'wb-prop-ask'},'What should change?'),
      h('textarea',{id:'wb-prop-ask', ref:instructionBox, className:'wb-ask__input', value:state.instruction, maxLength:INSTRUCTION_LIMIT, disabled:busy || phase === 'stale' || phase === 'applied',
        placeholder:'For example: make this shorter', onChange:event => dispatch({type:'instruction', text:event.target.value})}),
      (phase === 'ready' || phase === 'failed' || phase === 'asking') && h('div',{className:'wb-ask__row'},
        h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy || !state.instruction.trim(), onClick:() => void propose()},phase === 'failed' ? 'Retry' : 'Get a proposal'),
        phase === 'asking' && h('button',{type:'button', className:'wb-btn', onClick:() => dispatch({type:'cancel'})},'Cancel'),
        h('span',{className:'wb-ask__note', role:'status'},phase === 'asking' ? 'Waiting for a proposal…' : ''))),
    state.notice && h('p',{className:'wb-ask__note', role:state.notice.tone === 'alert' ? 'alert' : 'status', 'data-propose-notice':''},state.notice.text),
    h('p',{className:'wb-ask__note', role:'status', hidden:!copied, 'data-propose-copied':''},copied ? 'Replacement copied.' : ''),
    reviewing && prop && h('div',{className:'wb-prop__step', 'data-propose-review':prop.changeId},
      h('h3',{className:'wb-prop__sub'},'Proposed change'),
      check?.unchanged && h('p',{className:'wb-ask__note', role:'status'},'The proposal is the same as the selection. There is nothing to apply.'),
      h(DiffRows,{before:sel.text, after:prop.replacement, label:'Proposed change'}),
      handEdit !== null ? h('div',{className:'wb-prop__step'},
          h('label',{className:'wb-field__label', htmlFor:'wb-prop-edit'},'Replacement text'),
          h('textarea',{id:'wb-prop-edit', className:'wb-prop__source wb-prop__source--edit', value:handEdit, autoFocus:true, onChange:event => setHandEdit(event.target.value)}),
          h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn wb-btn--go', onClick:takeEdited},'Use this text'),
            h('button',{type:'button', className:'wb-btn', onClick:() => setHandEdit(null)},'Cancel')))
        : h('div',{className:'wb-ask__row wb-prop__acts'},
          h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-propose-apply':'', disabled:busy || check?.unchanged, onClick:() => void apply()},
            phase === 'applying' ? 'Applying…' : phase === 'confirming' ? 'Retry' : 'Apply'),
          h(IconButton,{icon:'retry', label:'Regenerate', title:'Regenerate: ask for another proposal', disabled:busy || phase === 'confirming', onClick:() => void propose()}),
          h(IconButton,{icon:'edit', label:'Edit replacement', disabled:busy || phase === 'confirming', onClick:() => setHandEdit(prop.replacement)}),
          h(IconButton,{icon:copied ? 'done' : 'copy', label:'Copy replacement', onClick:() => void copy()}),
          h('button',{type:'button', className:'wb-btn', 'aria-pressed':showPage, onClick:() => setShowPage(value => !value)},'Show whole doc'),
          h('button',{type:'button', className:'wb-btn', disabled:busy || phase === 'confirming', onClick:() => { setShowPage(false); dispatch({type:'discard'}) }},'Discard')),
      showPage && check?.newText !== undefined && h('div',null,
        h('h3',{className:'wb-prop__sub'},`The whole doc after this change (not saved)`),
        h('pre',{className:'wb-prop__sel wb-prop__page', tabIndex:0, 'aria-label':'The whole doc after this change, read only', 'data-propose-preview':''},check.newText))),
    stale && h('div',{className:'wb-prop__box', role:'alert', 'data-propose-stale':''},
      h('p',{className:'wb-prop__lead'},'A newer version was saved since this change was proposed.'),
      h('p',{className:'wb-ask__note'},`Nothing was applied. The proposal was made on version ${sel.baseSequence}; the current version is ${stale.sequence}.`),
      h('div',{className:'wb-ask__row'},
        h('button',{type:'button', className:'wb-btn', onClick:() => setCompare(true)},'Compare'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', onClick:againOnLatest},'Propose again on the latest'),
        h(IconButton,{icon:copied ? 'done' : 'copy', label:'Copy replacement', onClick:() => void copy()}))),
    phase === 'applied' && h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn', onClick:() => { setBase(head); want.current = 'source'; dispatch({type:'restart'}) }},'Propose another change')),
    h('p',{className:'wb-ask__note'},`Nothing is sent until you press Get a proposal. The instruction, the selection and up to ${kib(ASK_LIMIT)} of the text around it go to the model configured for this profile${model ? ` (${model})` : ''}, with no tools. Nothing on the doc changes until you press Apply.`),
    !showDialog && dialog);
}

// Universal Propose change rail: works for Meadows files and Canvas documents (Markdown, HTML, Slides, Sheets).
// Accepts { itemId, title, revisionLabel, sourceText, languageHint?, maxBytes?, onCommit, onClose, api, caps?, capabilities? }.
// Uses POST /ask + ModelPicker when ask.models.v1 is offered; falls back to host.request('llm.oneshot').
export function UniversalProposeRail({itemId, title = 'Document', revisionLabel:initialRevLabel = 'v1', sourceText:initialSourceText = '', languageHint = '', maxBytes = PAGE_LIMIT, onCommit, onClose, api = null, caps = null, capabilities = null}) {
  const [base,setBase] = useState(() => ({revisionLabel:initialRevLabel, sourceText:canonical(initialSourceText)}));
  const [state,dispatch] = useReducer(proposalStep,null,() => initialProposal());
  const [handEdit,setHandEdit] = useState(null), [showAll,setShowAll] = useState(false), [copied,setCopied] = useState(false);
  const [offer,setOffer] = useState(() => (caps instanceof Set ? caps : null));
  const rootRef = useRef(null), [inlineStyle,setInlineStyle] = useState(false);
  const source = useRef(null), instructionBox = useRef(null), live = useRef(true), stateRef = useRef(state), want = useRef(null);
  stateRef.current = state;

  useLayoutEffect(() => {
    const node = rootRef.current, doc = node?.ownerDocument;
    if (!node || !doc?.head || node.getRootNode?.() !== doc) { setInlineStyle(true); return }
    return retainStyle(doc);
  },[]);

  useEffect(() => { if (caps instanceof Set) setOffer(caps) },[caps]);
  useEffect(() => {
    if (caps instanceof Set || !api) return;
    let on = true;
    const read = capabilities ? Promise.resolve().then(capabilities) : api.get('/capabilities',{include:'drive'}).then(out => negotiate(out).caps);
    read.then(found => { if (on && found instanceof Set) setOffer(found) },() => { if (on) setOffer(new Set()) });
    return () => { on = false };
  },[api,caps,capabilities]);

  const choosing = Boolean(api) && offer instanceof Set && offer.has(CAN_CHOOSE);
  const {models, chosen, chosenRef, choose:pick, relist} = useAskModel(api,choosing);
  const choose = useCallback(row => { pick(row); instructionBox.current?.focus() },[pick]);

  // Keep synced with incoming source while idle in selecting phase.
  useEffect(() => {
    if (state.phase === 'selecting') setBase({revisionLabel:initialRevLabel, sourceText:canonical(initialSourceText)});
  },[itemId,initialRevLabel,initialSourceText,state.phase]);

  useEffect(() => {
    live.current = true;
    (state.phase === 'selecting' ? source.current : instructionBox.current)?.focus();
    const drop = () => dispatch({type:'cancel'});
    const stops = [host.state.connectionId,host.state.profile].filter(atom => atom?.listen).map(atom => atom.listen(drop));
    return () => { live.current = false; stops.forEach(stop => stop()) };
  },[]);

  useEffect(() => {
    const box = source.current;
    if (!box) return;
    const fresh = () => dispatch({type:'dismiss'});
    box.addEventListener('select',fresh);
    return () => box.removeEventListener('select',fresh);
  },[state.phase === 'selecting']);

  useLayoutEffect(() => {
    const target = want.current === 'instruction' ? instructionBox.current : want.current === 'source' ? source.current : null;
    if (target) { want.current = null; target.focus() }
  });

  useEffect(() => { setCopied(false) },[state.proposal?.candidateDigest,state.phase]);

  const busy = isBusy(state), sel = state.selection, prop = state.proposal, check = state.check, phase = state.phase;
  const reviewing = phase === 'review' || phase === 'applying' || phase === 'confirming';
  const model = chosen?.model || (() => { try { return host.state.model?.get?.() || '' } catch { return '' } })();

  function takeSelection(selectWhole = false) {
    const box = source.current;
    if (!box) return;
    const startUnit = selectWhole ? 0 : box.selectionStart;
    const endUnit = selectWhole ? box.value.length : box.selectionEnd;
    const out = captureTextSelection({itemId, title, revisionLabel:base.revisionLabel, sourceText:base.sourceText, shownText:box.value, startUnit, endUnit});
    if (out.error) { dispatch({type:'refuse', message:out.message}); box.focus(); return }
    dispatch({type:'select', selection:out.selection});
    want.current = 'instruction';
  }

  async function propose() {
    const now = stateRef.current;
    if (!now.selection || isBusy(now) || !now.instruction.trim()) return;
    if (!ownerOk(host)) { dispatch({type:'refuse', message:`${UNAVAILABLE}. Nothing was sent.`}); return }
    const boundary = crypto.randomUUID();
    const built = buildUniversalProposeRequest({instruction:now.instruction, selection:now.selection, documentText:base.sourceText, boundary, languageHint});
    if (built.error) { dispatch({type:'refuse', message:`${built.message} Nothing was sent.`}); return }
    const turn = now.generation + 1, owner = ownerKey();
    dispatch({type:'ask', note:built.note});
    setHandEdit(null); setShowAll(false);
    const current = () => live.current && stateRef.current.generation === turn && stateRef.current.phase === 'asking' && owner === ownerKey() && ownerOk(host);

    let via = api && offer instanceof Set && offer.has(CAN_CHOOSE) ? chosenRef.current : null;
    if (api && offer instanceof Set && offer.has(CAN_CHOOSE) && !via) {
      try { via = pickModel(await loadModels(api)) } catch { via = null }
      if (!current()) return;
    }

    let result;
    try {
      result = via ? await api.post('/ask',{...built.request, provider:via.provider, model:via.model}) : await host.request('llm.oneshot',built.request);
    } catch (problem) {
      if (!current()) return;
      if (via && problem?.code === 'unknown_model') relist();
      const reason = via ? askRouteFailure(problem) : NO_MODEL;
      dispatch({type:'fail', generation:turn, message:reason || NO_MODEL});
      return;
    }
    if (!current()) return;
    const checked = validateUniversalReply(result?.text,{selection:now.selection, instruction:now.instruction, sourceText:base.sourceText, boundary, maxBytes});
    dispatch({type:'reply', generation:turn, check:checked, note:[built.note,checked.stripped ? 'A code fence the model put around its reply was removed.' : null].filter(Boolean).join(' ') || null,
      proposal:checked.ok ? makeUniversalProposal({selection:now.selection, replacement:checked.replacement, instruction:now.instruction, source:via ? `ask:${via.provider}/${via.model}` : 'llm.oneshot'}) : null});
  }

  function takeEdited() {
    const checked = validateUniversalEdited(handEdit,{selection:sel, sourceText:base.sourceText, maxBytes});
    if (!checked.ok) { dispatch({type:'refuse', message:checked.message}); return }
    dispatch({type:'edit', check:checked, proposal:makeUniversalProposal({selection:sel, replacement:checked.replacement, instruction:state.instruction})});
    setHandEdit(null);
  }

  async function apply() {
    const now = stateRef.current;
    if (!now.proposal || now.check?.unchanged || isBusy(now) || typeof onCommit !== 'function') return;
    if (!ownerOk(host)) { dispatch({type:'refused', message:`${UNAVAILABLE}. Nothing was applied.`}); return }
    const operationId = now.operationId ?? newOperationId();
    dispatch({type:'apply', operationId});
    try {
      const provenance = universalProvenanceFor(now.proposal);
      const out = await onCommit({nextText:now.check.newText, provenance, operationId, proposal:now.proposal});
      if (!live.current) return;
      const nextLabel = out?.revisionLabel ?? base.revisionLabel;
      const nextSource = typeof out?.sourceText === 'string' ? canonical(out.sourceText) : now.check.newText;
      setBase({revisionLabel:nextLabel, sourceText:nextSource});
      dispatch({type:'applied', result:{revisionLabel:nextLabel}, message:`Applied as ${nextLabel}.`});
    } catch (problem) {
      if (!live.current) return;
      if (problem?.code === 'stale_base') {
        dispatch({type:'refused', message:'A newer version was saved since this change was proposed. Close and reopen Propose change to apply on the latest version.'});
      } else {
        dispatch({type:'refused', message:`${problem?.message || "Couldn't apply the change."} Nothing was applied.`});
      }
    }
  }

  const copy = async () => { await writeClipboardText(prop?.replacement ?? ''); setCopied(true) };
  const key = event => {
    if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose?.() }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && event.target === instructionBox.current) { event.preventDefault(); void propose() }
  };

  return h('section',{ref:rootRef, className:'wb-ask wb-prop', 'aria-label':'Propose change', 'data-propose-universal':'', 'data-propose-phase':phase, onKeyDown:key},
    inlineStyle && h('style',null,css),
    h('div',{className:'wb-ask__head'},
      h('h2',{className:'wb-ask__title'},'Propose change ',h('small',null,'· Review first')),
      h(IconButton,{icon:'close', label:'Close', onClick:() => onClose?.()})),
    phase === 'selecting' && h('div',{className:'wb-prop__step'},
      h('p',{className:'wb-ask__note'},`Select the text to change in ${base.revisionLabel}${languageHint ? ` (${languageHint})` : ''}.`),
      h('label',{className:'wb-field__label', htmlFor:'wb-uprop-source'},'Select the text to change'),
      h('textarea',{id:'wb-uprop-source', ref:node => { source.current = node; guardSource(node) }, className:'wb-prop__source', 'aria-readonly':'true', value:base.sourceText, onChange:() => {}, spellCheck:false, autoComplete:'off', 'data-propose-source':base.revisionLabel}),
      h('div',{className:'wb-ask__row'},
        h('button',{type:'button', className:'wb-btn wb-btn--go', onClick:() => takeSelection(false)},'Use selection'),
        h('button',{type:'button', className:'wb-btn', disabled:!base.sourceText.length, onClick:() => takeSelection(true)},'Select whole document'))),
    sel && phase !== 'selecting' && h('div',{className:'wb-prop__step', 'data-propose-selection':`${sel.start}-${sel.end}`},
      h('div',{className:'wb-ask__row'},
        h('p',{className:'wb-ask__note', style:{flex:1}},`Selected: ${linesLabel(sel.lines)} of ${sel.revisionLabel}`),
        h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => { setHandEdit(null); setShowAll(false); want.current = 'source'; dispatch({type:'clear'}) }},'Change selection')),
      h('pre',{className:'wb-prop__sel', tabIndex:0, 'aria-label':`Selected text, ${linesLabel(sel.lines)}`},sel.text),
      h('label',{className:'wb-field__label', htmlFor:'wb-uprop-ask'},'What should change?'),
      h('textarea',{id:'wb-uprop-ask', ref:instructionBox, className:'wb-ask__input', value:state.instruction, maxLength:INSTRUCTION_LIMIT, disabled:busy || phase === 'applied',
        placeholder:'For example: tighten the opening paragraph', onChange:event => dispatch({type:'instruction', text:event.target.value})}),
      (phase === 'ready' || phase === 'failed' || phase === 'asking') && h('div',{className:'wb-ask__row'},
        models?.models?.length > 0 && h(ModelPicker,{list:models, chosen, onChoose:choose, disabled:busy}),
        h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy || !state.instruction.trim(), onClick:() => void propose()},phase === 'failed' ? 'Retry' : 'Get a proposal'),
        phase === 'asking' && h('button',{type:'button', className:'wb-btn', onClick:() => dispatch({type:'cancel'})},'Cancel'),
        h('span',{className:'wb-ask__note', role:'status'},phase === 'asking' ? 'Waiting for a proposal…' : ''))),
    state.notice && h('p',{className:'wb-ask__note', role:state.notice.tone === 'alert' ? 'alert' : 'status', 'data-propose-notice':''},state.notice.text),
    h('p',{className:'wb-ask__note', role:'status', hidden:!copied, 'data-propose-copied':''},copied ? 'Replacement copied.' : ''),
    reviewing && prop && h('div',{className:'wb-prop__step', 'data-propose-review':prop.changeId},
      h('h3',{className:'wb-prop__sub'},'Proposed change'),
      check?.unchanged && h('p',{className:'wb-ask__note', role:'status'},'The proposal is the same as the selection. There is nothing to apply.'),
      h(DiffRows,{before:sel.text, after:prop.replacement, label:'Proposed change'}),
      handEdit !== null ? h('div',{className:'wb-prop__step'},
          h('label',{className:'wb-field__label', htmlFor:'wb-uprop-edit'},'Replacement text'),
          h('textarea',{id:'wb-uprop-edit', className:'wb-prop__source wb-prop__source--edit', value:handEdit, autoFocus:true, onChange:event => setHandEdit(event.target.value)}),
          h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn wb-btn--go', onClick:takeEdited},'Use this text'),
            h('button',{type:'button', className:'wb-btn', onClick:() => setHandEdit(null)},'Cancel')))
        : h('div',{className:'wb-ask__row wb-prop__acts'},
          h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-propose-apply':'', disabled:busy || check?.unchanged, onClick:() => void apply()},
            phase === 'applying' ? 'Applying…' : 'Apply'),
          h(IconButton,{icon:'retry', label:'Regenerate', title:'Regenerate: ask for another proposal', disabled:busy, onClick:() => void propose()}),
          h(IconButton,{icon:'edit', label:'Edit replacement', disabled:busy, onClick:() => setHandEdit(prop.replacement)}),
          h(IconButton,{icon:copied ? 'done' : 'copy', label:'Copy replacement', onClick:() => void copy()}),
          h('button',{type:'button', className:'wb-btn', 'aria-pressed':showAll, onClick:() => setShowAll(value => !value)},'Show full text'),
          h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => { setShowAll(false); dispatch({type:'discard'}) }},'Discard')),
      showAll && check?.newText !== undefined && h('div',null,
        h('h3',{className:'wb-prop__sub'},'Full document after this change (not saved)'),
        h('pre',{className:'wb-prop__sel wb-prop__page', tabIndex:0, 'aria-label':'Full document after this change, read only', 'data-propose-preview':''},check.newText))),
    phase === 'applied' && h('div',{className:'wb-ask__row'},h('button',{type:'button', className:'wb-btn', onClick:() => { want.current = 'source'; dispatch({type:'restart'}) }},'Propose another change')),
    h('p',{className:'wb-ask__note'},`Nothing is sent until you press Get a proposal. The instruction, the selection and up to ${kib(ASK_LIMIT)} of surrounding text go to the selected model${model ? ` (${model})` : ''}, with no tools. Nothing changes until you press Apply.`));
}
