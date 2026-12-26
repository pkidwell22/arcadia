// Unified File Viewer & Co-Edit Studio (/drive?file=<fl_>&rev=<n>).
// Renders markdown, csv tables, images, pdfs (preview + extracted text toggle) and code/text with inline editing.
// An HTML file is a site: it opens in the site view instead (site-view.mjs),
// and a single right rail switching between Ask, Propose change (UniversalProposeRail), and History (diff + restore).
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AskRail } from './ask-rail.mjs';
import { canContinueInChat, continueInChat } from './chat.mjs';
import { diffLines, diffSummary } from './diff.mjs';
import { arrayBufferToBase64, bytesLabel, createDriveApi, driveContentUrl, parseCsv } from './drive-api.mjs';
import { itemKindLabel } from './drive-kinds.mjs';
import { isHtmlFile } from './html-page.mjs';
import { ICONS, IconButton } from './icons.mjs';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';
import { UniversalProposeRail } from './propose-rail.mjs';
import { onNews } from './drive-news.mjs';
import { useOpened } from './use-opened.mjs';
import { buildDriveRoute } from './route.mjs';
import { SiteView } from './site-view.mjs';
import { isVideo } from './video-state.mjs';
import { VideoView } from './video-view.mjs';
import { fmtDate, plural, useApp } from './ui.mjs';

function fileSubtype(file) {
  const sub = String(file?.subtype ?? '').toLowerCase();
  if (sub) return sub;
  const mime = String(file?.mime ?? '').toLowerCase();
  const name = String(file?.filename ?? file?.title ?? '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/.test(name)) return 'image';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime === 'text/csv' || name.endsWith('.csv')) return 'csv';
  if (mime === 'text/markdown' || /\.(md|markdown)$/.test(name)) return 'markdown';
  if (/\.(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|c|cpp|h|css|html|json|yaml|yml|toml|sh|sql|xml)$/.test(name)) return 'code';
  return 'text';
}

function buildFolderCrumbs(folders, folderId) {
  if (!folderId) return [];
  const map = new Map((folders ?? []).map(f => [f.id,f]));
  const chain = [];
  let cur = map.get(folderId) ?? null;
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? map.get(cur.parentId) ?? null : null;
  }
  return chain;
}

function FileHistoryRail({fileId, revisions, headVersion, viewingVersion, onSelect, onClose, lead}) {
  const sorted = [...(revisions ?? [])].sort((a,b) => (b.version ?? 0) - (a.version ?? 0));
  const reasonLabel = row => {
    const r = String(row.reason ?? '').toLowerCase();
    if (r === 'upload' || r === 'create') return 'Uploaded';
    if (r === 'restore') return 'Restored';
    if (r === 'proposal') return 'Applied a proposed change';
    return 'Edited';
  };
  return h('aside',{className:'wb-side', 'aria-label':'History', 'data-side':'history'},
    h('div',{className:'wb-side__head'},
      h('h2',{className:'wb-side__title', tabIndex:-1, ref:lead},'History'),
      h(IconButton,{icon:'close', label:'Close', title:'Close History', onClick:onClose})),
    sorted.length > 0
      ? h('ol',{className:'wb-hist', reversed:true},sorted.map(row => {
          const ver = row.version ?? 1;
          const isHead = ver === headVersion;
          const isShown = viewingVersion ? ver === viewingVersion : isHead;
          return h('li',{key:ver},
            h('button',{type:'button', className:'wb-hist__row', 'aria-current':isShown ? 'true' : undefined, 'data-file-ver':ver,
              onClick:() => onSelect(isHead ? null : ver)},
              h('span',null,`Version ${ver}`),
              isHead && h('span',{className:'wb-tag'},'Current'),
              isShown && !isHead && h('span',{className:'wb-tag'},`Viewing v${ver}`),
              h('span',{className:'wb-hist__meta'},`${fmtDate(row.createdAt,true)} · ${reasonLabel(row)}`),
              row.provenance?.instruction && h('span',{className:'wb-hist__meta wb-hist__asked'},`“${String(row.provenance.instruction).slice(0,140)}”`)));
        }))
      : h('p',{className:'wb-state'},'No revisions yet.'));
}

export function DriveFileView({fileId, rev = null}) {
  const app = useApp(), {api} = app, drive = useMemo(() => createDriveApi(api),[api]);
  const [load,setLoad] = useState(() => {
    const cached = drive.peekFile?.(fileId);
    if (cached?.file) {
      return {
        phase:'ready',
        file:cached.file,
        text:typeof cached.text === 'string' ? cached.text : '',
        revisions:Array.isArray(cached.revisions) ? cached.revisions : []
      };
    }
    return {phase:'loading'};
  });
  const [past,setPast] = useState(null);
  const [folders,setFolders] = useState(() => {
    const cached = drive.peekTree?.();
    return Array.isArray(cached?.folders) ? cached.folders : [];
  });
  const [turn,setTurn] = useState(0), [plain,setPlain] = useState(false);
  const [side,setSide] = useState(null); // 'ask' | 'propose' | 'history' | null
  const [editing,setEditing] = useState(false);
  const [draftTitle,setDraftTitle] = useState('');
  const [draftText,setDraftText] = useState('');
  const [saving,setSaving] = useState(false);
  const [showDiff,setShowDiff] = useState(false);
  const [showPdfText,setShowPdfText] = useState(false);
  const [binaryUrl,setBinaryUrl] = useState(null);
  const [notice,setNotice] = useState(null);
  const askButton = useRef(null), proposeButton = useRef(null), historyButton = useRef(null), sideLead = useRef(null);

  const reload = useCallback(() => setTurn(n => n + 1),[]);

  useEffect(() => {
    let live = true;
    drive.tree().then(out => { if (live && Array.isArray(out?.folders)) setFolders(out.folders) },() => {});
    return () => { live = false };
  },[drive,turn]);

  useEffect(() => {
    let live = true;
    const cached = drive.peekFile?.(fileId);
    if (cached?.file) {
      setLoad({
        phase:'ready',
        file:cached.file,
        text:typeof cached.text === 'string' ? cached.text : '',
        revisions:Array.isArray(cached.revisions) ? cached.revisions : []
      });
    } else {
      setLoad(prev => (prev.phase === 'ready' && prev.file?.id === fileId ? prev : {phase:'loading'}));
    }
    drive.getFile(fileId).then(out => {
      if (!live) return;
      if (!out?.file) { setLoad({phase:'missing'}); return }
      setLoad({phase:'ready', file:out.file, text:typeof out.text === 'string' ? out.text : '', revisions:Array.isArray(out.revisions) ? out.revisions : []});
    },problem => {
      if (!live) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      setLoad(problem?.status === 404 || problem?.code === 'unavailable' ? {phase:'missing'} : {phase:'error', problem});
    });
    return () => { live = false };
  },[drive,fileId,turn]);

  useEffect(() => {
    setShowDiff(false);
    if (rev === null) { setPast(null); return }
    if (rev === 'invalid') { setPast({phase:'missing'}); return }
    let live = true;
    setPast({phase:'loading'});
    drive.getFileRevision(fileId,rev).then(out => {
      if (!live) return;
      setPast({phase:'ready', revision:out?.revision ?? out, text:typeof out?.text === 'string' ? out.text : (typeof out?.revision?.text === 'string' ? out.revision.text : '')});
    },problem => {
      if (!live) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      setPast({phase:'missing'});
    });
    return () => { live = false };
  },[drive,fileId,rev,turn]);

  const file = load.phase === 'ready' ? load.file : null;
  const subtype = file ? fileSubtype(file) : 'text';
  const html = Boolean(file && isHtmlFile(file));   // a site, whatever subtype the store filed it under
  const film = Boolean(file && !plain && isVideo({...file, kind:'file'}));
  const editable = Boolean(file && (file.editable ?? (subtype === 'markdown' || subtype === 'csv' || subtype === 'code' || subtype === 'text')));
  const headVersion = file?.headVersion ?? 1;
  const headText = load.phase === 'ready' ? load.text : '';

  useOpened(app,drive,html ? null : file);   // a site says so itself (site-view.mjs)

  // Hermes may have saved a new version. A site looks for itself (site-view.mjs), and nothing changes under unsaved typing.
  const calm = useRef(false);
  calm.current = Boolean(file) && !html && !film && !editing;
  useEffect(() => onNews(() => { if (calm.current && !document.hidden) reload() }),[reload]);

  // Load binary data URL for image / pdf preview.
  useEffect(() => {
    if (!file || (subtype !== 'image' && subtype !== 'pdf')) { setBinaryUrl(null); return }
    if (typeof file.dataUrl === 'string' && file.dataUrl.startsWith('data:')) { setBinaryUrl(file.dataUrl); return }
    if (typeof file.contentBase64 === 'string' && file.contentBase64) {
      setBinaryUrl(`data:${file.mime || (subtype === 'pdf' ? 'application/pdf' : 'image/png')};base64,${file.contentBase64}`);
      return;
    }
    let live = true;
    drive.getFileContentJson(fileId).then(out => {
      if (!live) return;
      const b64 = out?.data ?? out?.contentBase64;
      const mime = out?.mediaType ?? out?.mime ?? file.mime ?? (subtype === 'pdf' ? 'application/pdf' : 'image/png');
      if (typeof b64 === 'string' && b64) setBinaryUrl(`data:${mime};base64,${b64}`);
      else setBinaryUrl(driveContentUrl(fileId));
    },() => {
      if (live) setBinaryUrl(driveContentUrl(fileId));
    });
    return () => { live = false };
  },[drive,fileId,file?.headVersion,subtype]);

  const crumbs = useMemo(() => buildFolderCrumbs(folders,file?.folderId),[folders,file?.folderId]);

  const closeSide = () => {
    const opener = side === 'ask' ? askButton : side === 'propose' ? proposeButton : historyButton;
    setSide(null);
    queueMicrotask(() => opener.current?.focus());
  };
  const openSide = which => {
    setSide(current => (current === which ? null : which));
    if (which === 'history') queueMicrotask(() => sideLead.current?.focus());
  };

  if (load.phase === 'loading') return h('div',{className:'wb__inner'},h('p',{className:'wb-state wb-state--big', role:'status'},'Opening file…'));
  if (!file) return h('div',{className:'wb__inner'},
    h('nav',{'aria-label':'Breadcrumb'},h('ol',{className:'wb-crumbs'},h('li',null,h('button',{type:'button', onClick:() => app.go(buildDriveRoute())},'Artifacts')))),
    h('p',{className:'wb-state wb-state--big', role:'alert'},
      h('span',null,load.phase === 'missing' ? 'This file is unavailable.' : "Couldn't open this file."),
      load.phase === 'error' && h('button',{type:'button', className:'wb-btn', onClick:reload},'Retry')));
  // A site has its own view; it takes the file as loaded here, so it is not read twice.
  if (film && app.caps.has('drive.videos.v1')) return h(VideoView,{fileId, rev:typeof rev === 'number' ? rev : null, file, revisions:load.revisions, reload, onUnplayable:() => setPlain(true)});
  if (html) return h(SiteView,{fileId, rev:typeof rev === 'number' ? rev : null, seed:load});

  const viewingPast = rev !== null && rev !== headVersion;
  const shownVersion = viewingPast && past?.phase === 'ready' ? Number(rev) : headVersion;
  const shownText = viewingPast && past?.phase === 'ready' ? past.text : headText;
  const shownTitle = file.title || file.filename || 'Untitled file';

  const subject = {kind:'file', id:fileId, revision:`v${shownVersion}`, title:shownTitle, label:`v${shownVersion}`};
  const getText = async () => {
    try {
      const row = await drive.fileContext(fileId,shownVersion);
      if (typeof row?.text === 'string') return {text:row.text};
    } catch { /* fall back to loaded text */ }
    return {text:shownText};
  };

  function startEdit() {
    setDraftTitle(shownTitle);
    setDraftText(headText);
    setEditing(true);
    setNotice(null);
  }

  async function saveEdit() {
    if (saving || app.readOnly) return;
    setSaving(true); setNotice(null);
    try {
      const out = await drive.updateFile(fileId,{expectedVersion:headVersion, title:draftTitle.trim() || shownTitle, text:draftText, reason:'edit'});
      const nextVer = out?.file?.headVersion ?? out?.revision?.version ?? (headVersion + 1);
      setEditing(false);
      setNotice({tone:'status', text:`Saved as version ${nextVer}.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      if (problem?.code === 'stale_base') setNotice({tone:'alert', text:'A newer version was saved while you were editing. Reload before saving again.'});
      else setNotice({tone:'alert', text:problem?.message || "Couldn't save changes."});
    } finally { setSaving(false) }
  }

  async function restoreVersion() {
    if (saving || app.readOnly || past?.phase !== 'ready') return;
    setSaving(true); setNotice(null);
    try {
      const out = await drive.updateFile(fileId,{expectedVersion:headVersion, title:shownTitle, text:past.text, reason:'restore'});
      const nextVer = out?.file?.headVersion ?? out?.revision?.version ?? (headVersion + 1);
      setNotice({tone:'status', text:`Restored version ${shownVersion} as version ${nextVer}.`});
      reload();
      app.go(buildDriveRoute({file:fileId}),{force:true});
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.message || "Couldn't restore that version."});
    } finally { setSaving(false) }
  }

  async function toggleStar() {
    if (app.readOnly) return;
    setNotice(null);
    try { await drive.star({kind:'file', id:fileId, starred:!file.starred}); reload() }
    catch (problem) { if (problem?.unreachable) app.setDown(problem); else setNotice({tone:'alert', text:"Couldn't update star."}) }
  }

  async function togglePinContext() {
    if (app.readOnly) return;
    setNotice(null);
    try {
      await drive.contextPin({kind:'file', id:fileId, pinned:!file.pinnedContext});
      setNotice({tone:'status', text:file.pinnedContext ? 'Unpinned from Space context.' : 'Pinned to Space context.'});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:"Couldn't update Space context pin."});
    }
  }

  async function openInChat() {
    setNotice(null);
    if (!canContinueInChat(app.host)) { setNotice({tone:'alert', text:'Opening in chat is not available in this window.'}); return }
    const out = await continueInChat(app.host,{subject});
    if (!out.ok) setNotice({tone:'alert', text:"Couldn't attach this file to a new chat."});
  }

  function downloadFile() {
    const name = file.filename || `${shownTitle.replace(/[^a-zA-Z0-9._-]+/g,'-')}`;
    const link = document.createElement('a');
    let revoke = null;
    if (editable) {
      const blob = new Blob([shownText],{type:file.mime || 'text/plain;charset=utf-8'});
      revoke = URL.createObjectURL(blob);
      link.href = revoke;
    } else {
      link.href = binaryUrl || driveContentUrl(fileId);
    }
    link.download = name;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(revoke),15_000);
  }

  async function forkFile() {
    if (app.readOnly || !editable) return;
    setNotice(null);
    try {
      const origName = file.filename || `${shownTitle}.txt`;
      const dot = origName.lastIndexOf('.');
      const copyName = dot > 0 ? `${origName.slice(0,dot)}-copy${origName.slice(dot)}` : `${origName}-copy`;
      const out = await drive.uploadFile({
        filename:copyName,
        title:`${shownTitle} (copy)`.slice(0,100),
        mime:file.mime || 'text/plain',
        contentBase64:arrayBufferToBase64(new TextEncoder().encode(shownText)),
        folderId:file.folderId ?? null
      });
      if (out?.file?.id) app.go(buildDriveRoute({file:out.file.id}));
      else setNotice({tone:'status', text:'Created a copy in Artifacts.'});
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't create a copy."});
    }
  }

  const key = event => {
    if (event.key === 'Escape' && side && !event.defaultPrevented) { event.preventDefault(); closeSide() }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && editing) { event.preventDefault(); void saveEdit() }
  };

  let body;
  if (editing && editable) {
    body = h('div',{className:'wb-edit wb-file-edit', 'data-file-editor':''},
      h('label',{className:'wb-field'},
        h('span',{className:'wb-field__label'},'Title'),
        h('input',{className:'wb-field__input', value:draftTitle, maxLength:100, onChange:event => setDraftTitle(event.target.value)})),
      h('label',{className:'wb-field'},
        h('span',{className:'wb-field__label'},`Content (${subtype})`),
        h('textarea',{className:'wb-file-edit__area', value:draftText, spellCheck:subtype === 'markdown' || subtype === 'text',
          onChange:event => setDraftText(event.target.value)})),
      h('div',{className:'wb-ask__row'},
        h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:saving, onClick:() => void saveEdit()},saving ? 'Saving…' : `Save as v${headVersion + 1}`),
        h('button',{type:'button', className:'wb-btn', disabled:saving, onClick:() => setEditing(false)},'Cancel')));
  } else if (viewingPast && past?.phase !== 'ready') {
    body = h('p',{className:'wb-state wb-state--big', role:past?.phase === 'missing' ? 'alert' : 'status'},
      h('span',null,past?.phase === 'missing' ? 'This version is unavailable.' : 'Opening this version…'),
      past?.phase === 'missing' && h('button',{type:'button', className:'wb-btn', onClick:() => app.go(buildDriveRoute({file:fileId}))},'Open latest'));
  } else if (viewingPast && showDiff) {
    const rows = diffLines(shownText,headText), sum = diffSummary(rows);
    body = h('div',null,
      h('p',{className:'wb-state', style:{margin:'0 0 10px'}},`From version ${shownVersion} to version ${headVersion}: ${plural(sum.added,'line')} added, ${plural(sum.removed,'line')} removed.`),
      h('div',{className:'wb-diff', role:'group', 'aria-label':'Changes', tabIndex:0},rows.map((row,i) => h('div',{key:i, className:'wb-diff__line', 'data-op':row.op},
        h('span',{className:'wb-diff__mark', 'aria-hidden':'true'},row.op === 'added' ? '+' : row.op === 'removed' ? '−' : ''),
        h('span',null,row.op === 'same' ? null : h('span',{className:'wb-sr'},row.op === 'added' ? 'Added: ' : 'Removed: '),row.text)))));
  } else if (subtype === 'markdown') {
    const nodes = renderMarkdown(parseMarkdown(shownText),h,{onExternal:href => { void app.ctx.os?.openExternal?.(href) }});
    body = shownText.trim() ? h('div',{className:'wb-md', 'data-file-body':'markdown'},nodes) : h('p',{className:'wb-state'},'This file is empty.');
  } else if (subtype === 'csv') {
    const rows = parseCsv(shownText);
    const header = rows[0] ?? [], rest = rows.slice(1);
    body = rows.length
      ? h('div',{className:'wb-csv-wrap', 'data-file-body':'csv'},
          h('table',{className:'wb-csv'},
            h('thead',null,h('tr',null,header.map((cell,i) => h('th',{key:i, scope:'col'},cell)))),
            h('tbody',null,rest.map((r,ri) => h('tr',{key:ri},header.map((_,ci) => h('td',{key:ci},r[ci] ?? '')))))))
      : h('p',{className:'wb-state'},'This CSV file is empty.');
  } else if (subtype === 'image') {
    body = h('figure',{className:'wb-file-image', 'data-file-body':'image'},
      binaryUrl
        ? h('img',{src:binaryUrl, alt:shownTitle, className:'wb-file-image__img'})
        : h('p',{className:'wb-state'},'Loading image…'));
  } else if (subtype === 'pdf') {
    body = h('div',{className:'wb-file-pdf', 'data-file-body':'pdf'},
      h('div',{className:'wb-ask__row', style:{marginBottom:'12px'}},
        h('button',{type:'button', className:'wb-btn', onClick:downloadFile},'Download PDF'),
        shownText.trim() && h('button',{type:'button', className:'wb-btn', 'aria-pressed':showPdfText, onClick:() => setShowPdfText(v => !v)},showPdfText ? 'Show PDF preview' : 'Show extracted text')),
      showPdfText && shownText.trim()
        ? h('pre',{className:'wb-file-code', tabIndex:0},shownText)
        : binaryUrl
          ? h('iframe',{src:binaryUrl, title:shownTitle, className:'wb-file-pdf__frame'})
          : h('p',{className:'wb-state'},'Loading PDF preview…'));
  } else {
    body = shownText
      ? h('pre',{className:'wb-file-code', tabIndex:0, 'data-file-body':subtype},shownText)
      : h('p',{className:'wb-state'},'This file is empty.');
  }

  return h('div',{className:'wb__inner wb__inner--page', onKeyDown:key, 'data-drive-file':fileId},
    h('nav',{'aria-label':'Breadcrumb'},
      h('ol',{className:'wb-crumbs'},
        h('li',{key:'root'},h('button',{type:'button', onClick:() => app.go(buildDriveRoute())},'Artifacts')),
        crumbs.map(c => h('li',{key:c.id},h('button',{type:'button', onClick:() => app.go(buildDriveRoute({folder:c.id}))},c.title))),
        h('li',{key:'here', 'aria-current':'page'},h('span',null,shownTitle)))),

    h('div',{className:'wb-page', 'data-side':side ?? undefined},
      h('div',{className:'wb-page__main'},
        h('div',{className:'wb-head'},
          h('div',{className:'wb-head__text'},
            h('h1',{className:'wb-head__title', tabIndex:-1, 'data-focus-home':''},shownTitle),
            h('div',{className:'wb-status', 'data-file-version':shownVersion},
              [itemKindLabel({...file, kind:'file'}),bytesLabel(file.sizeBytes),`v${shownVersion}`,file.updatedAt ? `Updated ${fmtDate(file.updatedAt,true)}` : null].filter(Boolean).join(' · '))),
          h('div',{className:'wb-head__acts'},
            !app.readOnly && h(IconButton,{icon:file.starred ? 'starred' : 'star', label:file.starred ? 'Unstar' : 'Star', 'aria-pressed':Boolean(file.starred), onClick:() => void toggleStar()}),
            !app.readOnly && h(IconButton,{icon:file.pinnedContext ? 'pinned' : 'pin', label:file.pinnedContext ? 'Unpin from Space context' : 'Pin to Space context', 'aria-pressed':Boolean(file.pinnedContext), onClick:() => void togglePinContext()}),
            editable && !viewingPast && !app.readOnly && h(IconButton,{icon:editing ? 'done' : 'edit', label:editing ? 'Save edits' : 'Edit', onClick:() => (editing ? void saveEdit() : startEdit())}),
            editable && !viewingPast && !app.readOnly && app.caps.has('context.ask.v1') && h(IconButton,{icon:'propose', label:'Propose change', ref:proposeButton, 'aria-pressed':side === 'propose', onClick:() => openSide('propose')}),
            app.caps.has('context.ask.v1') && h(IconButton,{icon:'ask', label:'Ask', title:'Ask about this file', ref:askButton, 'aria-pressed':side === 'ask', onClick:() => openSide('ask')}),
            h(IconButton,{icon:'history', label:'History', ref:historyButton, 'aria-pressed':side === 'history', onClick:() => openSide('history')}),
            canContinueInChat(app.host) && h(IconButton,{icon:'toChat', label:'Open in chat', title:'Attach this file to a new chat', onClick:() => void openInChat()}),
            h(IconButton,{icon:'download', label:'Download', onClick:downloadFile}),
            editable && !app.readOnly && h(IconButton,{icon:'fork', label:'Make a copy', onClick:() => void forkFile()}))),

        notice && h('p',{className:'wb-state', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-file-notice':''},notice.text),

        viewingPast && past?.phase === 'ready' && h('div',{className:'wb-banner', role:'group', 'aria-label':'Older version'},
          h('p',{className:'wb-banner__text'},`Viewing version ${shownVersion}. The current version is ${headVersion}.`),
          editable && h('button',{type:'button', className:'wb-btn', 'aria-pressed':showDiff, onClick:() => setShowDiff(v => !v)},'Show changes'),
          h('button',{type:'button', className:'wb-btn', onClick:() => app.go(buildDriveRoute({file:fileId}))},'Back to latest'),
          editable && !app.readOnly && h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:saving, onClick:() => void restoreVersion()},saving ? 'Restoring…' : 'Restore this version')),

        h('div',{className:'wb-page__body'},body)),

      side === 'history' && h(FileHistoryRail,{fileId, revisions:load.revisions, headVersion, viewingVersion:viewingPast ? shownVersion : null,
        onSelect:ver => app.go(buildDriveRoute({file:fileId, rev:ver})), onClose:closeSide, lead:sideLead}),
      side === 'ask' && h('aside',{className:'wb-side', 'data-side':'ask'},
        h(AskRail,{subject, getText, caps:app.caps, api, onClose:closeSide, openExternal:href => { void app.ctx.os?.openExternal?.(href) }})),
      side === 'propose' && editable && h('aside',{className:'wb-side', 'data-side':'propose'},
        h(UniversalProposeRail,{itemId:fileId, title:shownTitle, revisionLabel:`v${headVersion}`, sourceText:headText, languageHint:subtype, api, caps:app.caps, onClose:closeSide,
          onCommit:async ({nextText, provenance}) => {
            const out = await drive.updateFile(fileId,{expectedVersion:headVersion, title:shownTitle, text:nextText, reason:'proposal', provenance});
            const nextVer = out?.file?.headVersion ?? out?.revision?.version ?? (headVersion + 1);
            reload();
            return {revisionLabel:`v${nextVer}`, sourceText:nextText};
          }}))));
}
