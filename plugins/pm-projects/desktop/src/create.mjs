// New project: the project's page before it exists. The name is typed where it will stand, and the painting the project
// will get stands in front of it. It is the best match for the name until one is chosen on the wheel at the right (wheel.mjs).
// It fills the Projects page. A customized Hermes opens it over the whole window instead (its src/personal/new-project.tsx)
// and brings `suggestIdea`, which only it can do; without that there is no such button.
// `pickFolders` asks for folders, `opened` goes to the new project.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { above, fit } from '../../../_shared/letters.mjs';
import { FRAGMENTS, LIST } from '../../../_shared/fragments.mjs';
import { chooseFigure, nextFigure } from './figures.mjs';
import { HOME, aboutOf, baseName, nameOf, setIn } from './logic.mjs';
import { Wheel } from './wheel.mjs';
import { stageOf } from './wheel-logic.mjs';

const EMPTY = 'New project', PAUSE = 450;
const BARE = {room:.66, pair:.66};   // until a painting is there: the name leaves it its place, so it does not jump when it comes

// As wide as the place it fills allows with the wheel beside it and everything under the line still in sight.
function useStage(root) {
  const [stage,setStage] = useState(() => stageOf(window.innerWidth,window.innerHeight));
  useLayoutEffect(() => { const place = root.current.parentElement, read = () => { if (place.clientWidth) setStage(was => { const is = stageOf(place.clientWidth,place.clientHeight); return is.width === was.width && is.shift === was.shift ? was : is }) }; read(); const seen = new ResizeObserver(read); seen.observe(place); return () => seen.disconnect() },[]);
  return stage;
}

// The large letters are the field itself. Where the page would break the name, the field has a line break in place of the
// space, so every letter keeps its number and the cursor its place.
function Name({name, setName, layout, eases, submit, busy}) {
  const field = useRef(null), caret = useRef(null), [raw,setRaw] = useState(null), {lines, size, tops, height} = layout, rows = lines.length;
  useLayoutEffect(() => { if (caret.current && document.activeElement === field.current) field.current.setSelectionRange(...caret.current); caret.current = null });
  useEffect(() => { field.current?.focus() },[]);
  const take = el => { caret.current = [nameOf(el.value.slice(0,el.selectionStart)).length,nameOf(el.value.slice(0,el.selectionEnd)).length]; setRaw(null); setName(nameOf(el.value)) };
  const top = tops[0] - .3 * size, tall = (.9 * rows + .7) * size;   // the air above and below holds what stands out of the lines
  return h('textarea',{ref:field, className:'pj-make__name', 'data-eases':eases ? '' : undefined, 'aria-label':'Project name', placeholder:lines.join('\n'), rows, maxLength:80, spellCheck:false, autoComplete:'off', disabled:busy, value:raw ?? (name ? setIn(name,lines) : ''),
    style:{top, height:tall, left:-.035 * size, fontSize:size, padding:`${.35 * size}px 0`, clipPath:above(top,tall,height)},
    onChange:e => e.nativeEvent.isComposing ? setRaw(e.target.value) : take(e.target), onCompositionEnd:e => take(e.target),
    onKeyDown:e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }});
}

export function NewProject({ctx, load, useAction, Icon, IconButton, Alert, close, opened, pickFolders, suggestIdea}) {
  const root = useRef(null), {width, shift} = useStage(root), [name,setName] = useState(''), [idea,setIdea] = useState(''), [folders,setFolders] = useState([]), [projects,setProjects] = useState(null), [figure,setFigure] = useState(null), [passing,setPassing] = useState(null), [thinking,setThinking] = useState(false), act = useAction();
  const live = useRef(true), wheel = useRef(null), byHand = useRef(false), made = useRef(''), painting = FRAGMENTS[figure], layout = fit(name.trim() || EMPTY,width,painting ?? BARE), as = `${name}|${width}`;
  const best = () => nextFigure(ctx.storage,projects ?? [],{name:name.trim(), description:aboutOf(idea)},LIST);
  // The letters make room for the painting that is coming, and glide only for that: typing sets them at once.
  const chosen = (id, hand) => { if (hand) byHand.current = true; made.current = as; setFigure(id) };
  useEffect(() => { live.current = true; load().then(list => { if (live.current) setProjects(list) },() => { if (live.current) setProjects([]) }); return () => { live.current = false } },[]);
  useEffect(() => { if (!projects || byHand.current) return; const soon = setTimeout(() => { if (!byHand.current) wheel.current?.show(best()) },figure ? PAUSE : 0); return () => clearTimeout(soon) },[name,idea,projects]);
  const ready = Boolean(name.trim()) && !act.busy;
  const make = () => ready && act.run(async () => {
    const picked = byHand.current ? figure : best(), {id} = await ctx.rest('/projects',{method:'POST', body:{name:name.trim(), folder:folders[0] ?? null, description:aboutOf(idea)}});
    if (picked && id !== HOME) chooseFigure(ctx.storage,{id},picked);   // the one that was shown
    // From here on the project is there: nothing may bring this view back to make it a second time.
    const lost = [];
    for (const path of folders.slice(1)) await ctx.rest(`/projects/${encodeURIComponent(id)}/folders`,{method:'POST', body:{path}}).catch(() => lost.push(baseName(path)));
    await opened(id,idea.trim(),lost);
  });
  const pick = async () => {
    const more = (await pickFolders().catch(() => [])).filter(Boolean); if (!live.current || !more.length) return;
    setFolders(have => [...new Set([...have,...more])]); setName(have => have.trim() ? have : nameOf(baseName(more[0])).slice(0,80));
  };
  const suggest = async () => { setThinking(true); const text = await suggestIdea(name.trim()).catch(() => ''); if (live.current) { setThinking(false); if (text) setIdea(text) } };
  return h('div',{ref:root, className:'pj-make', 'data-figure':figure ?? undefined},h('div',{className:'pj-make__drag'}),h(IconButton,{icon:'close', label:'Close', onClick:close}),
    h('form',{style:{width, left:-shift}, 'aria-busy':act.busy, onSubmit:e => { e.preventDefault(); make() }},
      h('div',{className:'pj-make__stage', style:{height:layout.height}},
        h(Name,{name, setName, layout, eases:made.current === as, submit:make, busy:act.busy}),h('i',{className:'pj-line'})),
      h('div',{className:'pj-make__under'},
        h('div',{className:'pj-box'},h('textarea',{'aria-label':'Idea', placeholder:'What is it about?', value:idea, disabled:act.busy, onChange:e => setIdea(e.target.value), onKeyDown:e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); make() } }}),
          suggestIdea && h('div',{className:'pj-box__row'},h(IconButton,{icon:'spark', label:thinking ? 'Writing an idea' : 'Write an idea for me', disabled:thinking || act.busy, 'data-busy':thinking || undefined, onClick:suggest}))),
        h('div',{className:'pj-side'},h('section',null,h('div',{className:'pj-head'},h('h2',{className:'pj-cap'},h('b',null,'Painting'),h('span',null,FRAGMENTS[passing]?.title ?? '')))),
          h('section',null,h('div',{className:'pj-head'},h('h2',{className:'pj-cap'},h('b',null,folders.length > 1 ? 'Folders' : 'Folder'),!folders.length && h('span',null,'New, in Projects')),h(IconButton,{icon:'plus', label:'Add a folder', disabled:act.busy, onClick:pick})),
            folders.length > 0 && h('ul',null,folders.map(path => h('li',{key:path, className:'pj-item', title:path},h(Icon,{name:'folder'}),h('b',null,baseName(path)),h(IconButton,{icon:'close', label:`Leave out ${baseName(path)}`, disabled:act.busy, onClick:() => setFolders(have => have.filter(p => p !== path))}))))),
          h(Alert,null,act.error),h('button',{type:'submit', className:'pj-go', disabled:!ready},h('span',null,act.busy ? 'Creating' : 'Create'))))),
    h(Wheel,{list:LIST, api:wheel, width, height:layout.height, now:figure, front:setPassing, chosen, disabled:act.busy}));
}
