// Scheduled jobs: every job on one page, and each job on its own.
import { createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { host, useValue } from '@hermes/plugin-sdk';
import vigee from '../../../pm-projects/desktop/figures/vigee.webp';
import { above, fit } from '../../../_shared/letters.mjs';
import { DAYS, large, jobRoute, matches, moment, nextOf, overdue, parseRoute, partsOf, pickOf, plainSchedule, problem, ROUTE, runRow, scheduleOf, stateName, stateOf, titleOf } from './words.mjs';
import { css } from './style.mjs';

const PATHS = {plus:'M8 2.6v10.8M2.6 8h10.8', edit:'M10.6 3.1l2.3 2.3-7.3 7.3-2.9.6.6-2.9z M9.2 4.5l2.3 2.3', pause:'M5.8 3.6v8.8 M10.2 3.6v8.8', play:'M5.2 3.4l7 4.6-7 4.6z', stop:'M4.2 4.2h7.6v7.6H4.2z', run:'M8.9 2.4L4 9h3.6l-.6 4.6L12 7H8.4z',
  trash:'M3 4.4h10 M6.2 4.4V2.9h3.6v1.5 M4.3 4.4l.6 8.7h6.2l.6-8.7 M6.8 6.8v3.9 M9.2 6.8v3.9', find:'M7.2 2.900a4.300 4.300 0 1 0 0 8.600 4.300 4.300 0 0 0 0-8.600z M10.400 10.400l3 3', more:'M6 3.500l4.500 4.500L6 12.500'};
const Icon = ({name}) => h('svg',{viewBox:'0 0 16 16', 'aria-hidden':true},h('path',{d:PATHS[name]}));
const Sign = ({icon, label, ...props}) => h('button',{type:'button', className:'jobs-sign', title:label, 'aria-label':label, ...props},h(Icon,{name:icon}));
const locale = () => document.documentElement.lang || undefined, enc = encodeURIComponent;
const FIGURE = {src:vigee, width:.33};
// Hermes's own page has what this form leaves out: the model, skills, scripts, and the ready-made jobs.
const hermesOwn = id => host.navigate(id ? `/cron?job=${enc(id)}` : '/cron');

function useRoute() {
  const [route,setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => { const on = () => { const next = parseRoute(location.hash); if (next) setRoute(next) }; addEventListener('hashchange',on); return () => removeEventListener('hashchange',on) },[]);
  return route ?? {view:'list'};
}
// One action at a time, with its own message. An answer for a page that has gone is dropped.
function useAction() {
  const [busy,setBusy] = useState(''), [error,setError] = useState(''), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false } },[]);
  const run = useCallback(async (name, work) => {
    setBusy(name); setError('');
    try { const out = await work(); return out ?? true } catch (e) { if (live.current) setError(problem(e).text); return null } finally { if (live.current) setBusy('') }
  },[]);
  return {busy, error, run};
}
// Read when the page opens, when Hermes says a job changed, and when the window comes back. Nothing asks on a clock
// but a job that is running.
function useRead(ctx, path, quick) {
  const [data,setData] = useState(null), [error,setError] = useState(null), scope = `${useValue(host.state.connectionId) ?? ''} ${useValue(host.state.gatewayProfile ?? host.state.profile)}`, again = useRef(() => {});
  useEffect(() => {
    let live = true, asked = 0; setData(null); setError(null);
    const read = () => { if (document.hidden) return; const mine = ++asked; ctx.rest(path).then(d => { if (live && mine === asked) { setData(d); setError(null) } },e => { if (live && mine === asked) setError(problem(e)) }) };
    again.current = read; read(); addEventListener('focus',read);
    const stop = host.onEvent?.('cron.changed',read);
    return () => { live = false; removeEventListener('focus',read); stop?.() };
  },[ctx,path,scope]);
  const often = Boolean(data && quick?.(data));
  useEffect(() => { if (!often) return; const t = setInterval(() => again.current(),4000); return () => clearInterval(t) },[often]);
  return {data, error, again:() => again.current()};
}

function Hero({name, figure, children}) {
  const root = useRef(null), [width,setWidth] = useState(0);
  useLayoutEffect(() => { const node = root.current, read = () => setWidth(Math.round(node.clientWidth)); read(); const seen = new ResizeObserver(read); seen.observe(node); return () => seen.disconnect() },[]);
  const f = width ? fit(name,width,figure) : null;
  return h('header',{ref:root, className:'jobs-hero', style:f ? {height:f.height} : undefined},
    h('h1',{'aria-label':name},f?.lines.map((line,i) => h('span',{key:line + i, className:'jobs-letters', 'aria-hidden':true, style:{fontSize:f.size, top:f.tops[i], left:`calc(var(--jobs-pad) - ${(f.size * .035).toFixed(1)}px)`, clipPath:above(f.tops[i],f.size,f.height)}},line))),
    figure && f && h('img',{className:'jobs-figure', src:figure.src, alt:'', draggable:false, style:{width:f.height / .449 * figure.width}}),
    h('i',{className:'jobs-line'}),children && h('div',{className:'jobs-hero__note'},children));
}
const Failed = ({error, id}) => h('p',{className:'jobs-none', role:'alert'},error.text,' ',h('button',{type:'button', className:'jobs-link', onClick:() => hermesOwn(id)},"Open Hermes's own page"));

function Row({job}) {
  const state = stateOf(job), ended = ['completed','disabled','paused'].includes(state), at = ended ? job.last_run_at : job.next_run_at;
  return h('li',{'data-state':state},h('button',{type:'button', className:'jobs-row', onClick:() => host.navigate(jobRoute(job.id))},h('b',null,titleOf(job)),h('p',null,plainSchedule(job,locale())),
    h('span',null,state === 'running' ? 'Running' : at ? `${ended ? 'Last run' : overdue(job) ? 'Overdue since' : 'Next'} ${moment(at,locale())}` : '')));
}
function List({ctx}) {
  const {data, error} = useRead(ctx,'/jobs',d => d.jobs.some(j => stateOf(j) === 'running')), [query,setQuery] = useState(''), jobs = data?.jobs ?? [], next = nextOf(jobs), shown = jobs.filter(j => matches(j,query,locale()));
  return h('div',{className:'jobs', 'data-panel-page':'jobs'},h('style',null,css),h(Hero,{name:'Scheduled jobs', figure:FIGURE},next && h('p',null,`Next: ${titleOf(next)}, ${moment(next.next_run_at,locale())}`)),
    h('div',{className:'jobs-in'},h('div',{className:'jobs-bar'},h('p',{className:'jobs-state'},data ? `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}` : ' '),
        h('div',{className:'jobs-tools'},jobs.length > 6 && h('label',{className:'jobs-find'},h(Icon,{name:'find'}),h('input',{type:'search', 'aria-label':'Search jobs', placeholder:'Search jobs', value:query, onChange:e => setQuery(e.target.value)})),
          h('button',{type:'button', className:'jobs-go', onClick:() => host.navigate(`${ROUTE}?new=1`)},h(Icon,{name:'plus'}),'New job'))),
      partsOf(shown).map(p => h('section',{key:p.name, 'aria-label':p.name},h('h2',{className:'jobs-part'},p.name,h('small',null,p.jobs.length)),h('ul',{className:'jobs-list'},p.jobs.map(j => h(Row,{key:j.id, job:j}))))),
      error && !data && h(Failed,{error}),
      data && !shown.length && h('p',{className:'jobs-none'},query.trim() ? 'No job matches that.' : 'Nothing is scheduled yet. A job is something Hermes does by itself at a set time: a morning summary, a weekly check.'),
      data && h('p',{className:'jobs-foot'},h('button',{type:'button', className:'jobs-link', onClick:() => hermesOwn()},"Hermes's own page"),' has ready-made jobs to start from.')));
}

function Form({ctx, job, done, cancel}) {
  const [f,setF] = useState(() => ({name:job?.name ?? '', prompt:job?.prompt ?? '', deliver:job?.deliver || 'local', pick:pickOf(job?.schedule)})), {busy, error, run} = useAction(), [targets,setTargets] = useState([{id:'local', name:'Local (save only)'}]);
  useEffect(() => { let live = true; ctx.rest('/targets').then(a => { if (live) setTargets(a.targets) },() => {}); return () => { live = false } },[ctx]);
  const set = key => e => setF({...f, [key]:e.target.value}), when = key => e => setF({...f, pick:{...f.pick, [key]:e.target.value}}), {every} = f.pick, schedule = scheduleOf(f.pick), was = job && scheduleOf(pickOf(job.schedule));
  const places = targets.some(t => t.id === f.deliver) ? targets : [...targets,{id:f.deliver, name:f.deliver}], scripted = Boolean(job?.script || job?.no_agent), ready = schedule && (f.prompt.trim() || scripted);
  const save = e => { e.preventDefault(); if (!ready || busy) return;
    // Only what was changed is sent: a schedule that is left alone keeps its place in time.
    const body = {name:f.name, ...(scripted ? {} : {prompt:f.prompt}), deliver:f.deliver, ...(job && schedule === was ? {} : {schedule})};
    run('save',() => ctx.rest(job ? `/jobs/${enc(job.id)}` : '/jobs',{method:job ? 'PUT' : 'POST', body})).then(out => out && done(out)) };
  const field = (label, control) => h('label',{className:'jobs-field'},h('span',null,label),control), choose = (label, value, on, list) => field(label,h('select',{'aria-label':label, value, onChange:on},list.map(([v,name]) => h('option',{key:v, value:v},name))));
  return h('form',{className:'jobs-form', onSubmit:save, onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(e) }},
    field('Name',h('input',{value:f.name, maxLength:200, autoFocus:!job, placeholder:'Morning summary', onChange:set('name')})),
    scripted ? h('p',{className:'jobs-hint'},'This job runs a script. Its script is changed on Hermes\'s own page.') : field('What to do',h('textarea',{value:f.prompt, rows:5, placeholder:'Look through my calendar and write a short plan for the day.', onChange:set('prompt')})),
    h('div',{className:'jobs-fields'},choose('How often',every,when('every'),[['hour','Every hour'],['day','Every day'],['weekday','Monday to Friday'],['week','Every week'],['month','Every month'],['other','Something else']]),
      every === 'week' && choose('Day',f.pick.day,when('day'),DAYS.map((d,i) => [String(i),d])),every === 'month' && choose('Day of the month',f.pick.date,when('date'),Array.from({length:31},(_,i) => [String(i + 1),String(i + 1)])),
      !['hour','other'].includes(every) && field('Time',h('input',{type:'time', value:f.pick.time, onChange:when('time')})),every === 'other' && field('In words or as cron',h('input',{value:f.pick.text, placeholder:'every 2 hours', onChange:when('text')})),
      choose('Result goes to',f.deliver,set('deliver'),places.map(t => [t.id,t.name]))),
    error && h('p',{className:'jobs-failed', role:'alert'},error),
    h('div',{className:'jobs-save'},h('button',{type:'submit', className:'jobs-go', disabled:!ready || Boolean(busy)},job ? 'Save' : 'Schedule it'),h('button',{type:'button', className:'jobs-link', onClick:cancel},'Cancel'),
      job && h('button',{type:'button', className:'jobs-link', onClick:() => hermesOwn(job.id)},'Model, skills and more')));
}

const Trail = ({name}) => h('nav',null,h('button',{type:'button', onClick:() => host.navigate(ROUTE)},'Scheduled jobs'),h('span',{'aria-hidden':true},' / '),h('span',null,name));
function New({ctx}) {
  return h('div',{className:'jobs', 'data-panel-page':'jobs'},h('style',null,css),h(Hero,{name:'New job'},h(Trail,{name:'New job'})),h('div',{className:'jobs-in'},h(Form,{ctx, done:out => host.navigate(jobRoute(out.id)), cancel:() => host.navigate(ROUTE)})));
}
function Job({ctx, id}) {
  const {data, error, again} = useRead(ctx,`/jobs/${enc(id)}`,d => stateOf(d.job) === 'running' || d.runs?.some(r => r.is_active && !r.ended_at)), {busy, error:failed, run} = useAction(), [editing,setEditing] = useState(false);
  if (!data) return h('div',{className:'jobs', 'data-panel-page':'jobs'},h('style',null,css),h('div',{className:'jobs-in'},error && (error.gone ? h('p',{className:'jobs-none', role:'alert'},'This job is no longer there. ',h('button',{type:'button', className:'jobs-link', onClick:() => host.navigate(ROUTE)},'All jobs')) : h(Failed,{error, id}))));
  const {job, runs} = data, live = stateOf(job) === 'running' || runs?.some(r => r.is_active && !r.ended_at), state = live ? 'running' : stateOf(job), paused = stateOf(job) === 'paused', at = `/jobs/${enc(id)}`, off = Boolean(busy);
  const act = name => run(name,() => ctx.rest(`${at}/${name}`,{method:'POST', body:{}})).then(again);
  const drop = () => { if (confirm(`Delete “${titleOf(job)}”? This can't be undone.`)) run('delete',() => ctx.rest(at,{method:'DELETE'})).then(out => out && host.navigate(ROUTE)) };
  const facts = [['How often',plainSchedule(job,locale())],[overdue(job) ? 'Overdue since' : 'Next',large(moment(job.next_run_at,locale())) || '—'],['Last run',large(moment(job.last_run_at,locale())) || '—'],['Result goes to',!job.deliver || job.deliver === 'local' ? 'This computer' : job.deliver],...(job.model ? [['Model',job.model.split('/').at(-1)]] : [])];
  const missed = job.last_status !== 'ok' && job.last_error, wrong = failed || missed || job.last_delivery_error;
  return h('div',{className:'jobs', 'data-panel-page':'jobs', 'data-job-page':id},h('style',null,css),h(Hero,{name:titleOf(job)},h(Trail,{name:titleOf(job)})),
    h('div',{className:'jobs-in'},editing ? h(Form,{ctx, job, done:() => { setEditing(false); again() }, cancel:() => setEditing(false)}) : [
      h('div',{key:'bar', className:'jobs-bar'},h('p',{className:'jobs-state', 'data-state':state},stateName(state)),h('div',{className:'jobs-tools', 'data-job-actions':''},h(Sign,{icon:'edit', label:'Edit', disabled:off, onClick:() => setEditing(true)}),
        live && h(Sign,{icon:'stop', label:'Stop this run', disabled:off, onClick:() => act('stop')}),h(Sign,{icon:paused ? 'play' : 'pause', label:paused ? 'Resume' : 'Pause', disabled:off, onClick:() => act(paused ? 'resume' : 'pause')}),
        h(Sign,{icon:'trash', label:'Delete', disabled:off, onClick:drop}),h('button',{type:'button', className:'jobs-go', disabled:off || live, 'aria-busy':busy === 'run' || undefined, onClick:() => act('run')},h(Icon,{name:'run'}),live ? 'Running' : busy === 'run' ? 'Starting' : 'Run now'))),
      h('div',{key:'grid', className:'jobs-grid'},h('div',null,wrong && h('p',{className:'jobs-failed', role:'alert'},failed || `The last run ${missed ? 'failed' : 'could not be delivered'}: ${missed || job.last_delivery_error}`),
          h('section',{'aria-label':'What to do'},h('h2',{className:'jobs-part'},job.script ? 'Script' : 'What to do'),h('p',{className:job.script && !job.prompt ? 'jobs-script' : 'jobs-prompt'},job.prompt || job.script || 'Nothing written.')),
          h('section',{'aria-label':'Runs'},h('h2',{className:'jobs-part'},'Runs',runs?.length ? h('small',null,runs.length) : null),!runs ? h('p',{className:'jobs-none'},'The runs could not be read.') : !runs.length ? h('p',{className:'jobs-none'},'It has not run yet.')
            : h('ul',{className:'jobs-list'},runs.map(r => { const {label, aside} = runRow(r,locale()), chat = r.source === 'cron'; return h('li',{key:r.id},h(chat ? 'button' : 'div',{className:'jobs-run', ...(chat ? {type:'button', onClick:() => host.openSession(r.id,{intent:'main'})} : {})},h('b',null,label),h('span',null,aside))) })))),
        h('dl',{className:'jobs-facts'},facts.map(([k,v]) => h('div',{key:k},h('dt',null,k),h('dd',{title:v},v)))))]));
}
export function Page({ctx}) {
  const r = useRoute();
  return r.view === 'new' ? h(New,{ctx}) : r.view === 'job' ? h(Job,{ctx, id:r.id, key:r.id}) : h(List,{ctx});
}
