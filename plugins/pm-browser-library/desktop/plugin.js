import {host, useValue, PALETTE_AREA, ROUTES_AREA} from '@hermes/plugin-sdk'
import * as sdk from '@hermes/plugin-sdk'
import {useEffect,useState} from 'react'
import {jsx, jsxs} from 'react/jsx-runtime'

// Work library: the Chrome import stays local (IndexedDB) and is never
// consulted by the research actions. Research metadata is read from the app's
// own projects RPC, and draft writes go through the app's composer bus. No
// page injection, no implicit history read and no send.
const ID='pm-browser-library', route='/pm-browser-library', key='work-library-v1'
const RESEARCH_DB='pm-browser-research-local', RESEARCH_STORE='entries'
const MAX_TITLE=300, MAX_EXCERPT=4000, MAX_NOTE=2000

/** Only absolute http(s) URLs without credentials are accepted. */
function safeURL(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null}catch{return null}}
function bookmarks(raw){
  if(!/NETSCAPE-Bookmark-file-1/i.test(raw))throw Error('Choose an HTML file exported by Chrome Bookmark Manager.')
  // Template contents are inert: embedded icons, scripts and other resources never load.
  const template=document.createElement('template');template.innerHTML=raw
  const stack=[], out=[]
  function visit(parent,level){if(level>128)throw Error('Bookmark nesting is too deep.');let folder='';for(const e of parent.children){
    if(e.tagName==='H3')folder=e.textContent.trim()
    else if(e.tagName==='A'){const url=safeURL(e.getAttribute('href'));if(url)out.push({url,title:e.textContent.trim()||url,folder:stack.slice(),kind:'bookmark'})}
    else if(e.tagName==='DL'){if(folder)stack.push(folder);visit(e,level+1);if(folder)stack.pop();folder=''}
    else if(['DT','P','DD'].includes(e.tagName))visit(e,level+1)
  }}visit(template.content,0);return out
}
function history(raw,days){const list=JSON.parse(raw)['Browser History'];if(!Array.isArray(list))throw Error('Choose a Chrome Takeout Browser History JSON file.');const out=[],now=Date.now(),min=days==='all'?0:now-Number(days)*86400000;for(const e of list){if(!e)continue;const url=safeURL(e.url),time=Number(e.time_usec)/1000;if(url&&Number.isFinite(time)&&time>0&&time>=min&&time<=now)out.push({url,title:String(e.title||url),kind:'history',time})}return out}
function merge(a,b){const m=new Map();for(const r of [...a,...b]){const k=JSON.stringify([r.kind,r.folder||[],r.url,r.kind==='bookmark'?r.title:'']);if(!m.has(k)||(r.time||0)>(m.get(k).time||0))m.set(k,r)}return [...m.values()]}
const btn=(label,onClick,disabled=false)=>jsx('button',{className:'rounded border px-3 py-1',type:'button',onClick,disabled,children:label})
// Do not use synced preferences or the gateway for browser history.
function library(action,batch){return new Promise((resolve,reject)=>{
  const open=indexedDB.open('pm-browser-library-local',1);open.onupgradeneeded=()=>open.result.createObjectStore('libraries');open.onerror=()=>reject(Error('Local storage unavailable.'));
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('libraries',action==='read'?'readonly':'readwrite'),store=tx.objectStore('libraries');let next=[];
    tx.oncomplete=()=>{db.close();resolve(next);if(action!=='read')try{window.dispatchEvent(new Event('pm-browser-library:changed'))}catch{}};tx.onabort=()=>{db.close();reject(Error('Local storage transaction failed.'))};
    if(action==='erase'){store.delete(key);return}if(action==='replace'){next=batch;store.put(next,key);return}const req=store.get(key);req.onsuccess=()=>{next=req.result||[];if(action==='save'){next=merge(next,batch);store.put(next,key)}};
  }})}
// Path import: the last path is a per-device convenience only; storage is unchanged.
const PATH_KEY='pm-browser-library:last-import-path'
function lastPath(){try{return localStorage.getItem(PATH_KEY)||''}catch{return ''}}
function rememberPath(value){try{localStorage.setItem(PATH_KEY,value)}catch{}}
function dataURLText(value){const m=/^data:[^,]*;base64,/.exec(String(value||''));if(!m)throw Error('Could not read that file.');const bin=atob(value.slice(m[0].length)),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new TextDecoder().decode(bytes)}
/** Read a file by path through the app's own bridge (window.hermesDesktop.readFileText,
 *  the same door the app's file preview uses). That read is capped at a 512 KiB
 *  preview, so a truncated result is re-read whole through readFileDataUrl. */
async function readHostText(path){
  const bridge=typeof window!=='undefined'?window.hermesDesktop:null
  if(!bridge||typeof bridge.readFileText!=='function')throw Error('Reading a file by path is unavailable in this Desktop build. Use the file picker.')
  const fail=e=>Error('Could not read that file: '+(String(e&&e.message||e||'unknown error').replace(/^Error invoking remote method '[^']*': (?:Error: )?/,'')))
  let result
  try{result=await bridge.readFileText(path)}catch(e){throw fail(e)}
  if(!result||result.ok===false||typeof result.text!=='string')throw fail(result&&(result.message||result.error)||'file not found')
  if(result.binary)throw Error('That file is not a bookmarks HTML export.')
  if(!result.truncated)return result.text
  if(typeof bridge.readFileDataUrl!=='function')throw Error('That file is too large to read by path. Use the file picker.')
  let whole
  try{whole=await bridge.readFileDataUrl(path)}catch(e){throw fail(e)}
  if(typeof whole!=='string')throw fail(whole&&(whole.message||whole.error)||'file not found')
  return dataURLText(whole)
}

// ── research model ──────────────────────────────────────────────────────────
// Every scope carries the owning gateway + profile + project. A bare profile
// name is not enough: two gateways can expose the same profile name, so a key
// that omitted the connection would leak one gateway's research into another's.

function cleanLine(value,max){return String(value==null?'':value).replace(/\s+/g,' ').trim().slice(0,max)}
function cleanBlock(value,max){return String(value==null?'':value).replace(/\r\n?/g,'\n').replace(/[ \t]+$/gm,'').trim().slice(0,max)}
function normalizeOwner(owner){
  return {
    connectionId:String(owner&&owner.connectionId||'').trim()||'local',
    profile:String(owner&&owner.profile||'').trim()||'default'
  }
}
function baseName(value){
  const parts=String(value||'').replace(/[/\\]+$/,'').split(/[/\\]/).filter(Boolean)
  return parts[parts.length-1]||''
}
function titleFromURL(value){
  const safe=safeURL(value);if(!safe)return ''
  try{const u=new URL(safe);const last=u.pathname.split('/').filter(Boolean).pop();return cleanLine(last?decodeURIComponent(last):u.hostname,MAX_TITLE)||u.hostname}catch{return ''}
}
function hostOf(value){try{return new URL(value).host}catch{return String(value||'')}}
function projectRef(project){
  if(!project)return {id:'',name:'Home',path:''}
  return {
    id:String(project.id||'').trim(),
    name:cleanLine(project.name,120)||'Project',
    path:String(project.primary_path||project.path||'').trim()
  }
}
function scopeKey(owner,project){
  const o=normalizeOwner(owner), p=projectRef(project)
  return JSON.stringify([o.connectionId,o.profile,p.id?'id:'+p.id:(p.path?'path:'+p.path:'home')])
}
function projectFromResolved(result,cwd){
  const found=result&&result.project
  if(found&&found.id)return projectRef(found)
  const path=String(cwd||'').trim()
  if(!path)return null
  return {id:'cwd:'+path,name:baseName(path)||'Workspace',path,synthetic:true}
}
function projectOptions(projects,suggested){
  const seen=new Set(), out=[]
  const add=project=>{const ref=projectRef(project);if(!ref.id||seen.has(ref.id))return;seen.add(ref.id);out.push(ref)}
  if(suggested)add(suggested)
  const list=Array.isArray(projects)?[...projects]:[]
  list.sort((a,b)=>String(a&&a.name||'').localeCompare(String(b&&b.name||'')))
  for(const project of list)if(!(project&&project.archived))add(project)
  return out
}
function selectedProjectRef(id,projects,suggested){
  if(!id)return null
  const list=[...(Array.isArray(projects)?projects:[]),...(suggested?[suggested]:[])]
  const found=list.find(project=>String(project&&project.id||'')===id)
  return found?projectRef(found):{id,name:id,path:''}
}
function entryFor(input,owner,project,now=Date.now()){
  const url=safeURL(input&&input.url)
  if(!url)throw Error('Enter a web address beginning with http:// or https://.')
  const o=normalizeOwner(owner), p=projectRef(project)
  const source=['bookmark','preview','manual'].includes(input&&input.source)?input.source:'manual'
  return {
    id:'r_'+now.toString(36)+'_'+Math.random().toString(36).slice(2,8),
    savedAt:now,
    scope:scopeKey(o,p),
    owner:o,
    project:p,
    url,
    title:cleanLine(input&&input.title,MAX_TITLE)||titleFromURL(url)||url,
    excerpt:cleanBlock(input&&input.excerpt,MAX_EXCERPT),
    note:cleanLine(input&&input.note,MAX_NOTE),
    source
  }
}
/** Research actions only ever use bookmarks the user pointed at. History rows
 *  stay copy-only: they are a visit log, not a research selection. */
function researchEligible(row){return Boolean(row&&row.kind==='bookmark'&&safeURL(row.url))}
function entryInScope(entry,owner){return Boolean(entry&&entry.scope===scopeKey(owner,entry.project))}
function entryInProject(entry,owner,projectId){
  return entryInScope(entry,owner)&&entry.scope===scopeKey(owner,projectId?{id:projectId}:null)
}
function sortResearch(list){return [...list].sort((a,b)=>(b&&b.savedAt||0)-(a&&a.savedAt||0))}
function citationText(entry){
  const lines=['Research reference — '+(entry.title||entry.url),entry.url]
  if(entry.excerpt)lines.push('','Excerpt: '+entry.excerpt)
  if(entry.note)lines.push('','Note: '+entry.note)
  return lines.join('\n')
}
/** Read-only draft check, then append. Never replaces the draft and never
 *  submits: the composer bus fails closed when no visible surface owns the
 *  addressed chat. */
async function addResearchToDraft(entry,composer,sessionId,current=()=>true){
  if(!entry)return {ok:false,error:'No research item selected.'}
  if(!composer||typeof composer.getDraft!=='function'||typeof composer.insertText!=='function')
    return {ok:false,error:'The draft surface is unavailable in this Desktop build.'}
  const text=citationText(entry)
  if(!text.trim())return {ok:false,error:'This research item has nothing to add.'}
  const stale={ok:false,error:'The focused chat changed, so no reference was added.'}
  if(!current())return stale
  let existing
  try{existing=await composer.getDraft(sessionId)}
  catch{return {ok:false,error:'Could not read that chat’s draft, so nothing was changed.'}}
  if(!current())return stale
  if(existing===null)return {ok:false,error:'That chat is not open, so its draft was not changed. Open the chat and try again.'}
  let added=false
  try{added=await composer.insertText(sessionId,text,{mode:'block'})}
  catch{return {ok:false,error:'The draft did not accept the reference, so nothing was changed.'}}
  if(!added)return {ok:false,error:'The draft did not accept the reference, so nothing was changed.'}
  return {ok:true,text}
}
/** Parse the prompt the native preview's Annotate → Add to chat flow writes
 *  into the composer draft. This reads the draft only; the page itself is
 *  never scripted or inspected. The LAST prompt in the draft wins. */
function parseAnnotateDraft(value){
  const raw=String(value==null?'':value).replace(/\r\n?/g,'\n')
  const heads=Array.from(raw.matchAll(/^I left (?:a comment|\d+ comments?) on (https?:\/\/\S+) in the in-app browser\./gm))
  if(!heads.length)return null
  const head=heads[heads.length-1]
  const url=safeURL(head[1])
  if(!url)return null
  const comments=[]
  let current=null
  for(const line of raw.slice(head.index+head[0].length).split('\n')){
    const trimmed=line.trim()
    const start=/^Comment (\d+)\s*$/.exec(trimmed)
    if(start){
      if(current)comments.push(current)
      current={number:Number(start[1]),target:'',note:''}
      continue
    }
    if(!current)continue
    if(/^Group \d+ —/.test(trimmed)||/^Image \d+ marks the target/.test(trimmed)){
      comments.push(current);current=null;continue
    }
    const target=/^Target:\s*(.*)$/.exec(trimmed)
    if(target){current.target=target[1].trim();continue}
    const note=/^Note:\s*(.*)$/.exec(trimmed)
    if(note){current.note=note[1].trim();continue}
  }
  if(current)comments.push(current)
  const useful=comments.filter(comment=>comment.target||comment.note)
  return useful.length?{url,comments:useful}:null
}
function previewExcerpt(parsed){
  return parsed.comments.map(comment=>comment.note||comment.target).filter(Boolean).join('\n\n')
}

// ── research storage ────────────────────────────────────────────────────────
// A separate database from the work library, so the existing import path and
// its `work-library-v1` record are untouched. Reads are by scope index.

function memoryAdapter(){
  const items=new Map()
  return {
    async getAll(scope){return [...items.values()].filter(entry=>entry.scope===scope)},
    async get(id){return items.get(id)},
    async put(entry){items.set(entry.id,JSON.parse(JSON.stringify(entry)))},
    async delete(id){items.delete(id)}
  }
}
function createResearchStore(adapter){
  return {
    async list(scope){return sortResearch(await adapter.getAll(scope)).filter(entry=>entry&&entry.scope===scope)},
    async save(entry){
      if(!entry||!entry.scope)throw Error('Research entry is missing its scope.')
      if(entry.scope!==scopeKey(entry.owner,entry.project))throw Error('Research entry scope does not match its owner.')
      await adapter.put(entry)
      return entry
    },
    async remove(id,scope){
      const entry=await adapter.get(id)
      if(!entry||entry.scope!==scope)return false
      await adapter.delete(id)
      return true
    }
  }
}
function indexedDBAdapter(){
  const open=()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open(RESEARCH_DB,1)
    request.onupgradeneeded=()=>{
      const db=request.result
      if(!db.objectStoreNames.contains(RESEARCH_STORE)){
        const store=db.createObjectStore(RESEARCH_STORE,{keyPath:'id'})
        store.createIndex('scope','scope',{unique:false})
      }
    }
    request.onerror=()=>reject(Error('Local research storage unavailable.'))
    request.onsuccess=()=>resolve(request.result)
  })
  async function run(mode,operation){
    const db=await open()
    try{
      return await new Promise((resolve,reject)=>{
        let result
        const tx=db.transaction(RESEARCH_STORE,mode)
        try{result=operation(tx.objectStore(RESEARCH_STORE))}
        catch(error){reject(error);return}
        tx.oncomplete=()=>resolve(result)
        tx.onabort=()=>reject(Error('Local research storage transaction failed.'))
        tx.onerror=()=>reject(Error('Local research storage transaction failed.'))
      })
    }finally{db.close()}
  }
  return {
    getAll(scope){return run('readonly',store=>new Promise((resolve,reject)=>{
      const request=store.index('scope').getAll(scope)
      request.onsuccess=()=>resolve(request.result||[])
      request.onerror=()=>reject(Error('Could not read research items.'))
    }))},
    get(id){return run('readonly',store=>new Promise((resolve,reject)=>{
      const request=store.get(id)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(Error('Could not read the research item.'))
    }))},
    put(entry){return run('readwrite',store=>store.put(entry))},
    delete(id){return run('readwrite',store=>store.delete(id))}
  }
}
const researchStore=createResearchStore(indexedDBAdapter())

// ── projects ────────────────────────────────────────────────────────────────
// Project metadata comes from the focused chat's own gateway, never from the
// active socket by assumption. An ambiguous owner fails closed.

function ownerRoute(owner){
  const o=normalizeOwner(owner)
  if(!o.connectionId||o.connectionId==='local')return o.profile
  return {connectionId:o.connectionId,profile:o.profile,targetProfile:o.profile}
}
async function projectRequest(owner,method,params){
  const o=normalizeOwner(owner)
  const body={...(params||{}),profile:o.profile}
  if(typeof host.requestProfile==='function')return host.requestProfile(ownerRoute(owner),method,body)
  if(o.connectionId!=='local')throw Error('This Desktop build cannot route to that gateway.')
  return host.request(method,body)
}

// ── page ────────────────────────────────────────────────────────────────────

const blankCapture=()=>({url:'',title:'',excerpt:'',note:'',source:'manual'})
const shortId=value=>String(value||'').slice(0,8)
const sourceLabel=source=>source==='bookmark'?'bookmark':source==='preview'?'browser selection':'manual'

function ownerIdentity(owner){
  if(!owner)return null
  const o=normalizeOwner(owner)
  return JSON.stringify([o.connectionId,o.profile])
}

function Page({ctx}){
  const owner=useValue(host.state.focusedSessionOwner)
  const stored=useValue(host.state.focusedStoredSessionId)
  const runtime=useValue(host.state.focusedSessionId)
  return jsx(ScopedPage,{ctx},JSON.stringify([ownerIdentity(owner),stored,runtime]))
}

function ScopedPage({ctx}){
  const [rows,S]=useState([]),[pending,P]=useState(null),[file,F]=useState(null),[kind,K]=useState('bookmark'),[days,D]=useState('30'),[msg,M]=useState(''),[q,Q]=useState(''),[busy,B]=useState(false),[remove,R]=useState(false),[pathText,setPathText]=useState(lastPath)
  const [research,setResearch]=useState([]),[projects,setProjects]=useState([]),[suggested,setSuggested]=useState(null)
  const [projectId,setProjectId]=useState(''),[projectTouched,setProjectTouched]=useState(false),[projectNote,setProjectNote]=useState('')
  const [capture,setCapture]=useState(blankCapture),[rmsg,setRmsg]=useState(''),[rbusy,setRbusy]=useState(false),[removeId,setRemoveId]=useState(null)

  const owner=useValue(host.state.focusedSessionOwner)
  const focusedStored=useValue(host.state.focusedStoredSessionId)
  const cwd=useValue(host.state.cwd)
  const focusedRuntime=useValue(host.state.focusedSessionId)
  const activeRuntime=useValue(host.state.activeSessionId)
  const ownerKey=ownerIdentity(owner)
  const currentChat=()=>!!ownerKey&&ownerKey===ownerIdentity(host.state.focusedSessionOwner.get())
    &&focusedStored===host.state.focusedStoredSessionId.get()&&focusedRuntime===host.state.focusedSessionId.get()
  const targetChat=focusedStored||'new'

  useEffect(()=>{let active=true;const read=()=>library('read').then(r=>{if(active)S(r)},()=>{if(active)M('Local library unavailable.')});read();window.addEventListener('pm-browser-library:changed',read);return()=>{active=false;window.removeEventListener('pm-browser-library:changed',read)}},[])

  useEffect(()=>{setProjectTouched(false)},[focusedStored])

  useEffect(()=>{
    let active=true
    setProjects([]);setSuggested(null);setProjectTouched(false);setProjectId('');setProjectNote('')
    if(!owner)return
    projectRequest(owner,'projects.list').then(payload=>{
      if(active)setProjects(Array.isArray(payload&&payload.projects)?payload.projects:[])
    },()=>{if(active)setProjectNote('Project list unavailable; saving to this chat’s workspace or Home.')})
    return()=>{active=false}
  },[ownerKey])

  useEffect(()=>{
    let active=true
    setSuggested(null)
    if(!owner)return
    const isPrimary=!focusedStored||Boolean(focusedRuntime&&activeRuntime&&focusedRuntime===activeRuntime)
    const path=String(cwd||'').trim()
    if(!isPrimary||!path)return
    projectRequest(owner,'projects.for_cwd',{cwd:path}).then(result=>{
      if(active)setSuggested(projectFromResolved(result,path))
    },()=>{if(active)setSuggested(projectFromResolved(null,path))})
    return()=>{active=false}
  },[ownerKey,cwd,focusedStored,focusedRuntime,activeRuntime])

  useEffect(()=>{if(!projectTouched)setProjectId(suggested&&suggested.id||'')},[suggested&&suggested.id,projectTouched])

  useEffect(()=>{
    let active=true
    setResearch([]);setRemoveId(null)
    if(!owner)return
    const scope=scopeKey(owner,projectId?{id:projectId}:null)
    researchStore.list(scope).then(list=>{if(active)setResearch(sortResearch(list))},()=>{if(active)setRmsg('Research storage unavailable.')})
    return()=>{active=false}
  },[ownerKey,projectId])

  const clear=()=>{P(null);F(null);M('');R(false)}
  async function preview(){B(true);P(null);try{if(!file||file.size>64*1024*1024)throw Error('Choose an export smaller than 64 MB.');const raw=await file.text();const parsed=kind==='bookmark'?bookmarks(raw):history(raw,days);const batch=merge([],parsed);P(batch);M(`${batch.length} ${kind==='bookmark'?'bookmark entries':'distinct history pages'} eligible. Confirm only if this file came from your Work profile.`)}catch(e){M(e instanceof SyntaxError?'Invalid export format.':e.message)}finally{B(false)}}
  async function save(){B(true);try{const next=await library('save',pending);S(next);P(null);M(`Saved locally. ${next.length} entries in Work.`)}catch{M('Could not save and verify the complete import. Try a smaller export.')}finally{B(false)}}
  async function removeRow(r){if(busy)return;B(true);try{const id=x=>JSON.stringify([x.kind,x.folder||[],x.url,x.title||'',x.time||0]),target=id(r);let done=false;const next=(await library('read')).filter(x=>{if(!done&&id(x)===target){done=true;return false}return true});await library('replace',next);S(next);M(`Removed “${r.title||hostOf(r.url)}”. ${next.length} total.`)}catch{M('Could not remove that bookmark.')}finally{B(false)}}
  async function importPath(){const path=pathText.trim();if(busy||!path)return;B(true);P(null);R(false);try{if(!/^(\/|~\/|[A-Za-z]:[\\/])/.test(path))throw Error('Enter an absolute file path, for example /Users/you/Desktop/bookmarks.html.');rememberPath(path);const parsed=bookmarks(await readHostText(path));const before=(await library('read')).length;const next=await library('save',parsed);S(next);M(`${next.length-before} entries added, ${next.length} total.`)}catch(e){M(e instanceof Error&&e.message?e.message:'Could not import that file.')}finally{B(false)}}
  async function erase(){B(true);try{await library('erase');S([]);clear();Q('');M('Work library removed. The Chrome source is unchanged.')}catch{M('Could not remove the library.')}finally{B(false)}}

  const selectedProject=selectedProjectRef(projectId,projects,suggested)
  const options=projectOptions(projects,suggested)
  const ownerText=owner?`${normalizeOwner(owner).profile} · ${normalizeOwner(owner).connectionId}`:'no single owner'
  const chatText=focusedStored?`chat ${shortId(focusedStored)}`:'a new draft'
  const destination=selectedProject?selectedProject.name:'Home'

  function useRow(row){
    if(!researchEligible(row)){setRmsg('Only bookmark rows can be used for research.');return}
    setCapture({url:row.url,title:row.title,excerpt:'',note:'',source:'bookmark'});setRmsg('Loaded into the capture form. Add an excerpt or note, then save or add to draft.')
  }
  async function copyURL(url){try{M(await ctx.os.writeClipboard(url)?'URL copied. Paste it into the Hermes browser.':'Clipboard unavailable.')}catch{M('Clipboard unavailable.')}}

  async function saveCapture(){
    if(rbusy)return
    if(!currentChat()){setRmsg('Focus one chat before saving.');return}
    setRbusy(true)
    try{
      const entry=entryFor(capture,owner,selectedProjectRef(projectId,projects,suggested))
      await researchStore.save(entry)
      const list=await researchStore.list(entry.scope)
      if(!currentChat())return
      setResearch(sortResearch(list))
      setRmsg(`Saved to ${entry.project.name}. ${list.length} research item${list.length===1?'':'s'} in this project.`)
    }catch(e){setRmsg(e instanceof Error?e.message:'Could not save the research item.')}
    finally{setRbusy(false)}
  }

  async function addCapture(){
    if(rbusy)return
    if(!owner){setRmsg('Focus one chat before adding to its draft.');return}
    setRbusy(true)
    try{
      const entry=entryFor(capture,owner,selectedProjectRef(projectId,projects,suggested))
      const result=await addResearchToDraft(entry,host.composer,targetChat,currentChat)
      setRmsg(result.ok?'Added to this chat’s draft. Nothing was sent.':result.error)
    }catch(e){setRmsg(e instanceof Error?e.message:'Could not add the reference to the draft.')}
    finally{setRbusy(false)}
  }

  async function addSaved(entry){
    if(rbusy)return
    if(!owner){setRmsg('Focus one chat before adding to its draft.');return}
    if(!entryInProject(entry,owner,projectId)){setRmsg('That item belongs to another profile or project, so it was not added.');return}
    setRbusy(true)
    try{
      const result=await addResearchToDraft(entry,host.composer,targetChat,currentChat)
      setRmsg(result.ok?'Added to this chat’s draft. Nothing was sent.':result.error)
    }catch{setRmsg('Could not add the reference to the draft.')}
    finally{setRbusy(false)}
  }

  async function addRow(row){
    if(rbusy)return
    if(!owner){setRmsg('Focus one chat before adding to its draft.');return}
    if(!researchEligible(row)){setRmsg('Only bookmark rows can be added as research.');return}
    setRbusy(true)
    try{
      const entry=entryFor({url:row.url,title:row.title,source:'bookmark'},owner,selectedProjectRef(projectId,projects,suggested))
      const result=await addResearchToDraft(entry,host.composer,targetChat,currentChat)
      setRmsg(result.ok?`Added “${entry.title}” to this chat’s draft. Nothing was sent.`:result.error)
    }catch(e){setRmsg(e instanceof Error?e.message:'Could not add the bookmark to the draft.')}
    finally{setRbusy(false)}
  }

  async function saveRow(row){
    if(rbusy)return
    if(!currentChat()){setRmsg('Focus one chat before saving.');return}
    if(!researchEligible(row)){setRmsg('Only bookmark rows can be saved as research.');return}
    setRbusy(true)
    try{
      const entry=entryFor({url:row.url,title:row.title,source:'bookmark'},owner,selectedProjectRef(projectId,projects,suggested))
      await researchStore.save(entry)
      const list=await researchStore.list(entry.scope)
      if(!currentChat())return
      setResearch(sortResearch(list))
      setRmsg(`Saved “${entry.title}” to ${entry.project.name}. ${list.length} research item${list.length===1?'':'s'} in this project.`)
    }catch(e){setRmsg(e instanceof Error?e.message:'Could not save the bookmark.')}
    finally{setRbusy(false)}
  }

  async function removeSaved(entry){
    if(rbusy)return
    if(!currentChat()||!entryInProject(entry,owner,projectId))return
    setRbusy(true)
    try{
      const scope=scopeKey(owner,entry.project)
      const removed=await researchStore.remove(entry.id,scope)
      const list=await researchStore.list(scope)
      if(!currentChat())return
      setResearch(sortResearch(list))
      setRmsg(removed?'Research item removed.':'That item belongs to another project or profile, so it was not removed.')
    }catch{setRmsg('Could not remove the research item.')}
    finally{setRbusy(false);setRemoveId(null)}
  }

  async function scanDraft(){
    if(rbusy)return
    if(!currentChat()){setRmsg('Focus one chat before reading its draft.');return}
    setRbusy(true)
    try{
      const draft=await host.composer.getDraft(targetChat)
      if(!currentChat())return
      if(draft===null){setRmsg('That chat is not open, so there is no draft to read.');return}
      const parsed=parseAnnotateDraft(draft)
      if(!parsed){setRmsg('No in-app browser comment was found in this chat’s draft. In the Browser tab, use Annotate, then Add to chat.');return}
      setCapture({url:parsed.url,title:titleFromURL(parsed.url),excerpt:previewExcerpt(parsed),note:'',source:'preview'})
      setRmsg(`Read ${parsed.comments.length} browser comment${parsed.comments.length===1?'':'s'} from this chat’s draft. Review below, then save or add to draft.`)
    }catch{setRmsg('Could not read this chat’s draft.')}
    finally{setRbusy(false)}
  }

  function showBrowser(){
    if(typeof ctx.runAction!=='function'){setRmsg('The Browser tab control is unavailable in this Desktop build.');return}
    const result=ctx.runAction('view.showBrowser')
    if(result&&result.ok===false)setRmsg(result.error||'The Browser tab is unavailable.')
    else setRmsg('Browser tab toggled. Use Annotate there, then Add to chat; nothing is sent.')
  }

  const needle=q.trim().toLowerCase(),matched=needle?rows.filter(r=>[r.title,r.url,...(r.folder||[])].some(v=>v.toLowerCase().includes(needle))):rows.filter(r=>r.kind==='bookmark'),hits=matched.slice(0,needle?100:200)
  // No search: one section per bookmark folder, in bar order. Loose bookmarks come last.
  const layout=needle?[]:barLayout(rows),loose=layout.filter(e=>e.type==='link').map(e=>e.row)
  const groups=[...layout.filter(e=>e.type==='folder').map(e=>({name:e.name,items:e.items})),...(loose.length?[{name:'Bookmarks bar',items:loose}]:[])]
  const rowView=(r,id,showFolder)=>jsxs('div',{className:'py-1',children:[
    jsx('strong',{children:r.title}),
    jsx('div',{children:showFolder?`${r.folder&&r.folder.join(' / ')||r.kind} · ${hostOf(r.url)}`:hostOf(r.url)}),
    jsxs('div',{className:'flex flex-wrap gap-2',children:[
      btn('Copy URL',()=>copyURL(r.url),busy),
      researchEligible(r)&&btn('Save to project',()=>saveRow(r),rbusy),
      researchEligible(r)&&btn('Use for research',()=>useRow(r),rbusy),
      researchEligible(r)&&btn('Add to draft',()=>addRow(r),rbusy),
      r.kind==='bookmark'&&btn('Remove',()=>removeRow(r),busy)
    ]})
  ]},id)
  const researchContext=owner
    ? `Saving to ${destination} · ${ownerText} · ${chatText}`
    : 'This view has no single chat owner, so project saving is off. Focus one chat and try again.'

  return jsxs('section',{className:'h-full overflow-auto p-5 space-y-3',children:[
    jsx('h2',{className:'text-xl',children:'Work browser library'}),
    jsx('p',{children:'Bookmarks and history stay on this device; nothing is sent to chat by the import. Research actions only use bookmarks you point at, never the history rows.'}),

    jsxs('section',{className:'rounded border p-3 space-y-2',children:[
      jsx('h3',{className:'text-base',children:'Browser research'}),
      jsx('p',{className:'text-sm',children:'The Browser tab’s Annotate control is the safe selection path: it writes a comment into this chat’s draft without sending anything. Read that draft here, add an optional excerpt or note, then save it to the project or add a reference to the draft. Research stays in this device’s local library, under the selected project; it is not written into the project folder.'}),
      jsx('p',{className:'text-sm',role:'status',children:researchContext}),
      jsxs('label',{className:'text-sm flex flex-wrap items-center gap-2',children:['Project',
        jsx('select',{'aria-label':'Research project',disabled:rbusy||!owner,value:projectId,onChange:e=>{setProjectTouched(true);setProjectId(e.target.value)},children:[
          jsx('option',{value:'',children:'Home (no project)'},'home'),
          ...options.map(project=>jsx('option',{value:project.id,children:project.path?`${project.name} — ${project.path}`:project.name},project.id))
        ]},'project-select')
      ]}),
      projectNote&&jsx('p',{className:'text-sm',children:projectNote}),
      jsxs('div',{className:'flex flex-wrap gap-2',children:[
        btn('Show Browser tab',showBrowser,rbusy),
        btn('Read browser selection from draft',scanDraft,rbusy||!owner)
      ]}),
      jsx('input',{'aria-label':'Research URL',className:'w-full rounded border px-2 py-1',disabled:rbusy,placeholder:'https://example.com/page',value:capture.url,onChange:e=>setCapture({...capture,url:e.target.value})}),
      jsx('input',{'aria-label':'Research title',className:'w-full rounded border px-2 py-1',disabled:rbusy,placeholder:'Title (optional)',value:capture.title,onChange:e=>setCapture({...capture,title:e.target.value})}),
      jsx('textarea',{'aria-label':'Research excerpt',className:'w-full rounded border px-2 py-1',disabled:rbusy,rows:3,placeholder:'Excerpt or browser selection (optional)',value:capture.excerpt,onChange:e=>setCapture({...capture,excerpt:e.target.value})}),
      jsx('input',{'aria-label':'Research note',className:'w-full rounded border px-2 py-1',disabled:rbusy,placeholder:'Note (optional)',value:capture.note,onChange:e=>setCapture({...capture,note:e.target.value})}),
      jsxs('div',{className:'flex flex-wrap gap-2',children:[
        btn(`Save to ${destination}`,saveCapture,rbusy||!owner),
        btn('Add to draft',addCapture,rbusy||!owner),
        btn('Clear',()=>{setCapture(blankCapture());setRmsg('')},rbusy)
      ]}),
      jsx('p',{role:'status',children:rmsg}),

      jsx('h4',{className:'text-sm font-medium pt-2',children:`Saved in ${destination}`}),
      !research.length&&jsx('p',{className:'text-sm',children:'No research saved in this project yet.'}),
      jsx('div',{className:'space-y-2','data-testid':'pm-research-items',children:research.map(entry=>jsxs('div',{className:'py-1',children:[
        jsx('strong',{children:entry.title}),
        jsx('div',{children:`${entry.project&&entry.project.name||'Home'} · ${hostOf(entry.url)} · ${sourceLabel(entry.source)}`}),
        entry.excerpt&&jsx('p',{className:'text-sm',children:entry.excerpt}),
        entry.note&&jsx('p',{className:'text-sm',children:`Note: ${entry.note}`}),
        jsxs('div',{className:'flex flex-wrap gap-2',children:[
          btn('Add to draft',()=>addSaved(entry),rbusy),
          btn('Copy URL',()=>copyURL(entry.url),rbusy),
          removeId===entry.id?btn('Confirm removal',()=>removeSaved(entry),rbusy):btn('Remove',()=>setRemoveId(entry.id),rbusy),
          removeId===entry.id&&btn('Cancel',()=>setRemoveId(null),rbusy)
        ]})
      ]},entry.id))})
    ]}),

    jsx('hr',{}),
    jsx('p',{children:'Choose an export from your Work Chrome profile for the local bookmark/history library. History is a separate, optional import.'}),
    jsx('select',{'aria-label':'Import type',disabled:busy,value:kind,onChange:e=>{clear();K(e.target.value)},children:['bookmark','history'].map(v=>jsx('option',{value:v,children:v==='bookmark'?'Bookmarks HTML':'History JSON (Google Takeout)'},v))}),
    kind==='history'&&jsx('select',{'aria-label':'History range',disabled:busy,value:days,onChange:e=>{P(null);M('');D(e.target.value)},children:['30','90','all'].map(v=>jsx('option',{value:v,children:v==='all'?'All available history':`Last ${v} days`},v))}),
    jsx('input',{type:'file','aria-label':'Chrome export',disabled:busy,accept:kind==='bookmark'?'.html,.htm':'.json',onChange:e=>{clear();F(e.target.files[0])}},kind),
    btn('Preview import',preview,!file||busy),
    pending&&btn('Import into Work',save,busy||!pending.length),
    kind==='bookmark'&&jsxs('div',{className:'flex flex-wrap items-center gap-2',children:[
      jsx('input',{type:'text','aria-label':'Bookmarks file path',className:'min-w-0 flex-1 rounded border px-2 py-1',disabled:busy,spellCheck:false,placeholder:'/Users/you/Desktop/bookmarks.html',value:pathText,onChange:e=>setPathText(e.target.value),onKeyDown:e=>{if(e.key==='Enter')importPath()}}),
      btn('Import from path',importPath,busy||!pathText.trim())
    ]}),
    jsx('p',{role:'status',children:msg}),

    jsx('hr',{}),
    jsx('input',{type:'search','aria-label':'Search Work library',className:'w-full rounded border px-2 py-1',placeholder:`Search ${rows.length} saved entries`,value:q,onChange:e=>Q(e.target.value)}),
    (needle?hits.length>0:groups.length>0)&&jsx('p',{children:needle?`${matched.length} matching${matched.length>hits.length?`, first ${hits.length} shown`:''}`:`${groups.reduce((n,g)=>n+g.items.length,0)} bookmarks in ${groups.length} folders`}),
    needle&&!hits.length&&jsx('p',{children:'No matches.'}),
    ...(needle?hits.map((r,i)=>rowView(r,'hit'+i,true)):groups.flatMap((g,gi)=>[
      jsxs('h3',{className:'pm-bl-group',children:[g.name,jsx('span',{children:String(g.items.length)})]},'group'+gi),
      ...g.items.map((r,i)=>rowView(r,'g'+gi+'-'+i,false))
    ])),
    rows.length>0&&btn(remove?'Confirm removal of Work library':'Remove import',()=>remove?erase():R(true),busy),
    remove&&btn('Cancel removal',()=>R(false))
  ]})
}

// Bookmarks for the Browser pane. Where the app has a bookmarks row of its own
// (the SDK exports BROWSER_BOOKMARKS_AREA), the library hands it DATA: links,
// folders, remove and reorder; the app draws and opens them. Elsewhere (the
// stock web view) this plugin draws its own bar under the address field.
//
// That bar has no plugin door for "open this address", so a click goes through
// the pane's own address field: set its value, then send the Enter it already
// listens for. No OS-level input is involved.
//
// The bar matches the app's row: one quiet line of chips in the UI face, normal
// case, a hover fill, and whatever does not fit in the "more" menu at the right
// edge. Folders open as menus. Motion uses the theme's tokens, with fallbacks.
const BAR_CSS=`
.pm-bm-bar{--pm-bm-ink:var(--ui-text-secondary,#b4b4b4);--pm-bm-ink-strong:var(--foreground,#ededed);--pm-bm-fill:color-mix(in srgb,var(--ui-base,#fff) 6%,transparent);--pm-bm-fill-strong:color-mix(in srgb,var(--ui-base,#fff) 9%,transparent);--pm-bm-radius:calc(6px * var(--pm-corner-k,1));--pm-bm-fast:var(--motion-fast,120ms);--pm-bm-ease:var(--motion-ease,cubic-bezier(.22,1,.36,1));position:relative;flex:none;display:flex;flex-wrap:nowrap;align-items:center;gap:2px;min-width:0;max-width:100%;overflow-x:clip;padding:3px 6px;border-bottom:1px solid color-mix(in srgb,var(--ui-base,#fff) 7%,transparent);background:var(--ui-bg-chrome,#000);color:var(--pm-bm-ink);font:450 12px/1 var(--dt-font-sans,ui-sans-serif,system-ui,-apple-system,sans-serif);font-variant-caps:normal;font-style:normal;letter-spacing:0;text-transform:none;white-space:nowrap}
.pm-bm-bar[hidden],.pm-bm-bar [hidden]{display:none!important}
.pm-bm-bar>button{flex:none;display:inline-flex;align-items:center;gap:6px;min-width:24px;max-width:11rem;height:24px;padding:0 8px 0 7px;border:0;border-radius:var(--pm-bm-radius);corner-shape:var(--pm-corner-shape,round);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color var(--pm-bm-fast) var(--pm-bm-ease),color var(--pm-bm-fast) var(--pm-bm-ease),box-shadow var(--pm-bm-fast) var(--pm-bm-ease),opacity var(--pm-bm-fast) var(--pm-bm-ease)}
.pm-bm-bar>button:hover,.pm-bm-bar>button[aria-expanded="true"]{background:var(--pm-bm-fill);color:var(--pm-bm-ink-strong)}
.pm-bm-bar>button:active{background:var(--pm-bm-fill-strong)}
.pm-bm-bar button:focus-visible{outline:none;box-shadow:inset 0 0 0 1px var(--ui-stroke-secondary,currentColor)}
.pm-bm-bar .pm-bm-label{min-width:0;overflow:hidden;text-overflow:ellipsis}
.pm-bm-bar .pm-bm-mark{flex:none;width:12px;height:12px;opacity:.75}
.pm-bm-bar .pm-bm-caret{flex:none;margin-inline-start:-2px;opacity:.55}
.pm-bm-bar>.pm-bm-more{justify-content:center;width:28px;margin-inline-start:auto;padding:0}
.pm-bm-menu{position:absolute;top:100%;z-index:80;display:flex;flex-direction:column;gap:1px;min-width:12rem;max-width:min(18rem,calc(100% - 16px));max-height:60vh;overflow:auto;padding:4px;border:1px solid var(--ui-stroke-secondary,#222223);border-radius:calc(8px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);background:color-mix(in srgb,var(--ui-bg-elevated,#0c0c0d) 96%,transparent);box-shadow:0 10px 28px rgb(0 0 0 / .32);color:var(--pm-bm-ink-strong);transform-origin:top left;animation:pm-bm-menu-in var(--pm-bm-fast) var(--pm-bm-ease) both}
.pm-bm-menu[data-align="end"]{transform-origin:top right}
@keyframes pm-bm-menu-in{from{opacity:0;transform:translateY(-2px) scale(.98)}}
.pm-bm-menu button{flex:none;display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:0 8px;border:0;border-radius:calc(5px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color var(--pm-bm-fast) var(--pm-bm-ease)}
.pm-bm-menu button:hover,.pm-bm-menu button:focus-visible{background:var(--pm-bm-fill)}
.pm-bm-menu .pm-bm-label{flex:1;line-height:1.3}
.pm-bm-menu .pm-bm-host{flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--ui-text-tertiary,#7d7d7d)}
.pm-bm-menu .pm-bm-caret{transition:transform var(--pm-bm-fast) var(--pm-bm-ease)}
.pm-bm-menu button[aria-expanded="false"] .pm-bm-caret{transform:rotate(-90deg)}
.pm-bm-menu .pm-bm-sub{padding-inline-start:28px}
.pm-bm-bar .pm-bm-dragging{opacity:.4}
.pm-bm-bar [data-drop="before"]{box-shadow:inset 2px 0 0 var(--pm-bm-ink-strong)}
.pm-bm-bar [data-drop="after"]{box-shadow:inset -2px 0 0 var(--pm-bm-ink-strong)}
.pm-bm-bar [data-drop="into"]{background:var(--pm-bm-fill-strong);color:var(--pm-bm-ink-strong)}
.pm-bm-menu [data-drop="before"]{box-shadow:inset 0 2px 0 var(--pm-bm-ink-strong)}
.pm-bm-menu [data-drop="after"]{box-shadow:inset 0 -2px 0 var(--pm-bm-ink-strong)}
@media (prefers-reduced-motion:reduce){.pm-bm-bar button,.pm-bm-menu,.pm-bm-menu .pm-bm-caret{transition:none;animation:none}}
`
// The library page's folder headings.
const PAGE_CSS=`
.pm-bl-group{display:flex;align-items:baseline;gap:8px;margin:22px 0 6px;font:400 16px/1.3 var(--t3-label-font,Michelangelus,Georgia,serif);font-variant-caps:small-caps;letter-spacing:.045em;color:#b4b4b4}
.pm-bl-group>span{font-size:13px;font-variant-caps:normal;letter-spacing:0;color:#7d7d7d}
`
function pageStyles(){const style=document.createElement('style');style.textContent=PAGE_CSS;document.head.append(style);return()=>style.remove()}
// The bar's order IS the saved order: folders and loose bookmarks appear in the
// order they first occur in the library, and a drag rewrites that order.
const BAR_ROOT=/^bookmarks bar$/i
const barShown=r=>r.kind==='bookmark'&&!!safeURL(r.url)
function barLayout(rows){
  const entries=[],byName=new Map()
  for(const r of rows){
    if(!barShown(r))continue
    const folder=r.folder||[],path=folder.filter((name,i)=>!(i===0&&BAR_ROOT.test(String(name).trim()))).map(name=>String(name).trim()).filter(Boolean)
    if(!path.length){entries.push({type:'link',row:r});continue}
    const name=path.join(' / ');let group=byName.get(name)
    if(!group){group={type:'folder',name,folder,items:[]};byName.set(name,group);entries.push(group)}
    group.items.push(r)
  }
  return entries
}
function barFlatten(entries,others){const marks=[];for(const e of entries){if(e.type==='link')marks.push(e.row);else marks.push(...e.items)}return [...marks,...others]}
/** src: {entry} for something on the bar, {entry,item} for a bookmark inside a folder.
 *  dst: {entry,where:'before'|'after'|'into'} on the bar, {entry,item,where:'before'|'after'} inside a folder.
 *  Returns the same array when nothing would change. */
function barMove(entries,src,dst){
  const list=entries.map(e=>e.type==='folder'?{...e,items:[...e.items]}:{...e})
  const from=list[src.entry],to=list[dst.entry]
  if(!from||!to)return entries
  const rootOf=row=>row.folder&&row.folder.length&&BAR_ROOT.test(String(row.folder[0]).trim())?[row.folder[0]]:[]
  const into=(group,row,same)=>same?row:{...row,folder:[...group.folder]}
  if(src.item==null){
    if(dst.item!=null||from===to)return entries
    if(from.type==='link'&&to.type==='folder'&&dst.where==='into'){list.splice(list.indexOf(from),1);to.items.push(into(to,from.row,false));return list}
    list.splice(list.indexOf(from),1)
    list.splice(list.indexOf(to)+(dst.where==='before'?0:1),0,from)
    return list.every((e,i)=>(e.type==='link'?e.row:e.name)===(entries[i].type==='link'?entries[i].row:entries[i].name))?entries:list
  }
  if(from.type!=='folder')return entries
  const row=from.items[src.item];if(!row)return entries
  if(dst.item!=null){
    if(to.type!=='folder')return entries
    const anchor=to.items[dst.item];if(!anchor||anchor===row)return entries
    from.items.splice(src.item,1)
    to.items.splice(to.items.indexOf(anchor)+(dst.where==='before'?0:1),0,into(to,row,from===to))
    if(from===to&&to.items.every((r,i)=>r===entries[dst.entry].items[i]))return entries
  }else if(to.type==='folder'&&dst.where==='into'){
    if(from===to&&src.item===from.items.length-1)return entries
    from.items.splice(src.item,1);to.items.push(into(to,row,from===to))
  }else{
    from.items.splice(src.item,1)
    list.splice(list.indexOf(to)+(dst.where==='before'?0:1),0,{type:'link',row:{...row,folder:rootOf(row)}})
  }
  return list.filter(e=>e.type!=='folder'||e.items.length)
}
/** How many chips, in order, fit in `available` px: all of them when the whole
 *  line fits, else as many as fit beside the "more" button (`more` px, gap
 *  included). The same split the app's own row makes. */
function barFit(widths,available,gap=2,more=30){
  const total=widths.reduce((sum,w,i)=>sum+w+(i?gap:0),0)
  if(total<=available)return widths.length
  let used=0,count=0
  for(const w of widths){const next=used+(count?gap:0)+w;if(next>available-more)break;used=next;count++}
  return count
}
const SVG='http://www.w3.org/2000/svg'
function icon(kind,size=12){
  const svg=document.createElementNS(SVG,'svg')
  for(const [k,v] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':kind==='caret'?2:1.75,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v)
  const add=(tag,attrs)=>{const node=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);svg.append(node)}
  if(kind==='caret'){svg.setAttribute('class','pm-bm-caret');add('path',{d:'m6 9 6 6 6-6'})}
  else if(kind==='folder'){svg.setAttribute('class','pm-bm-mark');add('path',{d:'M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5Z'})}
  else{svg.setAttribute('class','pm-bm-mark');add('circle',{cx:12,cy:12,r:9});add('ellipse',{cx:12,cy:12,rx:4,ry:9});add('path',{d:'M3 12h18'})}
  return svg
}
function browserBookmarksBar(){
  const style=document.createElement('style');style.textContent=BAR_CSS;document.head.append(style)
  document.querySelectorAll('.pm-bm-bar').forEach(node=>node.remove())
  let rows=[],alive=true,queued=false,drag=null,ownWrite=false
  const el=(tag,props={},kids=[])=>{const node=Object.assign(document.createElement(tag),props);node.append(...kids);return node}
  const label=text=>el('span',{className:'pm-bm-label',textContent:text})
  const go=(input,url)=>{
    const safe=safeURL(url);if(!safe||!input.isConnected)return
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,safe)
    input.dispatchEvent(new Event('input',{bubbles:true}))
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}))
  }
  const unmark=()=>document.querySelectorAll('.pm-bm-bar [data-drop]').forEach(node=>node.removeAttribute('data-drop'))
  const commit=async next=>{
    drag=null;unmark()
    rows=barFlatten(next,rows.filter(r=>!barShown(r)));schedule()
    ownWrite=true
    try{await library('replace',rows)}catch{ownWrite=false;load()}
  }
  // One line: every chip at its natural width, the ones that do not fit hidden
  // and listed by "more". Measured synchronously, so a split is never painted half done.
  const layout=bar=>{
    const chips=bar._chips||[],more=bar._more
    if(!chips.length||!more||!bar.isConnected)return
    chips.forEach(chip=>{chip.hidden=false});more.hidden=true
    const style=getComputedStyle(bar),gap=parseFloat(style.columnGap)||0
    const available=bar.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)
    const fit=barFit(chips.map(chip=>chip.getBoundingClientRect().width),available,gap,28+gap)
    chips.forEach((chip,i)=>{chip.hidden=i>=fit})
    more.hidden=fit>=chips.length
    const rest=chips.length-fit
    more.setAttribute('aria-label',`${rest} more bookmark${rest===1?'':'s'}`);more.title=more.getAttribute('aria-label')
    if(bar._fit!==fit&&bar._open)bar._close?.()
    bar._fit=fit
  }
  const fill=(bar,input)=>{
    const entries=barLayout(rows)
    bar.replaceChildren();bar.hidden=!entries.length;bar._chips=[];bar._more=null;bar._fit=undefined
    if(!entries.length)return
    const close=()=>{bar._open=null;bar.querySelector('.pm-bm-menu')?.remove();bar.querySelectorAll('[aria-expanded="true"]').forEach(b=>{if(b.parentElement===bar)b.setAttribute('aria-expanded','false')})}
    // Dragging: `src` says what is being moved; drops are resolved against the layout this fill drew.
    const source=(node,src,text)=>{
      node.draggable=true
      node.addEventListener('dragstart',event=>{drag=src;node.classList.add('pm-bm-dragging');try{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',text)}catch{}})
      node.addEventListener('dragend',()=>{drag=null;node.classList.remove('pm-bm-dragging');unmark()})
    }
    const target=(node,resolve)=>{
      node.addEventListener('dragover',event=>{
        if(!drag)return
        const dst=resolve(event);if(!dst)return
        event.preventDefault();event.stopPropagation();try{event.dataTransfer.dropEffect='move'}catch{}
        if(node.getAttribute('data-drop')!==dst.where){unmark();node.setAttribute('data-drop',dst.where)}
      })
      node.addEventListener('dragleave',()=>node.removeAttribute('data-drop'))
      node.addEventListener('drop',event=>{
        if(!drag)return
        const dst=resolve(event);if(!dst)return
        event.preventDefault();event.stopPropagation()
        const moved=barMove(entries,drag,dst);if(moved===entries){drag=null;unmark();return}commit(moved)
      })
    }
    const across=(event,node)=>{const box=node.getBoundingClientRect();return box.width?(event.clientX-box.left)/box.width:0}
    const down=(event,node)=>{const box=node.getBoundingClientRect();return box.height?(event.clientY-box.top)/box.height:0}
    const movingBookmark=()=>drag&&(drag.item!=null||entries[drag.entry]?.type==='link')
    const linkItem=(r,sub)=>{
      const item=el('button',{type:'button',title:r.url,className:sub?'pm-bm-sub':''},[icon('link'),label(r.title||hostOf(r.url)),el('span',{className:'pm-bm-host',textContent:hostOf(r.url)})])
      item.setAttribute('role','menuitem');item.addEventListener('click',()=>{close();go(input,r.url)})
      return item
    }
    // Under its button, kept inside the bar; again whenever the menu changes width.
    const place=(menu,button,end)=>{
      if(!menu.isConnected){bar.append(menu);button.setAttribute('aria-expanded','true')}
      const left=end?button.offsetLeft+button.offsetWidth-menu.offsetWidth:button.offsetLeft
      menu.style.left=`${Math.max(8,Math.min(left,bar.clientWidth-menu.offsetWidth-8))}px`
      menu.style.top=`${button.offsetTop+button.offsetHeight+2}px`
      if(end)menu.dataset.align='end'
    }
    const openMenu=(button,entry,index)=>{
      const menu=el('div',{className:'pm-bm-menu'},entry.items.map((r,j)=>{
        const item=linkItem(r,false)
        source(item,{entry:index,item:j},r.url)
        target(item,event=>drag&&drag.item!=null&&!(drag.entry===index&&drag.item===j)?{entry:index,item:j,where:down(event,item)<.5?'before':'after'}:null)
        return item
      }))
      menu.setAttribute('role','menu');menu.setAttribute('aria-label',entry.name)
      place(menu,button,false);bar._open=entry.name
    }
    // "More": what did not fit, in order. A folder there opens in place.
    const openMore=()=>{
      const menu=el('div',{className:'pm-bm-menu'})
      for(const entry of entries.slice(bar._fit??entries.length)){
        if(entry.type==='link'){menu.append(linkItem(entry.row,false));continue}
        const head=el('button',{type:'button',title:`${entry.name}, ${entry.items.length} bookmarks`},[label(entry.name),icon('caret',10)])
        head.setAttribute('role','menuitem');head.setAttribute('aria-expanded','false')
        const items=entry.items.map(r=>{const item=linkItem(r,true);item.hidden=true;return item})
        head.addEventListener('click',()=>{const open=head.getAttribute('aria-expanded')!=='true';head.setAttribute('aria-expanded',String(open));items.forEach(item=>{item.hidden=!open});place(menu,bar._more,true)})
        menu.append(head,...items)
      }
      menu.setAttribute('role','menu');menu.setAttribute('aria-label','More bookmarks')
      place(menu,bar._more,true);bar._open='\u0000more'
    }
    entries.forEach((entry,index)=>{
      let button
      if(entry.type==='folder'){
        button=el('button',{type:'button',className:'pm-bm-folder',title:`${entry.name}, ${entry.items.length} bookmarks`},[label(entry.name),icon('caret',10)])
        button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false')
        button.addEventListener('click',()=>{const wasOpen=button.getAttribute('aria-expanded')==='true';close();if(!wasOpen)openMenu(button,entry,index)})
        source(button,{entry:index},entry.name)
        target(button,event=>{
          if(!drag||(drag.item==null&&drag.entry===index))return null
          const at=across(event,button)
          if(movingBookmark())return {entry:index,where:at<.25?'before':at>.75?'after':'into'}
          return {entry:index,where:at<.5?'before':'after'}
        })
      }else{
        button=el('button',{type:'button',className:'pm-bm-link',title:entry.row.url},[icon('link'),label(entry.row.title||hostOf(entry.row.url))])
        button.addEventListener('click',()=>{close();go(input,entry.row.url)})
        source(button,{entry:index},entry.row.url)
        target(button,event=>!drag||(drag.item==null&&drag.entry===index)?null:{entry:index,where:across(event,button)<.5?'before':'after'})
      }
      bar.append(button);bar._chips.push(button)
    })
    const more=el('button',{type:'button',className:'pm-bm-more',hidden:true},[icon('caret',12)])
    more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false')
    more.addEventListener('click',()=>{const wasOpen=more.getAttribute('aria-expanded')==='true';close();if(!wasOpen)openMore()})
    bar.append(more);bar._more=more
    // Empty space on the bar: drop at the end.
    if(!bar._wired){bar._wired=true
      bar.addEventListener('dragover',event=>{if(drag&&event.target===bar){event.preventDefault();try{event.dataTransfer.dropEffect='move'}catch{}}})
      bar.addEventListener('drop',event=>{if(!drag||event.target!==bar)return;event.preventDefault();const now=barLayout(rows),moved=barMove(now,drag,{entry:now.length-1,where:'after'});if(moved===now){drag=null;unmark();return}commit(moved)})
    }
    bar._close=close
    const reopen=bar._open;bar._open=null
    layout(bar)
    if(reopen==='\u0000more'){if(!more.hidden)openMore()}
    else if(reopen){const index=entries.findIndex(e=>e.type==='folder'&&e.name===reopen);const button=index<0?null:bar._chips[index];if(button&&!button.hidden)openMenu(button,entries[index],index)}
  }
  const watch=typeof ResizeObserver==='function'?new ResizeObserver(records=>{for(const record of records)if(record.target.classList?.contains('pm-bm-bar'))layout(record.target)}):null
  const mount=()=>{
    queued=false;if(!alive||drag)return
    for(const input of document.querySelectorAll('input[aria-label="Address"][inputmode="url"]')){
      let row=input.parentElement;while(row&&!(row.classList.contains('shrink-0')&&row.classList.contains('border-b')))row=row.parentElement
      if(!row||!row.parentElement)continue
      let bar=row.nextElementSibling
      if(!bar||!bar.classList.contains('pm-bm-bar')){bar=el('div',{className:'pm-bm-bar'});bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Bookmarks');row.after(bar);bar._input=null;watch?.observe(bar)}
      if(bar._input!==input||bar._rows!==rows){bar._input=input;bar._rows=rows;fill(bar,input)}
    }
  }
  const schedule=()=>{if(queued||!alive)return;queued=true;requestAnimationFrame(mount)}
  const load=async()=>{try{rows=await library('read')}catch{rows=[]}schedule()}
  const changed=()=>{if(ownWrite){ownWrite=false;return}load()}
  const outside=event=>{for(const bar of document.querySelectorAll('.pm-bm-bar'))if(!bar.contains(event.target))bar._close?.()}
  const escape=event=>{if(event.key==='Escape')document.querySelectorAll('.pm-bm-bar').forEach(bar=>bar._close?.())}
  // Web fonts change chip widths once they load.
  document.fonts?.ready?.then(()=>{if(alive)document.querySelectorAll('.pm-bm-bar').forEach(layout)},()=>{})
  const observer=new MutationObserver(records=>{if(records.some(r=>{if(!r.addedNodes.length)return false;const el=r.target?.nodeType===1?r.target:r.target?.parentElement;if(el?.closest?.('[data-slot="aui_thread-content"],.wb,.pm-bm-bar'))return false;return [...r.addedNodes].some(n=>n.nodeType===1)}))schedule()});observer.observe(document.body,{childList:true,subtree:true})
  window.addEventListener('pm-browser-library:changed',changed);document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true)
  load()
  return()=>{alive=false;observer.disconnect();watch?.disconnect();window.removeEventListener('pm-browser-library:changed',changed);document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);document.querySelectorAll('.pm-bm-bar').forEach(node=>node.remove());style.remove()}
}

// ── the app's bookmarks row ─────────────────────────────────────────────────
// Ids are the row's own identity (folder path, address, title), the same one
// the library page removes by; folders are keyed by their path.
const rowId=r=>JSON.stringify([r.folder||[],r.url,r.title||''])
const folderId=name=>'folder:'+name
const layoutId=entry=>entry.type==='folder'?folderId(entry.name):rowId(entry.row)
const barLink=r=>({id:rowId(r),title:r.title||hostOf(r.url),url:r.url})
/** The library's bar, in its own order, as `browser.bookmarks` entries. */
function barEntries(rows){
  return barLayout(rows).map(entry=>entry.type==='folder'
    ?{kind:'folder',id:folderId(entry.name),title:entry.name,items:entry.items.map(barLink)}
    :{kind:'link',...barLink(entry.row)})
}
/** `entries` (a bar layout) in the order of `ids`; entries `ids` does not name
 *  follow in their own order. The same array when nothing would change. */
function barReorder(entries,ids){
  const rank=new Map(ids.map((id,i)=>[String(id),i]))
  const named=entries.filter(e=>rank.has(layoutId(e))).sort((a,b)=>rank.get(layoutId(a))-rank.get(layoutId(b)))
  const next=[...named,...entries.filter(e=>!rank.has(layoutId(e)))]
  return next.every((e,i)=>e===entries[i])?entries:next
}
/** Hand the library's bookmarks to the app's row. Re-registered whenever the
 *  library changes (an import, a reorder, a removal, the library page);
 *  withdrawn on unload. Writes run one at a time, each on a fresh read, so two
 *  quick moves never undo each other. */
function bookmarksSource(ctx,area){
  document.querySelectorAll('.pm-bm-bar').forEach(node=>node.remove())
  let alive=true,seq=0,queue=Promise.resolve(),withdraw=null
  const publish=rows=>{
    if(!alive)return
    const dispose=ctx.register({id:'bookmarks',area,data:{entries:barEntries(rows),remove,reorder}})
    withdraw=typeof dispose==='function'?dispose:null
  }
  const load=()=>{const n=++seq;return library('read').then(rows=>rows,()=>[]).then(rows=>{if(n===seq)publish(rows)})}
  const write=change=>{queue=queue.then(async()=>{
    if(!alive)return
    const rows=await library('read'),next=change(rows)
    if(next&&next!==rows)await library('replace',next)
  }).catch(()=>{if(alive)load()});return queue}
  const remove=id=>{write(rows=>{const i=rows.findIndex(r=>barShown(r)&&rowId(r)===String(id));if(i<0)return null;const next=rows.slice();next.splice(i,1);return next})}
  const reorder=ids=>{if(!Array.isArray(ids))return;write(rows=>{const layout=barLayout(rows),next=barReorder(layout,ids);return next===layout?null:barFlatten(next,rows.filter(r=>!barShown(r)))})}
  const changed=()=>{load()}
  window.addEventListener('pm-browser-library:changed',changed)
  load()
  return()=>{alive=false;window.removeEventListener('pm-browser-library:changed',changed);withdraw?.();withdraw=null}
}

/** The app's bookmarks row is there when the SDK names its area. */
const bookmarksArea=()=>typeof sdk.BROWSER_BOOKMARKS_AREA==='string'?sdk.BROWSER_BOOKMARKS_AREA:null
export default {id:ID,name:'Work browser library',register(ctx){const area=bookmarksArea();ctx.onDispose?.(pageStyles());ctx.onDispose?.(area?bookmarksSource(ctx,area):browserBookmarksBar());ctx.register({id:'page',area:ROUTES_AREA,data:{path:route},render:()=>jsx(Page,{ctx})});ctx.register({id:'open',area:PALETTE_AREA,data:{id:ID+'.open',label:'Import from Chrome',keywords:['bookmarks','history','work','browser library'],run:()=>host.navigate(route)}});ctx.register({id:'research',area:PALETTE_AREA,data:{id:ID+'.research',label:'Browser research capture',keywords:['research','browser','selection','project','draft','bookmark'],run:()=>host.navigate(route)}})}}

export {
  safeURL, bookmarks, history, merge, barLayout, barFlatten, barMove, barFit, barEntries, barReorder, rowId,
  normalizeOwner, baseName, titleFromURL, hostOf, projectRef, scopeKey, projectFromResolved,
  projectOptions, selectedProjectRef, entryFor, researchEligible, entryInScope, entryInProject, sortResearch,
  citationText, addResearchToDraft, parseAnnotateDraft, previewExcerpt,
  memoryAdapter, createResearchStore, ownerRoute, projectRequest,
  MAX_TITLE, MAX_EXCERPT, MAX_NOTE
}
