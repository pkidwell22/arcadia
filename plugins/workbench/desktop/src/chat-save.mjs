// Saving from chat: "Save to Docs" on a finished HTML preview and "Save as Doc" on a completed reply.
// The app builds and freezes the snapshot at the click (CONTRACT.md, section 5); this module turns it into one
// idempotent request and reads the answer. Pure apart from the api and host passed in, so it is unit tested.
import { ownerOf, ownerOk, sameOwner } from './api.mjs';
import { sha256Hex } from './sha256.mjs';

// The app's contribution areas. Not imported from the SDK, so an app without them still loads this plugin.
export const PREVIEW_ACTIONS_AREA = 'chat.previewActions';
export const MESSAGE_ACTIONS_AREA = 'chat.messageActions';
export const CANVAS_LIMIT = 512 * 1024;
export const TITLE_MAX = 100;
const UNSAFE = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const SESSION = /^[A-Za-z0-9_-]{1,120}$/, MESSAGE_KEY = /^[A-Za-z0-9_.:-]{1,160}$/;
const encoder = new TextEncoder();
export const utf8Bytes = text => encoder.encode(String(text ?? '')).length;

// A plain title the backend and the Canvas writer accept: no control or bidi characters, one line, at most
// 100 code points, never empty (`fallback` then).
export function cleanTitle(raw, fallback = 'Untitled') {
  const text = String(raw ?? '').replace(UNSAFE,' ').replace(/\s+/g,' ').trim();
  const points = [...text];
  const clamped = points.length > TITLE_MAX ? points.slice(0,TITLE_MAX - 1).join('').trimEnd() + '…' : text;
  return clamped || fallback;
}

// Inline Markdown reduced to its words: links and images to their text, code and emphasis marks dropped.
const inlineText = line => line
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1')
  .replace(/`+([^`]*)`+/g,'$1')
  .replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g,'$2')
  .replace(/<[^>]*>/g,'');

// The response's first heading, else its first line of text, as a title. Fenced code is skipped.
export function titleFromMarkdown(markdown, fallback = 'Saved from chat') {
  const lines = String(markdown ?? '').replace(/\r\n?/g,'\n').split('\n');
  let fence = null, firstLine = null;
  for (const line of lines) {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) { if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null; continue }
    if (open) { fence = open[1]; continue }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading && inlineText(heading[1]).trim()) return cleanTitle(inlineText(heading[1]),fallback);
    if (heading) continue;   // an empty heading names nothing
    if (firstLine === null && line.trim() && !/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      firstLine = inlineText(line.replace(/^\s{0,3}(>\s?)+/,'').replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/,''));
    }
  }
  return cleanTitle(firstLine ?? '',fallback);
}

// Save to Docs is idempotent per preview occurrence: the operation ID is derived from the frozen snapshot
// (stored session, the occurrence of this preview and its selected version, and the SHA-256 of the exact bytes),
// so pressing it again, a lost reply or a relaunch reaches the same artifact and revision. "Save a copy" is the
// only way to a second one, and it uses a fresh random ID.
export function previewOperationId(snapshot) {
  const material = JSON.stringify([String(snapshot?.storedSessionId ?? ''),String(snapshot?.occurrenceKey ?? ''),sha256Hex(snapshot?.source ?? '')]);
  return 'op-' + sha256Hex(material).slice(0,40);
}

// The chat's owner (as the app froze it in the snapshot) is this window's owner: the default profile on the
// same connection, local or remote. The save goes to that connection's backend, which holds the session.
const ownChat = (host, snapshot) => ownerOk(host) && sameOwner(snapshot?.owner,ownerOf(host));

// What the app is told per area: offered only for a complete snapshot of the right shape, from the default
// profile of this window's connection, while this window is still on that owner. The app also refuses streaming, non-HTML and
// sessionless output; this is the plugin's own check, not a substitute for it.
export function canSavePreview(host, snapshot) {
  return Boolean(snapshot && snapshot.kind === 'preview' && snapshot.format === 'html' && snapshot.complete === true
    && typeof snapshot.source === 'string' && snapshot.source.trim() && SESSION.test(snapshot.storedSessionId ?? '')
    && typeof snapshot.occurrenceKey === 'string' && snapshot.occurrenceKey && ownChat(host,snapshot));
}
export function canSaveMessage(host, snapshot) {
  return Boolean(snapshot && snapshot.kind === 'message' && snapshot.format === 'markdown' && snapshot.complete === true
    && typeof snapshot.source === 'string' && snapshot.source.trim() && SESSION.test(snapshot.storedSessionId ?? '')
    && ownChat(host,snapshot));
}

// The body a Page gets: the selected text when the app passed one, else the whole response. Markdown only.
export const pageBodyOf = snapshot => (typeof snapshot?.selectionText === 'string' && snapshot.selectionText.trim() ? snapshot.selectionText : String(snapshot?.source ?? ''));
export const savesSelection = snapshot => pageBodyOf(snapshot) !== String(snapshot?.source ?? '');

// Where a Page saved from chat came from, in the backend's allow-listed shape.
export function pageProvenance(snapshot) {
  const key = snapshot?.messageKey;
  return {kind:'chat-response', storedSessionId:snapshot.storedSessionId, ...(typeof key === 'string' && MESSAGE_KEY.test(key) ? {messageKey:key} : {})};
}

const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
// A reply that never arrived is not a failure yet: ask again with the same operation ID, which can only
// answer the one save it names. Only `offline` (no answer at all) is retried here.
export const LOST_REPLY_WAITS = [300,900,2000];

// One request, retried with the SAME operation ID while its answer is lost. `onChecking` is called once, the
// first time an answer goes missing. → {ok:true, value, lost} | {ok:false, problem, lost}
export async function sendOnce(send, {onChecking, sleep = pause, waits = LOST_REPLY_WAITS} = {}) {
  let lost = false;
  for (let attempt = 0; ; attempt++) {
    try { return {ok:true, value:await send(), lost} }
    catch (problem) {
      if (problem?.code === 'offline' && attempt < waits.length) {
        if (!lost) onChecking?.();
        lost = true;
        await sleep(waits[attempt]);
        continue;
      }
      return {ok:false, problem, lost};
    }
  }
}

// Plain words for each refusal of a save. The preview stays as it was in every case.
export function saveProblemText(problem, what = 'artifact') {
  const code = problem?.code;
  if (code === 'size_limit') return what === 'artifact' ? 'This preview is larger than 512 KiB, so it can’t be saved to Docs.' : 'This text is larger than 256 KiB, so it can’t be saved as a doc.';
  if (code === 'unsupported_owner' || code === 'owner_changed' || code === 'missing_backend') return what === 'artifact' ? 'Saving to Docs isn’t available on this connection.' : 'Artifacts isn’t available on this connection.';
  if (code === 'busy') return what === 'artifact' ? 'Docs are busy. Try again in a moment.' : 'Artifacts is busy. Try again in a moment.';
  if (code === 'offline') return 'Couldn’t confirm the save. Try again; it won’t be saved twice.';
  if (code === 'stale_base') return 'That doc changed since this dialog opened. Close and try again, or save as a new doc.';
  if (code === 'receipt_mismatch') return 'An earlier try of this save went through with other details. Close this and look in Artifacts.';
  if (code === 'invalid_input' && typeof problem?.message === 'string' && problem.message) return problem.message;
  return 'Couldn’t save it.';
}

// POST /canvas/save. `title` is already clean. A client-side size check spares the request.
export async function saveArtifact(api, snapshot, title, {operationId = previewOperationId(snapshot), canvasId = null, expectedRevision = null, folderId = null, ...options} = {}) {
  if (utf8Bytes(snapshot.source) > CANVAS_LIMIT) return {ok:false, problem:{code:'size_limit'}, lost:false};
  const body = {
    operationId,
    session:snapshot.storedSessionId,
    title,
    html:snapshot.source,
    ...(canvasId ? {canvasId} : {}),
    ...(Number.isSafeInteger(expectedRevision) ? {expectedRevision} : {}),
    ...(folderId ? {folderId} : {})
  };
  return sendOnce(() => api.post('/canvas/save',body),options);
}

// create_page with the chat provenance, then the Page read back before it is announced.
export async function savePage(api, snapshot, {title, parentId = null, operationId, ...options}) {
  const body = {title, parentId, markdown:pageBodyOf(snapshot), provenance:pageProvenance(snapshot)};
  const sent = await sendOnce(() => api.command('create_page',body,operationId),options);
  if (!sent.ok) return sent;
  try { return {...sent, node:await api.node(sent.value.nodeId)} }
  catch { return {...sent, node:null} }   // saved; the read-back can be retried by opening it
}
