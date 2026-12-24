// What Artifacts calls an item and which icon it wears, by kind and subtype. No React, so the unit tests import it.
import { DOCS_KIND, SITES_KIND, SITE_LABEL, isDoc, isSite } from './sites.mjs';
import { VIDEOS_KIND, VIDEO_LABEL, isVideo } from './video-state.mjs';

// The kinds Artifacts can be looked at by, on its own page and in the app's Browser.
// `quiet`: offered only while there is one, or while it is the filter in use.
export const KIND_PILLS = [
  {id:'all', label:'All'},
  {id:DOCS_KIND, label:'Docs', quiet:true},
  {id:SITES_KIND, label:'Sites'},
  {id:VIDEOS_KIND, label:'Videos', quiet:true},
  {id:'slides', label:'Decks', quiet:true},
  {id:'sheet', label:'Sheets', quiet:true},
  {id:'book', label:'Books'},
  {id:'file', label:'Files'}
];

// The orders of a list, the newest first in the three that are dates. `cap`: only where the backend knows it.
export const SORT_OPTIONS = [
  {id:'modified', label:'Updated'},
  {id:'created', label:'Created', cap:'drive.dates.v1'},
  {id:'opened', label:'Opened', cap:'drive.dates.v1'},
  {id:'name', label:'Name'},
  {id:'type', label:'Type'}
];
export const sortsFor = caps => SORT_OPTIONS.filter(option => !option.cap || caps?.has?.(option.cap));

// The date a row shows: the one the list is in order of. `word` says which when it is not the last change.
export function dateShown(item, sort) {
  if (sort === 'created') return {word:'Created', at:item?.createdAt ?? null};
  if (sort === 'opened') return {word:'Opened', at:item?.openedAt ?? null};
  return {word:'', at:item?.updatedAt ?? null};
}

// Which of them an item is under.
export function pillOf(item) {
  if (isSite(item)) return SITES_KIND;
  if (isVideo(item)) return VIDEOS_KIND;
  if (isDoc(item)) return DOCS_KIND;
  if (item?.kind === 'canvas') return ['slides','deck'].includes(item.subtype) ? 'slides' : 'sheet';
  return item?.kind ?? 'file';
}

export function itemKindLabel(item) {
  if (!item) return 'Item';
  if (item.kind === 'page') return 'Doc';
  if (item.kind === 'book') return 'Book';
  if (item.kind === 'space') return 'Space';
  if (item.kind === 'folder') return 'Folder';
  if (item.kind === 'canvas') {
    if (item.publication) return 'Publication';
    if (item.subtype === 'slides' || item.subtype === 'deck') return 'Deck';
    if (item.subtype === 'sheet' || item.subtype === 'spreadsheet') return 'Sheet';
    if (item.subtype === 'markdown' || item.subtype === 'md') return 'Markdown';
    return 'Doc';
  }
  if (item.kind === 'file') {
    const sub = String(item.subtype ?? '').toLowerCase();
    if (isSite(item)) return SITE_LABEL;
    if (isVideo(item)) return VIDEO_LABEL;
    if (sub === 'pdf') return 'PDF';
    if (sub === 'image') return 'Image';
    if (sub === 'csv') return 'CSV';
    if (sub === 'markdown') return 'Markdown';
    if (sub === 'code') return 'Code';
    return 'File';
  }
  return 'Item';
}

export function itemIconName(item) {
  if (!item) return 'file';
  if (item.kind === 'space' || item.kind === 'folder') return 'folder';
  if (item.kind === 'page') return 'doc';
  if (item.kind === 'book') return 'book';
  if (item.kind === 'canvas') {
    if (item.subtype === 'slides' || item.subtype === 'deck') return 'deck';
    if (item.subtype === 'sheet' || item.subtype === 'spreadsheet') return 'sheet';
    return 'canvas';
  }
  if (item.kind === 'file') {
    const sub = String(item.subtype ?? '').toLowerCase();
    if (isSite(item)) return 'site';
    if (isVideo(item)) return 'film';
    if (sub === 'csv') return 'sheet';
    if (sub === 'code') return 'code';
    if (sub === 'markdown') return 'doc';
    return 'file';
  }
  return 'file';
}

// Everything that is a thing of its own, in the order the Browser is offered it: the starred, then the last changed. starred: the tree's own list, which has the sidebar's order.
export function libraryOrder(items, starred = []) {
  const place = new Map(starred.map((row, at) => [`${row.kind}:${row.id}`,at])), at = item => place.get(`${item.kind}:${item.id}`) ?? (item.starred ? starred.length : Infinity);
  return (Array.isArray(items) ? items : []).filter(item => item?.id && String(item.title ?? '').trim() && !item.trashed && ['file','page','canvas','book'].includes(item.kind))
    .sort((a, b) => { const x = at(a), y = at(b); return x === y ? (b.updatedAt ?? 0) - (a.updatedAt ?? 0) : x < y ? -1 : 1 });
}
