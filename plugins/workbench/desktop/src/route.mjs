// The hash routes for /drive, and for a doc at /spaces?page=…. Everything a view shows is named by the route, so a reload or a pasted
// link lands in the same place. An ID that is not shaped like one is never looked up.
const NODE = /^(sp|fd|pg)_[0-9a-f]{32}$/;
const CONTAINER = /^(sp|fd)_[0-9a-f]{32}$/;
const FILE = /^fl_[a-zA-Z0-9_-]{4,64}$/;
const REVISION = /^rev_[0-9a-f]{32}$/;
const POS_INT = /^[1-9]\d{0,5}$/;
const DRIVE_VIEWS = new Set(['all','recent','starred','trash']);
// `site` is the plugin's own filter (HTML files, sites.mjs); the backend is asked for files and the list is split here.
// `html` was the Documents filter, which is part of Docs (`page`) now.
const DRIVE_KINDS = new Set(['all','page','site','canvas','html','slides','sheet','book','file','video']);
export const ROUTE = '/spaces';
export const DRIVE_ROUTE = '/drive';
export const isNodeId = value => typeof value === 'string' && NODE.test(value);
export const isContainerId = value => typeof value === 'string' && CONTAINER.test(value);
export const isFileId = value => typeof value === 'string' && FILE.test(value);
export const kindOfId = id => (isNodeId(id) ? {sp:'space',fd:'folder',pg:'page'}[id.slice(0,2)] : isFileId(id) ? 'file' : null);

// parseRoute('#/spaces?page=pg_…&rev=rev_…') → {view:'page', page, rev}
// parseRoute('#/drive?folder=sp_…&kind=page') → {view:'drive', driveView:'all', folder, kind:'page', q:'', createNew:false}
// parseRoute('#/drive?file=fl_…&rev=2') → {view:'drive-file', file, rev:2}
export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/,'');
  const cut = raw.indexOf('?');
  const path = (cut < 0 ? raw : raw.slice(0,cut)).replace(/\/+$/,'') || '/';
  if (path === DRIVE_ROUTE) {
    let query;
    try { query = new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)) } catch { return {view:'unavailable'} }
    const file = query.get('file'), rev = query.get('rev');
    if (file !== null) {
      if (!isFileId(file)) return {view:'unavailable'};
      if (rev !== null && !POS_INT.test(rev)) return {view:'drive-file', file, rev:'invalid'};
      return {view:'drive-file', file, rev:rev !== null ? Number(rev) : null};
    }
    const folder = query.get('folder'), driveView = query.get('view'), kind = query.get('kind');
    if (folder !== null && !isContainerId(folder)) return {view:'unavailable'};
    if (driveView !== null && !DRIVE_VIEWS.has(driveView)) return {view:'unavailable'};
    if (kind !== null && !DRIVE_KINDS.has(kind)) return {view:'unavailable'};
    const q = (query.get('q') ?? '').trim().slice(0,200);
    const createNew = query.get('new') === '1';
    return {view:'drive', driveView:driveView ?? 'all', folder:folder ?? null, kind:kind === 'html' ? 'page' : kind ?? 'all', q, createNew};
  }
  if (path !== ROUTE) return {view:'elsewhere', path};
  let query;
  try { query = new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)) } catch { return {view:'unavailable'} }
  const page = query.get('page'), space = query.get('space'), rev = query.get('rev'), view = query.get('view');
  const text = (query.get('q') ?? '').trim().slice(0,200);
  if (page !== null) {
    if (!NODE.test(page) || !page.startsWith('pg_')) return {view:'unavailable'};
    if (rev !== null && !REVISION.test(rev)) return {view:'page', page, rev:'invalid'};
    return {view:'page', page, rev:rev ?? null};
  }
  if (space !== null && (!NODE.test(space) || space.startsWith('pg_'))) return {view:'unavailable'};
  // The Books tab searches books (titles, authors and their text), not Pages.
  if (view === 'books' && space === null) return text ? {view:'books', q:text} : {view:'books'};
  if (text) return {view:'search', q:text, space:space ?? null};
  if (space !== null) return {view:'space', space};
  if (view === 'pages' || view === 'trash' || view === 'books') return {view};
  if (view !== null) return {view:'unavailable'};
  return {view:'home'};
}
// The Spaces screens are gone; Artifacts shows what they did. Where an old address of one goes now, or null for one that stays.
export function movedTo(route) {
  switch (route?.view) {
    case 'home': return DRIVE_ROUTE;
    case 'pages': return buildDriveRoute({kind:'page'});
    case 'trash': return buildDriveRoute({view:'trash'});
    case 'books': return buildDriveRoute({kind:'book', q:route.q});
    case 'search': return buildDriveRoute({folder:route.space, q:route.q});
    case 'space': return buildDriveRoute({folder:route.space});
    default: return null;
  }
}
export const parseDriveRoute = hash => parseRoute(hash);

export function buildRoute(target = {}) {
  const query = new URLSearchParams();
  if (target.page) { query.set('page',target.page); if (target.rev) query.set('rev',target.rev) }
  else {
    if (target.space) query.set('space',target.space);
    if (target.view === 'books' && !target.space && target.q) query.set('view','books');
    if (target.q) query.set('q',target.q);
    else if (!target.space && (target.view === 'pages' || target.view === 'trash' || target.view === 'books')) query.set('view',target.view);
  }
  const tail = query.toString();
  return tail ? `${ROUTE}?${tail}` : ROUTE;
}

export function buildDriveRoute(target = {}) {
  const query = new URLSearchParams();
  if (target.file) {
    query.set('file',target.file);
    if (target.rev !== null && target.rev !== undefined && target.rev !== '') query.set('rev',String(target.rev));
  } else {
    if (target.folder) query.set('folder',target.folder);
    const view = target.view ?? target.driveView;
    if (view && view !== 'all' && DRIVE_VIEWS.has(view)) query.set('view',view);
    if (target.kind && target.kind !== 'all' && DRIVE_KINDS.has(target.kind)) query.set('kind',target.kind);
    if (target.q) query.set('q',String(target.q).trim().slice(0,200));
    if (target.new || target.createNew) query.set('new','1');
  }
  const tail = query.toString();
  return tail ? `${DRIVE_ROUTE}?${tail}` : DRIVE_ROUTE;
}
export const routeForNode = node => (node.kind === 'page' ? buildRoute({page:node.id}) : buildDriveRoute({folder:node.id}));
