// Something in Artifacts may just have been saved: Hermes finished a tool or an answer. Whatever is on screen looks again at
// the one thing it shows. Nothing asks in between, so an idle app asks nothing. No React here.
const GAP = 1200, SETTLE = 350;
const looks = new Set();
let timer = 0, last = 0;
const run = () => { timer = 0; last = Date.now(); for (const look of [...looks]) { try { void look() } catch { /* its own business */ } } };
export function newsArrived() { if (looks.size && !timer) timer = setTimeout(run,Math.max(SETTLE,GAP - (Date.now() - last))) }
export function onNews(look) { looks.add(look); return () => { looks.delete(look); if (!looks.size) { clearTimeout(timer); timer = 0 } } }
const starts = new Set();
// For what a running tool shows while it runs (a film being rendered): told when one starts.
export function onToolStart(fn) { starts.add(fn); return () => { starts.delete(fn) } }
export function listenForNews(host) {
  if (typeof host?.onEvent !== 'function') return () => {};
  const stops = ['tool.complete','message.complete'].map(type => host.onEvent(type,newsArrived));
  stops.push(host.onEvent('tool.start',() => { for (const fn of [...starts]) { try { fn() } catch { /* its own business */ } } }));
  return () => stops.forEach(stop => stop?.());
}
