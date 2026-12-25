// "Continue in chat": hand one exact revision to the native chat composer as a reference, and answer the
// app when a message carrying a Page reference is sent. Pure (the host and the api are passed in), so both
// halves are tested without an app. See ../../CONTRACT.md, "Continue in native chat".
import { ownerOk, sameOwner } from './api.mjs';
import { revisionLabel } from './ask.mjs';
import { CAP, negotiate } from './caps.mjs';
import { isVideo } from './video-state.mjs';

// The app's contribution area for reference resolvers. Not imported from the SDK, so an app without it
// still loads this plugin.
export const WORK_REFS_AREA = 'composer.workRefs';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/, PAGE_ID = /^pg_[0-9a-f]{32}$/, REVISION_ID = /^rev_[0-9a-f]{32}$/;
const SPACE_ID = /^(sp|fd)_[0-9a-f]{32}$/, FILE_ID = /^fl_[a-zA-Z0-9_-]{4,64}$/, BOOK_ID = /^bk_[0-9a-f]{32}$/;
const VERSION = /^v([1-9][0-9]{0,5})$/;

// The app supports it when its composer takes a reference and a plugin can open a new chat draft.
export const canContinueInChat = host => typeof host?.composer?.attachWorkRef === 'function' && typeof host?.newChat === 'function';

// An Ask subject → the reference the composer accepts (`@work:<kind>:<id>:<revision>`), or null when the
// subject does not name one exact revision in that grammar. Never a neighbouring revision.
export function workRefFor(subject) {
  if (!subject || typeof subject.id !== 'string' || typeof subject.revision !== 'string') return null;
  if (subject.kind === 'canvas') {
    const match = /^canvas:v([1-9][0-9]{0,3})$/.exec(subject.revision);
    return match && subject.id.length <= 64 && SLUG.test(subject.id) ? {kind:'canvas', id:subject.id, revision:`v${match[1]}`} : null;
  }
  if (subject.kind === 'page') return PAGE_ID.test(subject.id) && REVISION_ID.test(subject.revision) ? {kind:'page', id:subject.id, revision:subject.revision} : null;
  if (subject.kind === 'space') {
    const match = VERSION.exec(subject.revision);
    return match && SPACE_ID.test(subject.id) ? {kind:'space', id:subject.id, revision:`v${match[1]}`} : null;
  }
  if (subject.kind === 'file') {
    const match = /^(?:file:)?v([1-9][0-9]{0,5})$/.exec(subject.revision);
    return match && FILE_ID.test(subject.id) ? {kind:'file', id:subject.id, revision:`v${match[1]}`} : null;
  }
  if (subject.kind === 'book') {
    const match = VERSION.exec(subject.revision);
    return match && BOOK_ID.test(subject.id) ? {kind:'book', id:subject.id, revision:`v${match[1]}`} : null;
  }
  return null;
}

// Whether a chat of `owner` may be handed what this api reads.
const mayUse = (api, owner) => api.forChat ? api.forChat(owner) : sameOwner(owner,api.owner?.());

// What the app is given for `@work:page:<id>:<revision>` when the message is sent: the Markdown of exactly
// that revision, read through the backend of the chat's own connection (local or remote), default profile, and
// only while this window is on that same owner. Null for anything else; the app then sends nothing. `api.get`
// checks the owner when it starts and again when the answer arrives.
// Asked at send time, every time: the backend must offer composer.work-ref.v1 now (a disabled, missing or
// older backend does not), and the context route answers only for a Page that is not in the Trash, so a
// queued message for work that was removed resolves to nothing. No answer is kept between sends.
export function pageWorkRefResolver(api) {
  return {kind:'page', async resolve(ref, owner) {
    try {
      if (ref?.kind !== 'page' || !PAGE_ID.test(ref.id ?? '') || !REVISION_ID.test(ref.revision ?? '')) return null;
      if (!api.ownerOk() || !mayUse(api,owner)) return null;
      if (!negotiate(await api.get('/capabilities')).caps.has(CAP.workRef)) return null;
      const row = await api.get(`/context/pages/${ref.id}/revisions/${ref.revision}`);
      if (row?.pageId !== ref.id || row.revisionId !== ref.revision || typeof row.title !== 'string' || typeof row.markdown !== 'string' || !row.markdown.trim()) return null;
      return {title:row.title, text:`# ${row.title}\n\n${row.markdown}`, ...(typeof row.digest === 'string' ? {digest:row.digest} : {})};
    } catch { return null }
  }};
}

export function spaceWorkRefResolver(api) {
  return {kind:'space', async resolve(ref, owner) {
    try {
      if (ref?.kind !== 'space' || !SPACE_ID.test(ref.id ?? '')) return null;
      if (!api.ownerOk() || !mayUse(api,owner)) return null;
      const caps = negotiate(await api.get('/capabilities',{include:'drive'})).caps;
      if (!caps.has(CAP.workRef) && !caps.has(CAP.drive)) return null;
      const row = await api.get(`/drive/spaces/${encodeURIComponent(ref.id)}/context`);
      const text = typeof row?.compiledText === 'string' ? row.compiledText : '';
      if (typeof row?.title !== 'string' || !text.trim()) return null;
      return {title:row.title, text, ...(typeof row.digest === 'string' ? {digest:row.digest} : {})};
    } catch { return null }
  }};
}

// A row of Artifacts' list, as it stands now → the reference the composer accepts, or null.
export function attachRef(item) {
  if (!item) return null;
  const v = n => `v${Number(n) >= 1 ? Math.trunc(Number(n)) : 1}`;
  if (item.kind === 'page') return workRefFor({kind:'page', id:item.id, revision:item.head});
  if (item.kind === 'canvas') return workRefFor({kind:'canvas', id:item.id, revision:`canvas:${v(item.publication ? 1 : item.latest ?? item.revision)}`});
  if (item.kind === 'file') return workRefFor({kind:'file', id:item.id, revision:v(item.headVersion)});
  return workRefFor({kind:item.kind === 'folder' ? 'space' : item.kind, id:item.id, revision:'v1'});
}

// A film, a picture or any other file with no words in it: what it is, and where a film lies, so Hermes can open it.
async function aboutFile(api, id, version, title, filename, owner) {
  const film = isVideo({kind:'file', filename}) ? await api.get(`/drive/files/${encodeURIComponent(id)}/video`,{version}).catch(() => null) : null;
  const known = value => value !== null && value !== undefined && value !== '';
  // A film on the home computer has no path the chat's own computer could open.
  const home = api.home?.(), far = home && home.id !== owner?.connectionId ? home.label : null;
  if (film?.path) return [`“${title}” is a film kept in Artifacts, version ${version}. It holds no text.`,
    far ? `It lies on ${far}, so it cannot be opened from this computer.` : `File: ${film.path}`,
    known(film.duration) && `Length: ${Math.round(film.duration * 10) / 10} seconds`,
    known(film.width) && known(film.height) && `Size: ${film.width} by ${film.height}${known(film.fps) ? `, ${Math.round(film.fps * 100) / 100} frames a second` : ''}`,
    `Sound: ${film.sound ? 'yes' : 'no'}`,
    !far && film.project?.exists && `Project folder: ${film.project.path}`].filter(Boolean).join('\n');
  return `“${title}” is a file kept in Artifacts (${filename || 'no file name'}), version ${version}. No text could be read from it.`;
}

export function fileWorkRefResolver(api) {
  return {kind:'file', async resolve(ref, owner) {
    try {
      if (ref?.kind !== 'file' || !FILE_ID.test(ref.id ?? '')) return null;
      const match = /^v?([1-9][0-9]{0,5})$/.exec(String(ref.revision ?? ''));
      if (!match) return null;
      if (!api.ownerOk() || !mayUse(api,owner)) return null;
      const caps = negotiate(await api.get('/capabilities',{include:'drive'})).caps;
      if (!caps.has(CAP.workRef) && !caps.has(CAP.drive)) return null;
      const row = await api.get(`/context/files/${encodeURIComponent(ref.id)}/revisions/${match[1]}`);
      if (typeof row?.title !== 'string' || typeof row?.text !== 'string') return null;
      const text = row.text.trim() ? row.text : await aboutFile(api,ref.id,Number(match[1]),row.title,row.filename,owner);
      return {title:row.title, text, ...(typeof row.digest === 'string' ? {digest:row.digest} : {})};
    } catch { return null }
  }};
}

export function bookWorkRefResolver(api) {
  return {kind:'book', async resolve(ref, owner) {
    try {
      if (ref?.kind !== 'book' || !BOOK_ID.test(ref.id ?? '')) return null;
      if (!api.ownerOk() || !mayUse(api,owner)) return null;
      const caps = negotiate(await api.get('/capabilities',{include:'drive'})).caps;
      if (!caps.has(CAP.workRef) && !caps.has(CAP.drive)) return null;
      const row = await api.get(`/context/books/${encodeURIComponent(ref.id)}`);
      if (typeof row?.title !== 'string' || typeof row?.text !== 'string' || !row.text.trim()) return null;
      return {title:row.title, text:row.text, ...(typeof row.digest === 'string' ? {digest:row.digest} : {})};
    } catch { return null }
  }};
}

export const allWorkRefResolvers = api => [
  {id:'work-refs', resolver:pageWorkRefResolver(api)},
  {id:'work-refs-space', resolver:spaceWorkRefResolver(api)},
  {id:'work-refs-file', resolver:fileWorkRefResolver(api)},
  {id:'work-refs-book', resolver:bookWorkRefResolver(api)}
];

const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

// Open a new chat draft and put the reference (and the unsent question) in it. It never sends: the user
// presses Enter in the chat. The app's composer answers for the new draft only once it is on screen, so the
// attach is retried for a short while; if it is never taken, nothing was changed but an empty draft.
// → {ok:true, carried} (carried:false when the question could not be put in the draft), or {ok:false, reason}.
export async function continueInChat(host, {subject, question = ''}, {attempts = 25, wait = 120, sleep = pause} = {}) {
  const ref = workRefFor(subject);
  if (!canContinueInChat(host) || !ref) return {ok:false, reason:'unsupported'};
  if (!ownerOk(host)) return {ok:false, reason:'owner'};
  try { host.newChat() } catch { return {ok:false, reason:'draft'} }
  let attached = false;
  for (let turn = 0; turn < attempts && !attached; turn++) {
    if (turn) await sleep(wait);
    if (!ownerOk(host)) return {ok:false, reason:'owner'};
    try { attached = (await host.composer.attachWorkRef('new',{...ref, title:subject.title, label:revisionLabel(subject)})) === true } catch { attached = false }
  }
  if (!attached) return {ok:false, reason:'attach'};
  const words = String(question ?? '').trim();
  let carried = true;
  if (words) { try { carried = (await host.composer.insertText('new',words,{mode:'inline'})) === true } catch { carried = false } }
  try { host.composer.focus?.('new') } catch { /* focus is a courtesy */ }
  return {ok:true, carried};
}

// Open a new chat draft holding `text`, with nothing attached. Never sent, as above. → whether the composer took it.
export const canDraftInChat = host => typeof host?.composer?.insertText === 'function' && typeof host?.newChat === 'function';
// Into the chat already on screen (the side panel is beside one), else as a new draft.
export async function sayInChat(host, text, {mode = 'block'} = {}) {
  try {
    if (ownerOk(host) && await host.composer?.insertText?.(null,text,{mode}) === true) { try { host.composer.focus?.(null) } catch { /* focus is a courtesy */ } return true }
  } catch { /* no composer on screen */ }
  return draftInChat(host,text,{mode});
}
export async function draftInChat(host, text, {mode = 'block', attempts = 25, wait = 120, sleep = pause} = {}) {
  if (!canDraftInChat(host) || !ownerOk(host)) return false;
  try { host.newChat() } catch { return false }
  for (let turn = 0; turn < attempts; turn++) {
    if (turn) await sleep(wait);
    if (!ownerOk(host)) return false;
    try {
      if ((await host.composer.insertText('new',text,{mode})) === true) {
        try { host.composer.focus?.('new') } catch { /* focus is a courtesy */ }
        return true;
      }
    } catch { /* not on screen yet */ }
  }
  return false;
}

// A failed hand-off is told in the rail, and the question is kept. Opening the draft leaves the page the
// rail is on, so what to say is held here until that rail (or the one mounted when the user is brought
// back) picks it up. One entry, for one exact subject, taken once.
// Filed under the owner too, so a question held for one gateway's Page is never put back on another's.
let carriedBack = null;
export const keepForRail = (subject, question, notice, owner = '') => { carriedBack = {owner, kind:subject.kind, id:subject.id, revision:subject.revision, question, notice} };
export function takeForRail(subject, owner = '') {
  const hit = carriedBack && subject && carriedBack.owner === owner && carriedBack.kind === subject.kind && carriedBack.id === subject.id && carriedBack.revision === subject.revision ? carriedBack : null;
  if (!hit) return null;
  carriedBack = null;
  return {kind:hit.kind, id:hit.id, revision:hit.revision, question:hit.question, notice:hit.notice};
}
