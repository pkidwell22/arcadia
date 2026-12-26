// What the page works out for itself, free of React so it can be tested on its own.
export const ROUTE = '/project';
const ID = /^p_[0-9a-z]{4,32}$/;
export const HOME = 'home', NO_PROJECT = '__no_project__';   // the page of the chats in no project, and the app's id for them
export const isProjectId = v => typeof v === 'string' && (v === HOME || ID.test(v));
// '#/project' lists the projects; '#/project?id=p_…' is one, '?folder=/path' a folder Hermes found, which becomes one, '&view=notes' its notes, '?new=1' the list with the form open.
export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/,''), cut = raw.indexOf('?'), path = (cut < 0 ? raw : raw.slice(0,cut)).replace(/\/+$/,'');
  if (path !== ROUTE) return null;
  const q = new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)), id = q.get('id'), folder = q.get('folder');
  if (id === null && folder?.startsWith('/')) return {view:'folder', path:folder};
  if (id === null) return {view:'list', create:q.get('new') === '1'};
  return isProjectId(id) ? {view:q.get('view') === 'notes' ? 'notes' : 'project', id} : {view:'missing'};
}
export const projectRoute = (id, view) => `${ROUTE}?id=${id}${view ? `&view=${view}` : ''}`;

// projects.project_sessions answers project → repos → lanes → sessions; the page wants one list, newest first.
export function flatChats(answer) {
  const seen = new Map(), stamp = s => Number(s.last_active || s.started_at) || 0;
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'sessions' && Array.isArray(value)) value.forEach(s => { if (s?.id && !seen.has(s.id)) seen.set(s.id,s) });
      else if (key === 'repos' || key === 'groups' || key === 'lanes' || key === 'project') walk(value);
    }
  };
  walk(answer);
  return [...seen.values()].sort((a,b) => stamp(b) - stamp(a)).map(s => {
    const title = String(s.title || '').trim(), preview = String(s.preview || '').replace(/\s+/g,' ').trim();
    return {id:s.id, title:title || preview.slice(0,80) || 'Untitled chat', preview:title && preview !== title ? preview : '', at:stamp(s)};
  });
}

export function ago(seconds, now = Date.now()) {
  if (!seconds) return '';
  const m = Math.max(0,(now / 1000 - seconds) / 60);
  return m < 1 ? 'now' : m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : m < 43200 ? `${Math.floor(m / 1440)}d` : new Date(seconds * 1000).toLocaleDateString(undefined,{month:'short', day:'numeric'});
}
export function lastAdded(seconds, now = new Date()) {
  const d = new Date(seconds * 1000), days = Math.round((new Date(now).setHours(0,0,0,0) - new Date(d).setHours(0,0,0,0)) / 864e5);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined,{month:'short', day:'numeric'});
}
// "Mon 8 AM" inside a week, "Jan 4" beyond it, "Paused" when it is.
export function nextRun(job, now = new Date()) {
  if (job.enabled === false || job.state === 'paused') return 'Paused';
  const at = job.next_run_at ? new Date(job.next_run_at) : null;
  if (!at || Number.isNaN(+at)) return job.schedule || '';
  const time = at.toLocaleTimeString('en-US',{hour:'numeric', ...(at.getMinutes() ? {minute:'2-digit'} : {})});
  if (at.toDateString() === now.toDateString()) return time;
  return at - now < 6.5 * 864e5 ? `${at.toLocaleDateString('en-US',{weekday:'short'})} ${time}` : at.toLocaleDateString('en-US',{month:'short', day:'numeric'});
}
// 'google/gemini-4-neon' → 'Gemini 4 Neon', as the chats write it. A name that already has capitals or spaces is left alone.
export function modelName(id) {
  const name = String(id ?? '').split('/').pop();
  return /[A-Z ]/.test(name) ? name : name.split(/[-_]/).filter(Boolean).map(w => /^(gpt|glm)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ');
}
export const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function cronOf({every, day, time}) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${+m[2]} ${+m[1]} * * ${every === 'weekday' ? '1-5' : every === 'week' ? Number(day) : '*'}`;
}
export const baseName = path => String(path ?? '').replace(/\/+$/,'').split('/').pop() || String(path ?? '');
export function problem(error) {
  const text = String(error?.message ?? error ?? ''), m = /^(\d{3}):\s*([\s\S]*)$/.exec(text);
  try { const d = JSON.parse(m[2]).detail; if (d?.safeMessage) return {code:d.code, text:d.safeMessage} } catch { /* not ours */ }
  return m?.[1] === '404' ? {code:'no_backend', text:'Projects needs Hermes to restart once before it can open.'} : {code:'offline', text:text && !m ? text : 'Hermes did not answer. Try again.'};
}

// New project. A name is one line with single spaces; `setIn` puts the page's line break where a space was.
export const nameOf = text => String(text ?? '').replace(/\s+/g,' ').replace(/^ /,'');
export const setIn = (name, lines) => lines.length < 2 ? name : `${name.slice(0,lines[0].length)}\n${name.slice(lines[0].length + 1)}`;
// The first line of an idea is the project's short description, unless it is a whole paragraph.
export function aboutOf(idea) {
  const line = String(idea ?? '').split('\n').map(l => l.replace(/^[\s#>*-]+/,'').replace(/\*\*|__|`/g,'').trim()).find(Boolean) ?? '';
  return line.length > 200 ? '' : line;
}
