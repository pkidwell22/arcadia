// Sites: HTML files in Arcadia, treated as pages you open and use rather than files you inspect. The pure parts live
// here (no React), so the unit tests import them directly: which Arcadia items are sites, the Sites / Files filter split,
// the widths a site can be shown at, the revision list, and the one set of frame attributes every site frame uses.
import { bytesLabel } from './drive-api.mjs';
import { PAGE_SANDBOX, isHtmlFile, pageDocument, sealedDocument } from './html-page.mjs';
import { pageColor } from './site-broker.mjs';
import { POINT_TAG } from './site-point.mjs';
import { siteTag } from './site-script.mjs';
import { VIDEOS_KIND, isVideo } from './video-state.mjs';

export const SITE_LABEL = 'Site';
export const SITES_KIND = 'site';

// An Arcadia item is a site when it is a file that is HTML by its name or type (html-page.mjs).
export const isSite = item => Boolean(item && item.kind === 'file' && isHtmlFile(item));

// The backend knows files, not sites: the Sites and Files pills both read its `file` list and split it here.
// Docs are what was written here (`page`) and what Hermes made (`canvas`, but for decks and sheets), which the backend lists apart.
export const DOCS_KIND = 'page';
export const isDoc = item => item?.kind === 'page' || (item?.kind === 'canvas' && !['slides','deck','sheet','spreadsheet'].includes(item.subtype));
export const serverKind = kind => (kind === SITES_KIND || kind === VIDEOS_KIND ? 'file' : kind === DOCS_KIND ? 'all' : kind);
export function filterByKind(items, kind) {
  const rows = Array.isArray(items) ? items : [];
  if (kind === SITES_KIND) return rows.filter(isSite);
  if (kind === VIDEOS_KIND) return rows.filter(isVideo);
  if (kind === DOCS_KIND) return rows.filter(isDoc);
  if (kind === 'file') return rows.filter(item => item?.kind === 'file' && !isSite(item) && !isVideo(item));
  return rows;
}

// Pill counts with sites taken out of Files. `items` is everything the backend answered for this view (all kinds, or
// all files for the Sites and Files pills), `known` the site count kept from the last All read.
// Films are taken out the same way; without one there is nothing to say of them.
export function splitCounts(counts, items, kind, known = null, knownFilms = null) {
  const out = {...(counts ?? {})};
  const listedAllFiles = kind === 'all' || kind === DOCS_KIND || kind === SITES_KIND || kind === VIDEOS_KIND || kind === 'file';
  const sites = listedAllFiles ? (Array.isArray(items) ? items.filter(isSite).length : 0) : (typeof known === 'number' ? known : null);
  out.site = sites;
  if (typeof out.file === 'number' && typeof sites === 'number') out.file = Math.max(0,out.file - sites);
  const films = listedAllFiles ? (Array.isArray(items) ? items.filter(isVideo).length : 0) : knownFilms;
  if (films > 0) { out.video = films; if (typeof out.file === 'number') out.file = Math.max(0,out.file - films) }
  return out;
}

// The widths a site is shown at. Full is edge to edge (no width).
export const VIEWPORTS = [
  {id:'phone', label:'Phone', width:390},
  {id:'tablet', label:'Tablet', width:820},
  {id:'full', label:'Full', width:null}
];
export const viewportWidth = id => VIEWPORTS.find(row => row.id === id)?.width ?? null;
export const isViewport = id => VIEWPORTS.some(row => row.id === id);

// The width a thumbnail lays the page out at before it is scaled down to the card.
export const THUMB_WIDTH = 1280;
export const THUMB_HEIGHT = 800;
export const thumbScale = boxWidth => (Number.isFinite(boxWidth) && boxWidth > 0 ? Math.min(1,boxWidth / THUMB_WIDTH) : 0);

// A frame made from text has no address of its own, so `#score` in it means a place in the app's page, and the browser
// refuses to go there. This keeps a link within the page in the page: the address part, `hashchange` and `:target` work
// as they would on a site of its own. A link the page handles itself is left to it.
export const JUMP_TAG = `<script>(${(function () {
  window.addEventListener('click',event => {
    const href = event.target.closest?.('a[href]')?.getAttribute('href') ?? '';
    if (!href.startsWith('#') || event.defaultPrevented || event.button !== 0) return;
    event.preventDefault();
    if (href === '#' || href === '#top' && !document.getElementById('top')) { location.hash = ''; window.scrollTo(0,0) }
    else if (location.hash === href) document.querySelector(':target')?.scrollIntoView();
    else location.hash = href;
  });
}).toString()})()</script>`;

// Where the page was scrolled to, told to its host as it moves, so that a new version of it opens at the same place
// instead of at its top. A page that grows as it loads is followed for a moment, until it is long enough or is scrolled by hand.
const placeTag = y => `<script>(${(function (from) {
  let told = 0, wanted = from;
  const tell = () => { told = 0; parent.postMessage({hermesPlace:Math.round(window.scrollY)},'*') };
  window.addEventListener('scroll',() => { told = told || setTimeout(tell,120) },{passive:true});
  if (!wanted) return;
  const stop = () => { wanted = 0 }, until = Date.now() + 3000;
  for (const type of ['wheel','pointerdown','keydown','touchstart']) window.addEventListener(type,stop,{once:true, passive:true});
  const go = () => { if (!wanted || Date.now() > until) return; window.scrollTo({top:wanted, behavior:'instant'}); if (Math.abs(window.scrollY - wanted) > 2 || document.readyState !== 'complete') setTimeout(go,60) };
  document.addEventListener('DOMContentLoaded',go);
}).toString()})(${Math.max(0,Math.round(Number(y) || 0))})</script>`;

// Every frame a site is drawn in (the view, the code preview, a history preview, a thumbnail) takes exactly these:
// the sandbox and the no-network policy of html-page.mjs. A page of a folder site (`page`, site-broker.mjs) also gets
// the script that asks its host for the folder's files; the frame itself is no looser for it. A page that asks for data
// of the owner's accounts (page.nonce) is shown in the tighter frame of html-page.mjs.
// place: the scroll position to open at (the view only, which can also be pointed at: site-point.mjs).
export function siteFrameProps(text, title, page = null, place = null) {
  const extra = JUMP_TAG + (place === null || page?.nonce ? '' : placeTag(place) + POINT_TAG) + (page ? siteTag(page) : '');
  return {sandbox:PAGE_SANDBOX, referrerPolicy:'no-referrer', srcDoc:page?.nonce ? sealedDocument(text,extra,page.nonce,pageColor(text)) : pageDocument(text,extra), title:String(title || 'Site')};
}

const REASONS = {upload:'Uploaded', create:'Uploaded', restore:'Restored', proposal:'Applied a proposed change', edit:'Edited'};
export const revisionReason = row => REASONS[String(row?.reason ?? '').toLowerCase()] ?? 'Edited';

// The revisions the backend lists for a file → rows for the History panel, newest first.
export function revisionRows(revisions, headVersion) {
  return (Array.isArray(revisions) ? revisions : [])
    .filter(row => Number.isSafeInteger(row?.version) && row.version > 0)
    .map(row => ({
      version:row.version,
      createdAt:typeof row.createdAt === 'number' ? row.createdAt : null,
      size:bytesLabel(row.sizeBytes),
      reason:revisionReason(row),
      restoredFrom:Number.isSafeInteger(row.provenance?.restoredFrom) ? row.provenance.restoredFrom : null,
      current:row.version === headVersion
    }))
    .sort((a,b) => b.version - a.version);
}

// The file name a site downloads as.
export function siteFileName(file) {
  const name = String(file?.filename ?? '').trim();
  if (name) return name;
  const base = String(file?.title ?? 'site').trim().replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/^-+|-+$/g,'') || 'site';
  return /\.html?$/i.test(base) ? base : `${base}.html`;
}
