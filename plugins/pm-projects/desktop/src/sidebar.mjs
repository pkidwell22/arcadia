// The ways in from the sidebar. In a customized build the app lists every project and opens their pages by itself
// (`data-projects-fixed`): there is only "All projects" to add, as the list's last row, and it is always that.
// In an unmodified Hermes: clicking a project opens its page (the app itself only narrows the sidebar to it), and the
// first row of the section opens all projects, or the project the sidebar is showing. That row is always there, because
// the section itself may list no project at all, only Home.
import { HOME, NO_PROJECT, ROUTE, isProjectId, parseRoute, projectRoute } from './logic.mjs';
const SCOPE = 'hermes.desktop.projectScope', SIDEBAR = '[data-tour="sessions-sidebar"]';
const row = (path, label) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg><span>${label}</span>`;
const ALL = row('M2.500 2.500h4.500v4.500h-4.500z M9 2.500h4.500v4.500H9z M2.500 9h4.500v4.500h-4.500z M9 9h4.500v4.500H9z','All projects');
const ONE = row('M2.200 12V4.600c0-.6.4-1 1-1h2.900l1.500 1.600h5.200c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3.200c-.6 0-1-.4-1-1z','Project page');
const scope = () => { try { return localStorage.getItem(SCOPE) } catch { return null } };

// What the app calls the sidebar's place, as a page of ours: Home, a project, or a folder it found by itself (its id is the path).
const pageOf = place => place === NO_PROJECT ? HOME : isProjectId(place) && place !== HOME ? place : null;

export function installSidebar(navigate, adopt) {
  let before = null, frame = 0;
  const down = event => { before = event.target?.closest?.(SIDEBAR) ? scope() : undefined };
  // The app's own handler has run by now: the sidebar entered a project if the click was on one.
  const fixed = () => Boolean(document.querySelector(`${SIDEBAR} [data-projects-fixed]`));
  const up = event => {
    if (fixed()) return;
    if (before === undefined || !event.target?.closest) return;
    const now = scope();
    if (now !== before && !event.defaultPrevented) { if (pageOf(now)) navigate(projectRoute(pageOf(now))); else if (now?.startsWith('/')) adopt(now) }
    before = undefined;
  };
  const place = () => {
    frame = 0;
    const group = document.querySelector(`${SIDEBAR} [data-slot="sidebar-group"][data-session-unpin-drop]`), body = group?.querySelector(':scope > [data-slot="sidebar-group-content"]');
    let row = document.querySelector('[data-pj-open]');
    if (!body) { row?.remove(); return }
    const last = fixed(), shown = last ? null : group.closest('[data-sessions-project]')?.getAttribute('data-sessions-project'), id = pageOf(shown) ?? '';
    if (!row) { row = document.createElement('button'); row.type = 'button'; row.addEventListener('click',() => navigate(row.dataset.pjOpen ? projectRoute(row.dataset.pjOpen) : ROUTE)) }
    if (row.dataset.pjOpen !== id) { row.dataset.pjOpen = id; row.innerHTML = id === HOME ? ONE.replace('Project page','Home page') : id ? ONE : ALL }
    if (row.hasAttribute('data-last') !== last) row.toggleAttribute('data-last',last);
    if (last ? body.nextElementSibling !== row : row.nextElementSibling !== body) last ? body.after(row) : group.insertBefore(row,body);
    const here = parseRoute(location.hash), current = here && (id ? here.id === id : here.view === 'list') ? 'page' : null;
    if (row.getAttribute('aria-current') !== current) current ? row.setAttribute('aria-current',current) : row.removeAttribute('aria-current');
  };
  const soon = () => { frame ||= requestAnimationFrame(place) };
  const seen = new MutationObserver(records => { if (records.some(r => r.target.closest?.(SIDEBAR) || r.target.querySelector?.(SIDEBAR))) soon() });
  document.addEventListener('click',down,true); document.addEventListener('click',up); window.addEventListener('hashchange',soon);
  seen.observe(document.body,{subtree:true, childList:true, attributes:true, attributeFilter:['data-sessions-project']}); soon();
  return () => { cancelAnimationFrame(frame); seen.disconnect(); document.removeEventListener('click',down,true); document.removeEventListener('click',up); window.removeEventListener('hashchange',soon); document.querySelector('[data-pj-open]')?.remove() };
}
