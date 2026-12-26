// Artifacts API client: thin wrapper over api.mjs for the unified Artifacts, Space workspace, File and Canvas commit routes.
// Also exposed as globalThis.hermesWorkbench.drive so adjacent plugins can place, star, pin and commit items.
import { ApiError, UNAVAILABLE, ownerKey } from './api.mjs';
import { keptPictures } from '../../../_shared/kept-pictures.mjs';

const enc = value => encodeURIComponent(String(value ?? ''));

export function arrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i,i + chunk));
  }
  return btoa(binary);
}

export async function fileToBase64(file) {
  if (typeof file?.arrayBuffer === 'function') return arrayBufferToBase64(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function bytesLabel(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const driveContentUrl = fileId => `/api/plugins/workbench/drive/files/${enc(fileId)}/content`;

// RFC-4180 style CSV parser for clean HTML table preview.
export function parseCsv(source, maxRows = 500) {
  const text = String(source ?? '').replace(/\r\n?/g,'\n');
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length >= maxRows) break;
    } else {
      cell += ch;
    }
  }
  if ((cell.length > 0 || row.length > 0) && rows.length < maxRows) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(r => r.some(c => c !== ''));
}

const apiCaches = new WeakMap();
const STORAGE_PREFIX = 'pm.drive.swr.v1:';
const PREFETCH_TTL_MS = 15000;
const NAVIGATION_WINDOW_MS = 500;

function readSessionCache(key) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && 'data' in parsed ? parsed.data : null;
  } catch { return null }
}

function writeSessionCache(key, data) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify({ts:Date.now(), data}));
  } catch {}
}

function clearSessionCache() {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const keys = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.sessionStorage.removeItem(k);
  } catch {}
}

function cacheFor(api) {
  let box = apiCaches.get(api);
  const owner = api.cacheKey?.() ?? '';
  if (!box || box.owner !== owner) {
    box = {owner, data:new Map(), ts:new Map(), inflight:new Map(), prefetched:new Set()};
    apiCaches.set(api,box);
  }
  return box;
}

function itemsCacheKey(params = {}) {
  return JSON.stringify([
    params.folder ?? '',
    params.kind && params.kind !== 'all' ? params.kind : '',
    params.view && params.view !== 'all' ? params.view : '',
    params.q || '',
    params.sort || ''
  ]);
}

export const OPENED_EVENT = 'hermes:drive-opened';
// A doc keeps its own record; a book's is written by its reader.
const recordOpen = (api, {kind, id}) => (kind === 'page' ? api.post(`/view/${enc(id)}/opened`) : api.post('/drive/opened',{kind, id}));

function emitDriveChanged() {
  clearSessionCache();
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('hermes:drive-changed'));
    }
  } catch {}
}

export function createDriveApi(api) {
  const invalidate = () => {
    const box = cacheFor(api);
    box.prefetched.clear();
    box.data.clear();
    box.ts.clear();
    box.inflight.clear();
  };
  const afterWrite = async promise => {
    const out = await promise;
    invalidate();
    emitDriveChanged();
    return out;
  };
  // A pointer-down can finish before the click mounts its destination.
  // Only that navigation may take the completed read. A joined request
  // consumes the same slot, and ordinary reads still revalidate every time.
  const cachedGet = (key, persist, fetcher, warming = false) => {
    const box = cacheFor(api);
    const checkOwner = () => {
      if (cacheFor(api) !== box) throw new ApiError('owner_changed',UNAVAILABLE,{unreachable:true});
    };
    if (!warming && box.prefetched.delete(key) && box.data.has(key) && !box.inflight.has(key)) {
      const age = Date.now() - box.ts.get(key);
      if (age >= 0 && age < NAVIGATION_WINDOW_MS) return Promise.resolve().then(() => {
        checkOwner();
        return box.data.has(key) ? box.data.get(key) : cachedGet(key,persist,fetcher);
      });
    }
    if (box.inflight.has(key)) return box.inflight.get(key);
    if (warming) box.prefetched.add(key);
    const p = Promise.resolve().then(() => {
      checkOwner();
      return fetcher();
    }).then(out => {
      checkOwner();
      // A write may have invalidated this read while the request was away.
      // Only the current request owns the slot and both cache layers.
      if (box.inflight.get(key) !== p) return out;
      box.inflight.delete(key);
      box.data.set(key,out);
      box.ts.set(key,Date.now());
      if (persist) writeSessionCache(JSON.stringify([box.owner,key]),out);
      return out;
    }, err => {
      if (box.inflight.get(key) === p) {
        box.inflight.delete(key);
        box.prefetched.delete(key);
      }
      throw err;
    });
    box.inflight.set(key,p);
    return p;
  };
  const peek = (key, persist) => {
    const box = cacheFor(api);
    if (box.data.has(key)) return box.data.get(key);
    if (persist) {
      const stored = readSessionCache(JSON.stringify([box.owner,key]));
      if (stored !== null) {
        box.data.set(key,stored);
        return stored;
      }
    }
    return null;
  };
  const prefetch = (key, persist, fetcher) => {
    const box = cacheFor(api);
    const age = Date.now() - (box.ts.get(key) ?? 0);
    if (box.data.has(key) && age < PREFETCH_TTL_MS) return;
    if (box.inflight.has(key)) return;
    cachedGet(key,persist,fetcher,true).catch(() => {});
  };
  const fetchTree = () => api.get('/drive/tree');
  const fetchItems = async (params = {}) => {
    const query = {
      folder:params.folder ?? undefined,
      kind:params.kind && params.kind !== 'all' ? params.kind : undefined,
      view:params.view && params.view !== 'all' ? params.view : undefined,
      q:params.q || undefined,
      sort:params.sort || undefined
    }, out = await api.get('/drive/items',query);
    keptPictures.note(out?.items,ownerKey(api.owner?.()),!query.folder && !query.kind && !query.view && !query.q);
    return out;
  };
  const fetchFile = fileId => api.get(`/drive/files/${enc(fileId)}`);

  return {
    tree:() => cachedGet('tree',true,fetchTree),
    peekTree:() => peek('tree',true),
    prefetchTree:() => prefetch('tree',true,fetchTree),
    items:(params = {}) => {
      const key = 'items:' + itemsCacheKey(params);
      const persist = !params.q;
      return cachedGet(key,persist,() => fetchItems(params));
    },
    peekItems:(params = {}) => peek('items:' + itemsCacheKey(params),!params.q),
    prefetchItems:(params = {}) => {
      const key = 'items:' + itemsCacheKey(params);
      prefetch(key,!params.q,() => fetchItems(params));
    },
    invalidate,
    place:(first, second, third = null) => {
      const args = first && typeof first === 'object' ? first : {kind:first, id:second, folderId:third};
      return afterWrite(api.post('/drive/place',{kind:args.kind, id:args.id, folderId:args.folderId ?? null}));
    },
    star:(first, second, third) => {
      const args = first && typeof first === 'object' ? first : {kind:first, id:second, starred:third};
      return afterWrite(api.post('/drive/star',{kind:args.kind, id:args.id, starred:Boolean(args.starred)}));
    },
    // A thing is on screen: a note of when, not a change, so no list is read again for it. A failure is nobody's concern.
    opened:async ({kind, id}) => {
      try { await recordOpen(api,{kind, id}) } catch { return }
      try { globalThis.window?.dispatchEvent?.(new CustomEvent(OPENED_EVENT)) } catch { /* no window */ }
    },
    contextPin:(first, second, third) => {
      const args = first && typeof first === 'object' ? first : {kind:first, id:second, pinned:third};
      return afterWrite(api.post('/drive/context-pin',{kind:args.kind, id:args.id, pinned:Boolean(args.pinned)}));
    },
    getInstructions:nodeId => api.get(`/drive/spaces/${enc(nodeId)}/instructions`),
    setInstructions:(nodeId, instructions) => afterWrite(api.put(`/drive/spaces/${enc(nodeId)}/instructions`,{instructions:String(instructions ?? '')})),
    spaceContext:nodeId => api.get(`/drive/spaces/${enc(nodeId)}/context`),
    uploadFile:({filename, title, mime, contentBase64, folderId = null}) => afterWrite(api.post('/drive/files/upload',{
      filename,
      ...(title ? {title} : {}),
      ...(mime ? {mime} : {}),
      contentBase64,
      ...(folderId ? {folderId} : {})
    })),
    getFile:fileId => cachedGet('file:' + String(fileId),false,() => fetchFile(fileId)),
    peekFile:fileId => peek('file:' + String(fileId),false),
    prefetchFile:fileId => prefetch('file:' + String(fileId),false,() => fetchFile(fileId)),
    getFileRevisions:fileId => api.get(`/drive/files/${enc(fileId)}/revisions`),
    getFileRevision:(fileId, version) => api.get(`/drive/files/${enc(fileId)}/revisions/${enc(version)}`),
    getFileContentJson:fileId => api.get(`/drive/files/${enc(fileId)}/content`,{as:'json'}),
    updateFile:(fileId, {expectedVersion, title, text, reason, provenance}) => afterWrite(api.put(`/drive/files/${enc(fileId)}`,{
      expectedVersion,
      ...(title !== undefined ? {title} : {}),
      text,
      ...(reason ? {reason} : {}),
      ...(provenance ? {provenance} : {})
    })),
    trashFile:fileId => afterWrite(api.post(`/drive/files/${enc(fileId)}/trash`,{})),
    restoreFile:fileId => afterWrite(api.post(`/drive/files/${enc(fileId)}/restore`,{})),
    // An older version saved again as a new one (the backend's restore with a version; the head must still be
    // expectedVersion, else stale_base). The versions in between stay in the history.
    restoreFileVersion:(fileId, {version, expectedVersion}) => afterWrite(api.post(`/drive/files/${enc(fileId)}/restore`,{version, expectedVersion})),
    deleteFile:fileId => afterWrite(api.del(`/drive/files/${enc(fileId)}`)),
    // The folder a site's page belongs to (site-broker.mjs), or null. Its files and saved state are never cached here.
    site:fileId => cachedGet('site:' + String(fileId),false,() => api.get(`/drive/files/${enc(fileId)}/site`)).then(out => out?.site ?? null),
    // draft: from the folder Hermes is changing, not from what is published. siteDraft → {release, stamp}: the release that is
    // published, and a stamp of that folder when it differs, else null. Never cached.
    siteRead:(fileId, path, draft = false) => api.post(`/drive/files/${enc(fileId)}/site/read`,draft ? {path, draft:true} : {path}),
    siteDraft:fileId => api.get(`/drive/files/${enc(fileId)}/site/draft`),
    // Data of the owner's accounts for a site (dashboard/sites_live.py). Never cached here.
    siteLive:fileId => api.get(`/drive/files/${enc(fileId)}/site/live`),
    siteLiveDecide:(fileId, hash, allow) => api.put(`/drive/files/${enc(fileId)}/site/live`,{hash, allow}),
    siteLiveRead:(fileId, key) => api.post(`/drive/files/${enc(fileId)}/site/live/read`,{key}),
    // A film's facts and still (kept while its version stands), the render going on now, and its newest frame.
    video:(fileId, version = null) => api.get(`/drive/files/${enc(fileId)}/video`,{version}),
    videoRender:fileId => api.get(`/drive/files/${enc(fileId)}/video/render`),
    videoFrame:fileId => api.get(`/drive/files/${enc(fileId)}/video/frame`),
    addVideo:({path, folderId = null}) => afterWrite(api.post('/drive/videos/add',{path, folderId})),
    siteState:fileId => api.get(`/drive/files/${enc(fileId)}/site/state`),
    siteSave:(fileId, baseRev, data) => api.put(`/drive/files/${enc(fileId)}/site/state`,{baseRev, data}),
    fileContext:(fileId, version) => api.get(`/context/files/${enc(fileId)}/revisions/${enc(version)}`),
    bookContext:bookId => api.get(`/context/books/${enc(bookId)}`),
    commitCanvas:(canvasId, {expectedRevision, title, text, extension, reason, provenance}) => afterWrite(api.post(`/canvas/${enc(canvasId)}/commit`,{
      expectedRevision,
      ...(title !== undefined ? {title} : {}),
      text,
      ...(extension ? {extension} : {}),
      ...(reason ? {reason} : {}),
      ...(provenance ? {provenance} : {})
    }))
  };
}
