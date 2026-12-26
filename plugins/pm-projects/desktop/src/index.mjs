// A page for each project: start a chat in it, its recent chats, and beside them its instructions, context, notes and jobs.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { PALETTE_AREA, host, useValue } from '@hermes/plugin-sdk';
import { DAYS, HOME, NO_PROJECT, ROUTE, aboutOf, ago, baseName, cronOf, flatChats, lastAdded, modelName, nextRun, parseRoute, problem, projectRoute } from './logic.mjs';
import { FRAGMENTS, LIST } from '../../../_shared/fragments.mjs';
import { DEFAULT, figureOf, isKnown, settle } from './figures.mjs';
import { Hero, Wall } from './hero.mjs';
import { NewProject } from './create.mjs';
import { installSidebar } from './sidebar.mjs';
import { modelCss, useProjectModel } from './models.mjs';
import { css } from './style.mjs';

const PATHS = {
  edit:['M3 13l.6-2.600 7.200-7.200a1.400 1.400 0 0 1 2 2L5.600 12.400z'], plus:['M8 3.500v9','M3.500 8h9'], open:['M6 3.500 10.500 8 6 12.500'], back:['M10 3.500 5.500 8 10 12.500'], close:['M4.500 4.500l7 7','M11.500 4.500l-7 7'], send:['M8 12.500v-9','M4.200 7.200 8 3.400l3.800 3.800'],
  folder:['M2.200 12V4.600c0-.6.4-1 1-1h2.900l1.500 1.600h5.200c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3.200c-.6 0-1-.4-1-1z'], file:['M4 2.500h5l3 3v8H4z','M9 2.500v3h3'], figure:['M8 2.600a2.300 2.300 0 1 0 0 4.600a2.300 2.300 0 0 0 0-4.600z','M3.200 13.400c.3-3 2.200-4.500 4.800-4.500s4.500 1.500 4.800 4.500'], clock:['M8 2.400a5.600 5.600 0 1 0 0 11.200A5.600 5.600 0 0 0 8 2.400z','M8 5v3.200l2.200 1.300'], spark:['M6.800 3l1.200 3.200 3.200 1.200-3.200 1.200-1.200 3.200-1.200-3.200-3.200-1.200 3.200-1.200z','M12.200 10.200l.5 1.300 1.300.5-1.300.5-.5 1.300-.5-1.300-1.300-.5 1.300-.5z'], pause:['M6 4.500v7','M10 4.500v7'], play:['M5.500 4l6 4-6 4z']};
const Icon = ({name}) => h('svg',{viewBox:'0 0 16 16', 'aria-hidden':true},PATHS[name].map(d => h('path',{key:d, d})));
const IconButton = ({icon, label, ...props}) => h('button',{type:'button', className:'pj-icon', title:label, 'aria-label':label, ...props},h(Icon,{name:icon}));
const Alert = ({children}) => children ? h('p',{className:'pj-alert', role:'alert'},children) : null;
const enc = encodeURIComponent;

// Give new projects their fragment. When the list cannot be read nothing is kept, and it is tried again the next time.
const names = new Map();   // the projects as they were last read, for the greeting of a new chat
const settled = async ctx => { const {projects} = await ctx.rest('/projects'); settle(ctx.storage,projects,LIST); names.clear(); projects.forEach(p => names.set(p.id,p)); return projects };

function useRoute() {
  const [route,setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => { const on = () => { const next = parseRoute(window.location.hash); if (next) setRoute(next) }; window.addEventListener('hashchange',on); return () => window.removeEventListener('hashchange',on) },[]);
  return route ?? {view:'list'};
}
// One action at a time, with its own message; an answer for a page that has gone is dropped.
function useAction() {
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false } },[]);
  const run = useCallback(async work => {
    setBusy(true); setError('');
    try { const out = await work(); return live.current ? out ?? true : null } catch (e) { if (live.current) setError(problem(e).text); return null } finally { if (live.current) setBusy(false) }
  },[]);
  return {busy, error, run, setError};
}
// Asked about this connection only. Asked about all of them, the app waits for each, and a server that is off
// held every click here for 8 seconds or more.
async function route() {
  const profile = host.state.profile.get(), connectionId = host.state.connectionId?.get() || 'local';
  const found = (await host.profileRoutes(connectionId)).filter(r => r.profile === profile && r.connectionId === connectionId);
  if (found.length !== 1) throw Error('Pick one Hermes profile first.');
  return found[0];
}
// The chats listed here are the open Hermes's own, so they open as they do from the sidebar. Naming a profile or a route
// would also switch the sidebar to all profiles.
const openChat = id => host.openSession(id,{intent:'main'});
async function startChat(project, text, model) {
  const r = await route();
  const made = await host.requestProfile(r,'session.create',{profile:r.targetProfile, ...(project.path ? {cwd:project.path, cwd_explicit:true} : {}), ...model});
  if (!made?.session_id || !made?.stored_session_id) throw Error('Hermes did not open a new chat. Your message is still here.');
  let sent = true;
  try { await host.requestProfile(r,'prompt.submit',{session_id:made.session_id, text}) } catch { sent = false }
  await openChat(made.stored_session_id);
  if (!sent) host.notify?.({kind:'warning', message:'Check the new chat: Hermes could not confirm that your message was sent.'});
}

function Composer({ctx, project}) {
  const key = `draft.${project.id}`, [text,setText] = useState(() => ctx.storage.get(key,'')), {busy, error, run} = useAction(), model = useValue(host.state.model), {picked, picker} = useProjectModel(), ready = project.path || project.id === HOME, hint = project.id === HOME ? 'New chat' : `New chat in ${project.name}`;
  const put = value => { setText(value); ctx.storage.set(key,value) };
  const field = useRef(null);
  useEffect(() => { const on = e => { if (e.detail?.id !== project.id) return; put(e.detail.text); requestAnimationFrame(() => field.current?.focus()) }; window.addEventListener('pj-draft',on); return () => window.removeEventListener('pj-draft',on) },[project.id]);
  const send = () => { const value = text.trim(); if (value && !busy && ready) run(async () => { await startChat(project,value,picked); ctx.storage.set(key,'') }) };
  return h('div',null,h('form',{className:'pj-box', 'data-model-anchor':'', onSubmit:e => { e.preventDefault(); send() }},
    h('textarea',{ref:field, value:text, rows:1, 'aria-label':hint, placeholder:hint, disabled:!ready, onChange:e => put(e.target.value), onKeyDown:e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}),
    h('div',{className:'pj-box__row'},picker ?? (model && h('span',null,modelName(model))),h('button',{type:'submit', className:'pj-send', title:'Send', 'aria-label':'Send', disabled:busy || !text.trim() || !ready},h(Icon,{name:'send'})))),
    h(Alert,null,error || (!ready && 'This project has no folder yet. Add one under Context to start a chat here.')));
}
function Chats({project}) {
  const [chats,setChats] = useState(null), [shown,setShown] = useState(8), {error, run} = useAction();
  useEffect(() => {
    let live = true;
    const load = () => { if (document.visibilityState !== 'hidden') host.request('projects.project_sessions',{project_id:project.id === HOME ? NO_PROJECT : project.id, session_limit:2000}).then(a => { if (live) setChats(flatChats(a)) },() => { if (live) setChats(c => c ?? 'failed') }) };
    load(); window.addEventListener('focus',load);
    return () => { live = false; window.removeEventListener('focus',load) };
  },[project.id]);
  return h('section',{className:'pj-chats', 'aria-label':'Chats'},h('h2',{className:'pj-cap'},'Chats'),
    chats === 'failed' ? h('p',{className:'pj-none', style:{marginTop:12}},'The chats could not be read.')
      : chats && !chats.length ? h('p',{className:'pj-none', style:{marginTop:12}},'No chats yet.')
      : chats && h('ul',{className:'pj-list'},chats.slice(0,shown).map(c => h('li',{key:c.id},h('button',{type:'button', className:'pj-row', onClick:() => run(() => openChat(c.id))},h('b',null,c.title),h('p',null,c.preview),h('span',null,ago(c.at)))))),
    Array.isArray(chats) && chats.length > shown && h('p',{className:'pj-save'},h('button',{type:'button', onClick:() => setShown(n => n + 20)},'Show more')),h(Alert,null,error));
}

function Editor({value, label, max, busy, error, onSave, onCancel, placeholder, save = 'Save'}) {
  const [text,setText] = useState(value), over = text.trim().length - max;
  return h('form',{onSubmit:e => { e.preventDefault(); if (over <= 0) onSave(text) }, onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && over <= 0) { e.preventDefault(); onSave(text) } }},
    h('textarea',{className:'pj-field', autoFocus:true, 'aria-label':label, value:text, placeholder, onChange:e => setText(e.target.value)}),
    h('div',{className:'pj-save'},h('button',{type:'submit', disabled:busy || over > 0},save),h('button',{type:'button', onClick:onCancel},'Cancel'),text.length > max * .8 && h('span',null,over > 0 ? `${over} too many` : `${-over} left`)),h(Alert,null,error));
}
// One line at rest: the name, what it holds, and its one action. The line opens the whole of it.
function Section({title, icon, label, open, onAct, summary, onOpen, children}) {
  const [wide,setWide] = useState(false), shown = open || wide;
  useEffect(() => { if (open) setWide(true) },[open]);   // what was just added stays in sight
  return h('section',{'aria-label':title, 'data-open':shown ? '' : undefined},h('div',{className:'pj-head'},h('h2',{className:'pj-cap'},h('button',{type:'button', 'aria-expanded':onOpen ? undefined : shown, onClick:onOpen ?? (() => { if (open) onAct(); setWide(!shown) })},title,h('span',null,shown ? '' : summary))),
    h(IconButton,{icon:open ? 'close' : icon, label:open ? 'Close' : label, 'aria-expanded':open, onClick:onAct})),shown && h('div',{className:'pj-open'},children));
}
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function Instructions({ctx, data, change}) {
  const [editing,setEditing] = useState(false), act = useAction(), now = data.instructions;
  const save = async text => { const out = await act.run(() => ctx.rest(`/projects/${data.project.id}/instructions`,{method:'PUT', body:{text, version:now.version}})); if (out) { change({instructions:out}); setEditing(false) } };
  return h(Section,{title:'Instructions', icon:'edit', label:'Edit instructions', open:editing, summary:now.text.replace(/\s+/g,' ') || 'None yet', onAct:() => { act.setError(''); setEditing(!editing) }},
    editing ? h(Editor,{value:now.text, label:'Instructions', max:data.limits.instructions, busy:act.busy, error:act.error, onSave:save, onCancel:() => setEditing(false), placeholder:data.project.id === HOME ? 'How should Hermes work outside your projects?' : 'How should Hermes work in this project?'})
      : now.text ? h('p',{className:'pj-text', 'data-clip':''},now.text) : h('p',{className:'pj-none'},data.project.id === HOME ? 'Nothing yet. What you write here is read by every new chat outside a project.' : 'Nothing yet. What you write here is read by every new chat in this project.'),
    data.folderFile && h('p',{className:'pj-quiet'},`Chats also read ${data.folderFile} in the main folder.`));
}
function Picker({ctx, data, change, done}) {
  const [items,setItems] = useState(null), [q,setQ] = useState(''), [typed,setTyped] = useState(null), act = useAction(), at = `/projects/${data.project.id}`;
  useEffect(() => { let live = true; ctx.rest('/drive').then(a => { if (live) setItems(a.items) },() => { if (live) setItems([]) }); return () => { live = false } },[ctx]);
  const addFolder = async path => { if (!path) return; const out = await act.run(() => ctx.rest(`${at}/folders`,{method:'POST', body:{path}})); if (out) { change(out); done() } };
  const pick = async () => { const path = await ctx.os.pickOpenPath({title:'Add a folder', directories:true}); if (path) addFolder(path); else if (!window.hermesDesktop?.selectPaths) setTyped('') };
  const attach = async item => { const out = await act.run(() => ctx.rest(`${at}/files`,{method:'POST', body:item})); if (out) { change(out); done() } };
  const has = new Set(data.files.map(f => f.id)), found = (items ?? []).filter(i => !has.has(i.id) && i.title.toLowerCase().includes(q.trim().toLowerCase()));
  return h('div',{className:'pj-pick', onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); done() } }},
    data.project.id === HOME ? null : typed === null ? h('button',{type:'button', className:'pj-choice', disabled:act.busy, onClick:pick},h(Icon,{name:'folder'}),h('span',null,'Add a folder…'))
      : h('form',{onSubmit:e => { e.preventDefault(); addFolder(typed.trim()) }},h('input',{className:'pj-field', autoFocus:true, 'aria-label':'Folder path', placeholder:'/path/to/folder', value:typed, onChange:e => setTyped(e.target.value)})),
    h('input',{className:'pj-field', autoFocus:true, type:'search', 'aria-label':'Find an artifact', placeholder:'Find in Artifacts', value:q, onChange:e => setQ(e.target.value)}),
    h('div',{className:'pj-pick__list'},found.map(i => h('button',{key:i.kind + i.id, type:'button', className:'pj-choice', disabled:act.busy, onClick:() => attach({kind:i.kind, id:i.id, title:i.title})},h(Icon,{name:'file'}),h('span',null,i.title))),
      items && !found.length && h('p',{className:'pj-quiet'},items.length ? 'Nothing else in Artifacts matches.' : 'There are no artifacts to add.')),h(Alert,null,act.error));
}
function Context({ctx, data, change}) {
  const [adding,setAdding] = useState(false), act = useAction(), at = `/projects/${data.project.id}`;
  const post = (path, body) => act.run(async () => change(await ctx.rest(at + path,{method:'POST', body})));
  return h(Section,{title:'Context', icon:'plus', label:data.project.id === HOME ? 'Add an artifact' : 'Add a folder or artifact', open:adding, summary:[data.project.folders.length && count(data.project.folders.length,'folder'),data.files.length && count(data.files.length,'file')].filter(Boolean).join(', ') || 'Nothing yet', onAct:() => setAdding(!adding)},adding && h(Picker,{ctx, data, change, done:() => setAdding(false)}),
    data.project.folders.map(f => h('div',{key:f.path, className:'pj-item', title:f.path, 'data-missing':f.exists ? undefined : ''},h(Icon,{name:'folder'}),h('b',null,baseName(f.path)),h('span',{className:'pj-item__note'},!f.exists ? 'not found' : f.main ? 'main folder' : 'folder'),
      !f.main && h('div',{className:'pj-acts'},h(IconButton,{icon:'close', label:`Take ${baseName(f.path)} off this project`, disabled:act.busy, onClick:() => post('/folders/remove',{path:f.path})})))),
    data.files.map(f => h('div',{key:f.kind + f.id, className:'pj-item', title:f.title},h(Icon,{name:'file'}),h('b',null,f.title),h('span',{className:'pj-item__note'},'Artifacts'),
      h('div',{className:'pj-acts'},h(IconButton,{icon:'close', label:`Take ${f.title} off this project`, disabled:act.busy, onClick:() => post('/files/remove',{kind:f.kind, id:f.id})})))),
    data.project.id === HOME && !data.files.length && !adding && h('p',{className:'pj-none'},'No artifacts yet.'),h(Alert,null,act.error));
}
function Memory({data}) {
  const n = data.notes;
  if (data.general) {
    const all = data.general.flatMap(g => g.entries);
    const open = () => host.navigate(projectRoute(HOME,'notes'));
    return h(Section,{title:'Memory', icon:'open', label:'Open your general memory', summary:all[0] ?? 'Nothing yet', onAct:open, onOpen:open});
  }
  const open = () => host.navigate(projectRoute(data.project.id,'notes'));
  return h(Section,{title:'Memory', icon:'open', label:'Open the notes', summary:n.length ? `${count(n.length,'note')}, ${lastAdded(Math.max(...n.map(x => x.created_at)))}` : 'Nothing yet', onAct:open, onOpen:open});
}
function JobForm({ctx, data, change, done}) {
  const [f,setF] = useState({prompt:'', every:'week', day:'1', time:'08:00'}), act = useAction(), set = key => e => setF({...f, [key]:e.target.value}), schedule = cronOf(f);
  const save = async e => { e.preventDefault(); const out = await act.run(() => ctx.rest(`/projects/${data.project.id}/jobs`,{method:'POST', body:{prompt:f.prompt, schedule}})); if (out) { change(out); done() } };
  return h('form',{className:'pj-pick', onSubmit:save, onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); done() } }},
    h('textarea',{className:'pj-field', autoFocus:true, 'aria-label':'What to do', placeholder:'What should Hermes do?', value:f.prompt, onChange:set('prompt')}),
    h('div',{className:'pj-pair'},h('select',{className:'pj-field', 'aria-label':'How often', value:f.every, onChange:set('every')},h('option',{value:'day'},'Every day'),h('option',{value:'weekday'},'Weekdays'),h('option',{value:'week'},'Every week')),
      f.every === 'week' && h('select',{className:'pj-field', 'aria-label':'Day', value:f.day, onChange:set('day')},DAYS.map((d,i) => h('option',{key:d, value:String(i)},d))),
      h('input',{className:'pj-field', type:'time', 'aria-label':'Time', value:f.time, onChange:set('time')})),
    h('div',{className:'pj-save'},h('button',{type:'submit', disabled:act.busy || !f.prompt.trim() || !schedule},'Schedule'),h('button',{type:'button', onClick:done},'Cancel')),h(Alert,null,act.error));
}
function Jobs({ctx, data, change}) {
  const [adding,setAdding] = useState(false), act = useAction();
  const go = (job, action) => act.run(async () => change(await ctx.rest(`/projects/${data.project.id}/jobs/${enc(job.job_id)}/${action}`,{method:'POST', body:{}})));
  return h(Section,{title:'Scheduled', icon:'plus', label:'Schedule a job', open:adding, summary:data.jobs.length === 1 ? `${data.jobs[0].name || 'Job'}, ${nextRun(data.jobs[0])}` : data.jobs.length ? count(data.jobs.length,'job') : data.jobsError || 'Nothing yet', onAct:() => setAdding(!adding)},adding && h(JobForm,{ctx, data, change, done:() => setAdding(false)}),
    data.jobs.map(j => { const paused = nextRun(j) === 'Paused', name = j.name || j.prompt_preview || 'Job';
      return h('div',{key:j.job_id, className:'pj-item', title:j.prompt_preview || name},h(Icon,{name:'clock'}),h('b',null,name),h('span',{className:'pj-item__note'},nextRun(j)),
        h('div',{className:'pj-acts'},h(IconButton,{icon:paused ? 'play' : 'pause', label:`${paused ? 'Resume' : 'Pause'} ${name}`, disabled:act.busy, onClick:() => go(j,paused ? 'resume' : 'pause')}),
          h(IconButton,{icon:'close', label:`Delete ${name}`, disabled:act.busy, onClick:() => { if (window.confirm(`Delete the job "${name}"? This cannot be undone.`)) go(j,'remove') }}))) }),
    !data.jobs.length && !adding && h('p',{className:'pj-none'},data.jobsError || 'Nothing scheduled.'),h(Alert,null,act.error));
}
function Description({ctx, project, change}) {
  const [text,setText] = useState(project.description), act = useAction();
  const save = () => { if (text.trim() !== project.description) act.run(async () => change(await ctx.rest(`/projects/${project.id}/about`,{method:'PUT', body:{description:text}}))) };
  return h('div',null,h('input',{className:'pj-desc', 'aria-label':'Description', placeholder:'Add a short description', maxLength:300, value:text, onChange:e => setText(e.target.value), onBlur:save, onKeyDown:e => { if (e.key === 'Enter') e.target.blur() }}),h(Alert,null,act.error));
}

function Notes({ctx, data, change}) {
  const [editing,setEditing] = useState(null), act = useAction(), at = `/projects/${data.project.id}/notes`, max = data.limits.note;
  const save = id => async text => { const out = await act.run(() => ctx.rest(id === 'new' ? at : `${at}/${id}`,{method:id === 'new' ? 'POST' : 'PUT', body:{text}})); if (out) { change(out); setEditing(null) } };
  const open = id => { act.setError(''); setEditing(id) }, form = (id, value) => h(Editor,{key:id, value, label:'Note', max, busy:act.busy, error:act.error, onSave:save(id), onCancel:() => setEditing(null), placeholder:'One fact about this project'});
  return h('div',{style:{maxWidth:'46rem'}},h('button',{type:'button', className:'pj-back', onClick:() => host.navigate(projectRoute(data.project.id))},h(Icon,{name:'back'}),data.project.name),h('h1',null,'Memory'),
    h('p',{className:'pj-desc'},'What chats in this project remember. New chats read it when they start, along with your general memory.'),
    h('div',{className:'pj-head', style:{marginTop:30}},h('h2',{className:'pj-cap'},'Notes'),h(IconButton,{icon:'plus', label:'Add a note', onClick:() => open('new')})),editing === 'new' && form('new',''),
    h('ul',{className:'pj-list'},data.notes.map(n => h('li',{key:n.id},editing === n.id ? form(n.id,n.text) : h('div',{className:'pj-note'},h('p',{className:'pj-text'},n.text),
      h('div',{className:'pj-acts'},h(IconButton,{icon:'edit', label:'Edit note', onClick:() => open(n.id)}),h(IconButton,{icon:'close', label:'Delete note', disabled:act.busy, onClick:() => act.run(async () => change(await ctx.rest(`${at}/${n.id}`,{method:'DELETE'})))})),
      h('span',null,`${n.source === 'you' ? 'You' : 'From a chat'}, ${lastAdded(n.created_at)}`))))),
    !data.notes.length && editing !== 'new' && h('p',{className:'pj-none'},'No notes yet.'),editing === null && h(Alert,null,act.error));
}
function General({data}) {
  return h('div',{style:{maxWidth:'46rem'}},h('button',{type:'button', className:'pj-back', onClick:() => host.navigate(projectRoute(HOME))},h(Icon,{name:'back'}),'Home'),h('h1',null,'Memory'),
    h('p',{className:'pj-desc'},'What Hermes remembers in every chat. To change something, ask it to in a chat.'),
    data.general.map(g => h('section',{key:g.title, style:{marginTop:30}},h('h2',{className:'pj-cap'},g.title),g.entries.length ? h('ul',{className:'pj-list'},g.entries.map((e,i) => h('li',{key:i},h('p',{className:'pj-text', style:{padding:'14px 0 12px'}},e)))) : h('p',{className:'pj-none', style:{marginTop:10}},'Nothing yet.'))));
}
function Project({ctx, id, view}) {
  const [data,setData] = useState(null), [error,setError] = useState(null), change = useCallback(next => setData(d => d && {...d, ...next}),[]);
  useEffect(() => {
    let live = true;
    const load = () => { if (document.visibilityState !== 'hidden') ctx.rest(`/projects/${enc(id)}`).then(async d => { if (!isKnown(ctx.storage,id)) await settled(ctx).catch(() => {}); if (live) { setData(d); setError(null) } },e => { if (live) setError(problem(e).text) }) };
    load(); window.addEventListener('focus',load);
    return () => { live = false; window.removeEventListener('focus',load) };
  },[ctx,id,view]);
  if (!data) return h('div',{className:'pj-in'},error && h('p',{className:'pj-none', role:'alert'},error));
  const part = {ctx, data, change};
  if (view === 'notes') return h('div',{className:'pj-in', key:'notes'},data.general ? h(General,part) : h(Notes,part));
  return h('div',{className:'pj-page', key:'page'},h(Hero,{ctx, project:data.project, picker:props => h(IconButton,{icon:'figure', ...props})},data.project.id === HOME ? h('p',{className:'pj-desc'},'Chats that are not in a project.') : h(Description,{ctx, project:data.project, change})),
    h('div',{className:'pj-grid'},h('div',{style:{minWidth:0}},h(Composer,{ctx, project:data.project}),h(Chats,{project:data.project})),
      h('div',{className:'pj-side'},h(Instructions,part),h(Context,part),h(Memory,part),h(Jobs,part))));
}
// A folder Hermes found by itself becomes a project the first time its page is opened. Its address then is the project's.
function Folder({ctx, path}) {
  const [error,setError] = useState('');
  useEffect(() => { let live = true; ctx.rest('/adopt',{method:'POST', body:{path}}).then(a => { if (live) location.replace(`#${projectRoute(a.id)}`) },e => { if (live) setError(problem(e).text) }); return () => { live = false } },[ctx,path]);
  return h('div',{className:'pj-in'},error && h('p',{className:'pj-none', role:'alert'},error));
}
function List({ctx, create}) {
  const [rows,setRows] = useState(null), [form,setForm] = useState(create && !globalThis.hermesOpenNewProject), [error,setError] = useState('');
  const load = useCallback(() => settled(ctx),[ctx]);
  useEffect(() => { let live = true; load().then(list => { if (live) setRows(list) },e => { if (live) setError(problem(e).text) }); return () => { live = false } },[load]);
  const start = () => { if (globalThis.hermesOpenNewProject) globalThis.hermesOpenNewProject(); else setForm(true) };   // a customized Hermes opens it over the whole window
  useEffect(() => { if (!create) return; start(); if (globalThis.hermesOpenNewProject) host.navigate(ROUTE) },[create]);
  const shut = () => { setForm(false); if (create) host.navigate(ROUTE) };
  if (form) return h('div',{style:{height:'100%'}, onKeyDown:e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); shut() } }},h(NewProject,{ctx, load, useAction, Icon, IconButton, Alert, close:shut,
    pickFolders:async () => { const path = await ctx.os.pickOpenPath({title:'Use an existing folder', directories:true}); return path ? [path] : [] },
    // The page shows an idea's first line as the description. A longer one is what the chats should know, so it becomes the instructions.
    opened:async (id, idea, lost) => {
      if (idea && idea !== aboutOf(idea) && id !== HOME) await ctx.rest(`/projects/${enc(id)}/instructions`,{method:'PUT', body:{text:idea, version:0}}).catch(() => lost.push('the idea'));
      if (lost.length) host.notify?.({kind:'warning', message:`Not added to the project: ${lost.join(', ')}`});
      host.navigate(projectRoute(id));
    }}));
  return h('div',{className:'pj-in'},h('h1',{className:'pj-cap'},'Projects'),
    h('p',{className:'pj-save', style:{margin:'26px 0 6px'}},h('button',{type:'button', onClick:start},'New project')),
    h(Wall,{ctx, rows:rows && [{id:HOME, name:'Home'},...rows], open:p => host.navigate(projectRoute(p.id))}),
    h(Alert,null,error));
}
function Page({ctx}) {
  const r = useRoute(), profile = useValue(host.state.profile);
  return h('section',{className:'pj', 'aria-label':'Project'},h('style',null,modelCss + css),profile !== 'default' ? h('div',{className:'pj-in'},h('p',{className:'pj-none'},'Projects belong to your default Hermes profile. Switch to it to open them.'))
    : r.view === 'folder' ? h(Folder,{ctx, path:r.path, key:r.path}) : r.view === 'list' ? h(List,{ctx, create:r.create}) : r.view === 'missing' ? h('div',{className:'pj-in'},h('p',{className:'pj-none', role:'alert'},'This project is no longer in Hermes.')) : h(Project,{ctx, id:r.id, view:r.view, key:r.id}));
}

export default {
  id:'pm-projects',
  name:'Projects',
  register(ctx) {
    ctx.register({id:'project', area:'routes', title:'Project', data:{path:ROUTE}, render:() => h(Page,{ctx})});
    const command = (id, label, path, keywords) => ctx.register({id, area:PALETTE_AREA, data:{id, label, keywords, run:() => host.navigate(path)}});
    command('open-projects','Open Projects',ROUTE,['project','projects','instructions','notes']);
    command('new-project-page','New Project',`${ROUTE}?new=1`,['project','create','new']);
    // For the greeting of a new chat (pm-girl-splash): the fragment of the project the chat is in, and
    // the default for a bare name. `null` for Home: the Hermes girl greets there. `undefined`: not known yet, the event says when it is.
    let asking = false, asked = false;
    const figure = id => {
      if (!/^p_/.test(id ?? '')) return null;
      const shape = f => f ? {id:f.id, src:f.src, tall:f.tall, hangs:Boolean(f.hangs), seat:f.seat ?? 0} : null;
      const project = names.get(id);
      if ((!project || !isKnown(ctx.storage,id)) && !asking) { asking = true; learn().then(() => { asking = false; asked = true; window.dispatchEvent(new CustomEvent('hermes-project-figure',{detail:id})) }) }
      if (!project && !asked) return undefined;
      return shape(project && FRAGMENTS[figureOf(ctx.storage,project,LIST)] || FRAGMENTS[DEFAULT]);
    };
    const learn = () => settled(ctx).catch(() => {}), tell = () => window.dispatchEvent(new CustomEvent('hermes-project-figure',{detail:HOME}));
    if (host.state.profile.get() === 'default') void learn().then(tell);
    // An unmodified Hermes does not say which project a chat is in, only its folder. A folder of no known project is looked up once: the project may be new.
    const looked = new Set(), projectOf = folder => {
      const at = String(folder ?? '').replace(/\/+$/,''), mine = at && [...names.values()].filter(p => p.path && `${at}/`.startsWith(`${p.path.replace(/\/+$/,'')}/`)).sort((a,b) => b.path.length - a.path.length)[0];
      if (at && !mine && !looked.has(at)) { looked.add(at); void learn().then(tell) }
      return mine ? mine.id : null;
    };
    globalThis.hermesProjectOf = projectOf; ctx.onDispose(() => { if (globalThis.hermesProjectOf === projectOf) delete globalThis.hermesProjectOf });
    // Whoever greeted before this was here asks again.
    globalThis.hermesProjectFigure = figure; window.dispatchEvent(new CustomEvent('hermes-project-figure',{detail:HOME})); ctx.onDispose(() => { if (globalThis.hermesProjectFigure === figure) delete globalThis.hermesProjectFigure });
    // New project, drawn here and opened by a customized Hermes. One component for as long as this is loaded, or what is typed would be lost.
    const make = props => h('section',{className:'pj'},h('style',null,css),h(NewProject,{...props, ctx, useAction, Icon, IconButton, Alert, load:() => settled(ctx)}));
    globalThis.hermesNewProject = make; ctx.onDispose(() => { if (globalThis.hermesNewProject === make) delete globalThis.hermesNewProject });
    const style = document.createElement('style'); style.textContent = css.slice(css.indexOf('[data-pj-open]')); document.head.append(style);
    const stop = installSidebar(path => host.navigate(path),path => ctx.rest('/adopt',{method:'POST', body:{path}}).then(a => host.navigate(projectRoute(a.id)),e => host.notify?.({kind:'error', message:problem(e).text})));
    ctx.onDispose(() => { stop(); style.remove() });
  }
};
