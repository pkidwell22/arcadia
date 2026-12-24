// Artifacts' row in the app's sidebar. Where the documents plugin is installed its own Artifacts section stands there, with
// the starred things and folders, so this row is only offered while that plugin is absent. It may start after this one
// (`hermes:catalogue-ready` says so), hence the short wait. No React here, so the unit tests import it directly.
//
// Hermes has a page called Artifacts too: the images and files its chats left. Two rows of one name would stand in the
// classic sidebar, so its row is put away while this one is there. It comes back with the plugin off, and the page stays in
// the command menu. The redesigned interface (`<html data-shell="portal">`) calls that page Library, and keeps it.
export const NAV_AREA = 'sidebar.nav', PREFS_AREA = 'sidebarNav.prefs';
const WAIT = 2500;

function watchShell(tell, doc) {
  const Observer = globalThis.MutationObserver;
  if (!Observer || !doc?.documentElement) return () => {};
  const seen = new Observer(tell); seen.observe(doc.documentElement,{attributes:true, attributeFilter:['data-shell']});
  return () => seen.disconnect();
}

export function offerNavRow(ctx, {path, win = globalThis.window, wait = WAIT, doc = globalThis.document, watch = watchShell}) {
  let withdraw = null, show = null, unwatch = null, timer = null;
  const there = () => Boolean(globalThis.hermesCatalogue);
  const add = row => { try { return ctx.register(row) ?? null } catch { return null /* an app without the area */ } };
  const gone = undo => { try { undo?.() } catch { /* already gone */ } };
  const one = () => {
    const twice = Boolean(withdraw) && doc?.documentElement?.dataset?.shell !== 'portal';
    if (twice && !show) show = add({id:'nav-one', area:PREFS_AREA, data:{hide:['artifacts']}});
    else if (!twice && show) { gone(show); show = null }
  };
  const drop = () => { clearTimeout(timer); timer = null; gone(unwatch); unwatch = null; gone(withdraw); withdraw = null; one() };
  const offer = () => {
    timer = null;
    if (withdraw || there()) return;
    withdraw = add({id:'nav', area:NAV_AREA, data:{codicon:'folder-library', label:'Artifacts', path}});
    if (withdraw) { one(); unwatch = watch(one,doc) }
  };
  const ready = () => { if (there()) drop() };
  win?.addEventListener?.('hermes:catalogue-ready',ready);
  if (!there()) timer = setTimeout(offer,wait);
  return () => { drop(); win?.removeEventListener?.('hermes:catalogue-ready',ready) };
}
