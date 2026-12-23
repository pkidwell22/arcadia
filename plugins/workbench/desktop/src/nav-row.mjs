// Arcadia's row in the app's sidebar. Where the documents plugin is installed its own Arcadia section stands there, with
// the starred things and folders, so this row is only offered while that plugin is absent. It may start after this one
// (`hermes:catalogue-ready` says so), hence the short wait. No React here, so the unit tests import it directly.
export const NAV_AREA = 'sidebar.nav';
const WAIT = 2500;

export function offerNavRow(ctx, {path, win = globalThis.window, wait = WAIT}) {
  let withdraw = null, timer = null;
  const there = () => Boolean(globalThis.hermesCatalogue);
  const drop = () => { clearTimeout(timer); timer = null; try { withdraw?.() } catch { /* already gone */ } withdraw = null };
  const offer = () => {
    timer = null;
    if (withdraw || there()) return;
    try { withdraw = ctx.register({id:'nav', area:NAV_AREA, data:{codicon:'folder-library', label:'Arcadia', path}}) } catch { /* an app without the area */ }
  };
  const ready = () => { if (there()) drop() };
  win?.addEventListener?.('hermes:catalogue-ready',ready);
  if (!there()) timer = setTimeout(offer,wait);
  return () => { drop(); win?.removeEventListener?.('hermes:catalogue-ready',ready) };
}
