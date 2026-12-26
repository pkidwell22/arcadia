// What the backend on this connection offers, read from GET /capabilities. Pure, so every combination is
// tested without an app. A feature is shown only when its capability is offered now: no capability is
// inferred from a stamp, a registered menu or an earlier answer, and a missing one is never filled in from
// another owner's data or from a cache.
export const CAP = {
  pages:'pages.v1',               // folders and docs, read and write
  pagesRead:'pages.read.v1',      // folders and docs, read and export only
  exactRead:'canvas.exact-read.v1',
  savePreview:'canvas.save-preview.v1',
  canvasCommit:'canvas.commit.v1',
  ask:'context.ask.v1',
  workRef:'composer.work-ref.v1',
  docFiles:'docfiles.read.v1',     // the Documents data folder of this connection's host, read
  docFilesWrite:'docfiles.write.v1', // … and written (writeText, rename, trash), only together with docfiles.read.v1
  drive:'drive.v1',
  driveFiles:'drive.files.v1',
  driveSpaces:'drive.spaces.v1',
  driveSitesLive:'drive.sites.live.v1',   // a site can ask to read accounts (site-live.mjs)
  driveSitesDraft:'drive.sites.draft.v1', // what Hermes is changing in a site can be shown before it is published (site-draft.mjs)
  driveDates:'drive.dates.v1',     // Artifacts knows when a thing was made, changed and last opened, and lists by each
  driveVideos:'drive.videos.v1',   // films: streamed, versioned, and watched while they render (video-view.mjs)
  driveSites:'drive.sites.v1'      // a page in Artifacts can have a folder of its own (site-broker.mjs)
};
const NAME = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.v\d+$/;

// {capabilities:[…], readOnly, readOnlyReason, unavailable:{cap:reason}} → {mode, caps, reason, unavailable}
//   mode 'write': Pages can be changed. 'read': only read and exported. 'none': Spaces are not available.
export function negotiate(out) {
  const top = Array.isArray(out?.capabilities) ? out.capabilities : [];
  const nested = Array.isArray(out?.drive?.capabilities) ? out.drive.capabilities : [];
  const list = [...top,...nested].filter(name => typeof name === 'string' && NAME.test(name));
  const caps = new Set(list);
  // A backend from before pages.read.v1 existed reads whatever it can write.
  if (caps.has(CAP.pages)) caps.add(CAP.pagesRead);
  const mode = caps.has(CAP.pages) ? 'write' : caps.has(CAP.pagesRead) ? 'read' : 'none';
  const code = value => (typeof value === 'string' && /^[a-z_]{1,40}$/.test(value) ? value : null);
  const unavailable = {};
  if (out?.unavailable && typeof out.unavailable === 'object') for (const [name,why] of Object.entries(out.unavailable)) if (NAME.test(name) && code(why)) unavailable[name] = why;
  return {mode, caps, reason:mode === 'write' ? null : code(out?.readOnlyReason) ?? unavailable[CAP.pages] ?? null, unavailable};
}

export async function readCapabilities(api) { return negotiate(await api.get('/capabilities',{include:'drive'})) }

// The book store's import limit as this backend states it (`books.limits.fileBytes`), or null.
export function bookLimits(out) {
  const bytes = out?.books?.limits?.fileBytes;
  return {fileBytes:Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null};
}
export function driveLimits(out) {
  const limits = out?.drive?.limits;
  if (!limits || typeof limits !== 'object') return null;
  return limits;
}

// The banner over a read-only store. Plain words; the reason codes come from the backend.
export function readOnlyText(reason) {
  if (reason === 'schema_newer') return 'These docs were saved by a newer version of Hermes. You can read and export them here. Changes are off until that version is back.';
  if (reason === 'integrity') return "The docs store didn't pass its integrity check. You can read and export what is there. Changes are off.";
  if (reason === 'migration_failed') return "The docs store couldn't be upgraded, so it was left as it was. You can read and export it. Changes are off.";
  return 'Changes are off on this connection. You can read and export your docs.';
}

// What the Ask rail may do for one subject, given the capabilities offered now.
//   ask: send a question. chat: hand the subject to a native chat (a Page reference needs the backend to
//   resolve it when the message is sent; a Canvas reference is resolved by the Canvas plugin, not here).
export function askGate(caps, subject) {
  const has = name => caps instanceof Set && caps.has(name);
  const needsRef = subject?.kind === 'page' || subject?.kind === 'file' || subject?.kind === 'space' || subject?.kind === 'book';
  return {ask:has(CAP.ask), chat:subject?.kind === 'page' ? has(CAP.workRef) : needsRef ? (has(CAP.workRef) || has(CAP.drive)) : Boolean(subject)};
}

// A JSON download of the store, started by a click. Nothing is written anywhere but the user's chosen file.
export function exportFileName(now = new Date()) {
  const pad = n => String(n).padStart(2,'0');
  return `spaces-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
export async function downloadExport(api, doc = globalThis.document) {
  const out = await api.get('/export');
  if (out?.format !== 'hermes-workbench-pages-export') throw new Error('not an export');
  const url = URL.createObjectURL(new Blob([JSON.stringify(out,null,1)],{type:'application/json'}));
  try {
    const link = doc.createElement('a');
    link.href = url; link.download = exportFileName(); link.rel = 'noopener'; link.style.display = 'none';
    doc.body.append(link); link.click(); link.remove();
  } finally { setTimeout(() => URL.revokeObjectURL(url),30_000) }
  return true;
}
