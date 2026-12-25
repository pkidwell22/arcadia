// Jobs in plain words. No React and no page here, so the tests read it directly.
export const ROUTE = '/jobs';
export const jobRoute = id => id ? `${ROUTE}?job=${encodeURIComponent(id)}` : ROUTE;
export function parseRoute(hash) {
  const [path, query = ''] = String(hash || '').replace(/^#/,'').split('?');
  if (path !== ROUTE) return null;
  const q = new URLSearchParams(query), id = q.get('job');
  return q.get('new') ? {view:'new'} : id ? {view:'job', id} : {view:'list'};
}

export const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const INT = /^\d+$/, STEP = /^\*\/(\d+)$/, pad = n => String(n).padStart(2,'0'), many = (n, word) => n === 1 ? `Every ${word}` : `Every ${n} ${word}s`;
export const clock = (at, locale) => new Intl.DateTimeFormat(locale,{hour:'numeric', minute:'2-digit'}).format(at);
const clockOf = (time, locale) => { const [h, m] = time.split(':').map(Number); return clock(new Date(2000,0,1,h,m),locale) };

// What the form can show of a schedule: one of its own kinds, or the text as it was written.
export function pickOf(schedule) {
  const blank = {every:'day', time:'09:00', day:'1', date:'1', text:''}, expr = String(schedule?.expr ?? '').trim();
  if (schedule?.kind === 'cron') {
    const [minute, hour, date, month, day, more] = expr.split(/\s+/);
    if (!more && month === '*') {
      if (minute === '0' && hour === '*' && date === '*' && day === '*') return {...blank, every:'hour'};
      if (INT.test(minute) && INT.test(hour)) {
        const time = `${pad(hour)}:${pad(minute)}`;
        if (date === '*' && day === '*') return {...blank, every:'day', time};
        if (date === '*' && day === '1-5') return {...blank, every:'weekday', time};
        if (date === '*' && INT.test(day) && +day < 8) return {...blank, every:'week', time, day:String(+day % 7)};
        if (INT.test(date) && day === '*') return {...blank, every:'month', time, date};
      }
    }
  }
  if (schedule?.kind === 'interval' && schedule.minutes) { const n = schedule.minutes; return {...blank, every:'other', text:n % 1440 === 0 ? `every ${n / 1440}d` : n % 60 === 0 ? `every ${n / 60}h` : `every ${n}m`} }
  return {...blank, every:schedule ? 'other' : 'day', text:expr || schedule?.run_at || schedule?.display || ''};
}
// The form's answer as Hermes's scheduler reads it; '' while it isn't complete.
export function scheduleOf({every, time, day, date, text}) {
  if (every === 'other') return text.trim();
  if (every === 'hour') return '0 * * * *';
  const at = /^(\d{1,2}):(\d{2})$/.exec(time); if (!at) return '';
  return `${+at[2]} ${+at[1]} ${every === 'month' ? date || 1 : '*'} * ${{weekday:'1-5', week:day}[every] ?? '*'}`;
}
// "Every day at 9:00 AM". A schedule with no plain reading is shown as it was written.
export function plainSchedule(job, locale) {
  const s = job.schedule, written = job.schedule_display || s?.display || s?.expr || '—';
  if (typeof s !== 'object' || !s) return String(s || written);
  if (s.kind === 'interval' && s.minutes) return s.minutes % 1440 === 0 ? many(s.minutes / 1440,'day') : s.minutes % 60 === 0 ? many(s.minutes / 60,'hour') : many(s.minutes,'minute');
  if (s.kind === 'once' && s.run_at) return `Once, ${moment(s.run_at,locale)}`;
  if (s.kind !== 'cron') return written;
  const p = pickOf(s), at = p.every !== 'other' && p.every !== 'hour' ? clockOf(p.time,locale) : '';
  if (p.every !== 'other') return {hour:'Every hour', day:`Every day at ${at}`, weekday:`Monday to Friday at ${at}`, week:`Every ${DAYS[p.day]} at ${at}`, month:`Day ${p.date} of every month at ${at}`}[p.every];
  const [minute, hour, date, month, day] = String(s.expr).trim().split(/\s+/);
  if (date === '*' && month === '*' && day === '*') {
    if (STEP.test(minute) && hour === '*') return many(+STEP.exec(minute)[1],'minute');
    if (STEP.test(hour) && minute === '0') return many(+STEP.exec(hour)[1],'hour');
    if (INT.test(minute) && hour === '*') return `Every hour at :${pad(minute)}`;
  }
  return written;
}
const startOfDay = at => new Date(at).setHours(0,0,0,0);
// "today, 7:00 AM", "Nov 6, 4:00 PM"; another year keeps its year.
export function moment(at, locale, now = Date.now()) {
  const date = new Date(at); if (!at || Number.isNaN(+date)) return '';
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86400000);
  if (Math.abs(days) <= 1) return `${new Intl.RelativeTimeFormat(locale,{numeric:'auto'}).format(days,'day')}, ${clock(date,locale)}`;
  return new Intl.DateTimeFormat(locale,{month:'short', day:'numeric', hour:'numeric', minute:'2-digit', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : {year:'numeric'})}).format(date);
}
export const large = text => text && text[0].toLocaleUpperCase() + text.slice(1);
export const lasted = (from, to, locale) => { const s = to - from; if (!(s >= 0)) return ''; const [n, unit] = s < 60 ? [Math.max(1,Math.round(s)),'second'] : s < 3600 ? [Math.round(s / 60),'minute'] : [Math.round(s / 360) / 10,'hour']; return new Intl.NumberFormat(locale,{style:'unit', unit, unitDisplay:'narrow'}).format(n) };
export const ago = (seconds, now = Date.now()) => { const s = Math.max(0,now / 1000 - seconds); return s < 60 ? 'Just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago` };

export const stateOf = job => String(job.state || '').trim() || (job.enabled === false ? 'disabled' : 'scheduled');
export const titleOf = job => job.name?.trim() || 'Untitled job';
const STATES = {scheduled:'Scheduled', enabled:'Scheduled', running:'Running', paused:'Paused', error:'Needs attention', completed:'Finished', disabled:'Off'};
export const stateName = state => STATES[state] ?? large(state);
// The scheduler may be a few minutes late when it is busy. Later than that, the time isn't a "next" one.
export const overdue = (job, now = Date.now()) => !['paused','completed','disabled'].includes(stateOf(job)) && job.next_run_at && now - Date.parse(job.next_run_at) > 15 * 60000;
const PARTS = [['Needs attention',['error']],['Scheduled',['scheduled','running','enabled']],['Paused',['paused']],['Finished',['completed','disabled']]], KNOWN = PARTS.flatMap(p => p[1]);
export const partsOf = jobs => PARTS.map(([name, states]) => ({name, jobs:jobs.filter(j => states.includes(stateOf(j)) || name === 'Scheduled' && !KNOWN.includes(stateOf(j)))})).filter(p => p.jobs.length);
export const matches = (job, query, locale) => `${titleOf(job)} ${plainSchedule(job,locale)}`.toLowerCase().includes(query.trim().toLowerCase());
export const nextOf = jobs => jobs.filter(j => j.next_run_at && !['paused','disabled','completed'].includes(stateOf(j)) && !overdue(j)).sort((a, b) => Date.parse(a.next_run_at) - Date.parse(b.next_run_at))[0];
// The scheduler calls a run "<job> · Dec 22 09:11"; here it is its time. A run with a title of its own keeps it.
export function runRow(run, locale) {
  const title = run.title?.trim() || '', at = run.started_at || run.last_active, when = large(moment(at && at * 1000,locale)) || '—';
  return title && !/ · [A-Z][a-z]{2} \d{2} \d{2}:\d{2}$/.test(title) ? {label:title, aside:when} : {label:when, aside:run.is_active && !run.ended_at ? 'Running' : run.ended_at ? lasted(run.started_at,run.ended_at,locale) : ''};
}
// What went wrong, as the plugin's own routes or Hermes say it: "409: {"detail":"…"}".
export function problem(error) {
  const text = String(error?.message ?? error), detail = /"detail"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
  let said = ''; try { said = detail ? JSON.parse(`"${detail}"`) : '' } catch { /* not a sentence */ }
  return {text:said || 'Hermes did not answer. Try again in a moment.', moved:/\b501\b/.test(text) || /keeps this somewhere else/.test(text), gone:/\b404\b/.test(text)};
}
