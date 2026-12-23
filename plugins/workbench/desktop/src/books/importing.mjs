// Importing one EPUB: the bytes go to POST /books/import as a single-file upload (ctx.rest `upload`, as the
// kanban attachments do); every refusal is a code with a plain message (CONTRACT.md 7.4), shown in place. Where the
// app refuses to send a file (a remote reached through a password or cookie sign-in), the same file goes as JSON
// parts through /books/import/begin, /chunk and /finish, which answers exactly what the upload would.
import { createSha256 } from '../sha256.mjs';

export const FILE_LIMIT = 50 * 1024 * 1024;
export const REFUSALS = {
  file_too_large:"This file is larger than 50 MiB, so it wasn't imported.",
  pdf_file:'This is a PDF, not an EPUB book. Only EPUB files can be imported.',
  kindle_format:'This looks like a Kindle book (MOBI, AZW or KFX). Only DRM-free EPUB files can be imported.',
  not_epub:"This file isn't an EPUB book.",
  unsafe_path:"This EPUB contains a file name that points outside the book, so it wasn't imported.",
  too_many_entries:"This EPUB contains more than 5,000 files, so it wasn't imported.",
  unpacked_too_large:"This EPUB would unpack to more than 200 MiB, so it wasn't imported.",
  compression_ratio:"This EPUB is compressed in a way that looks like a zip bomb, so it wasn't imported.",
  encrypted_entry:'Part of this EPUB is encrypted, which means it is protected by DRM. Only DRM-free books can be imported.',
  drm_encryption:'This EPUB lists encrypted content, which means it is protected by DRM. Only DRM-free books can be imported.',
  drm_adobe:'This EPUB carries an Adobe DRM rights file. Only DRM-free books can be imported.',
  drm_lcp:'This EPUB carries a Readium LCP licence, which means it is protected by DRM. Only DRM-free books can be imported.',
  drm_apple:'This EPUB carries Apple FairPlay DRM. Only DRM-free books can be imported.',
  bad_package:"This EPUB's package file (the OPF) is missing or can't be read, so it wasn't imported.",
  fixed_layout:'This is a fixed-layout EPUB (pages laid out like a picture book or a comic). Only reflowable books can be imported.',
  no_content:"None of this EPUB's chapters could be read, so it wasn't imported."
};
// The app sends no file to a remote reached through a password or cookie sign-in (readError: upload_unsupported).
export const IMPORT_REMOTE = "Importing a book isn't available on this connection yet. Import it on the home computer.";
export const DRM_CODES = new Set(['encrypted_entry','drm_encryption','drm_adobe','drm_lcp','drm_apple']);
export const DRM_NOTE = "A book locked with DRM can't be opened here, and Hermes doesn't remove DRM.";

// The sentence shown for a failed import. The backend's own message is used for a refusal it names (it is plain
// and has no paths or exception text); a DRM refusal also says that nothing here removes DRM.
export function importProblemText(problem) {
  const code = typeof problem?.code === 'string' ? problem.code : '';
  if (code === 'upload_unsupported') return IMPORT_REMOTE;
  if (problem?.unreachable) return "Hermes couldn't be reached, so the book wasn't imported. Try again.";
  if (code === 'read_only') return "Books can't be changed on this connection, so the book wasn't imported.";
  if (code === 'busy') return "The book store is busy. The book wasn't imported. Try again.";
  if (problem?.status === 413 && !REFUSALS[code]) return REFUSALS.file_too_large;
  let text = REFUSALS[code] ? (problem?.detail?.refused === true && typeof problem.message === 'string' && problem.message.trim() ? problem.message.trim() : REFUSALS[code]) : null;
  if (!text) text = code === 'invalid_input' ? "That file couldn't be sent. Choose one EPUB file." : "The book couldn't be imported.";
  return DRM_CODES.has(code) ? `${text} ${DRM_NOTE}` : text;
}

export const fileSizeText = bytes => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1,Math.round(bytes / 1024))} KB`);

const UNREADABLE = {ok:false, code:'unreadable', text:"That file couldn't be read."};
export const CANCELLED = {ok:false, code:'cancelled', text:'The import was cancelled.'};
const answered = out => (!out?.book || typeof out.book.id !== 'string' ? {ok:false, code:'unavailable', text:importProblemText({})}
  : {ok:true, book:out.book, duplicate:out.duplicate === true, sameIdentifierAs:typeof out.sameIdentifierAs === 'string' ? out.sameIdentifierAs : null});
const refused = problem => ({ok:false, code:problem?.code ?? 'unavailable', text:importProblemText(problem), unreachable:Boolean(problem?.unreachable)});

// The busy line while parts are being sent: "Sending 12 of 48 MB".
export function sendingText(sent, total) {
  const mb = bytes => bytes / (1024 * 1024);
  const whole = mb(total) >= 10, show = bytes => (whole ? String(Math.round(mb(bytes))) : mb(bytes).toFixed(1));
  return `Sending ${show(Math.min(sent,total))} of ${show(total)} MB`;
}

function base64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode.apply(null,bytes.subarray(at,at + 0x8000));
  return btoa(text);
}
const readPart = async (file, start, end) => new Uint8Array(await file.slice(start,end).arrayBuffer());

// The JSON import: the file is read in parts (once to hash it, then part by part as it is sent). `signal` is an
// AbortSignal; a cancel stops at the next part and tells the backend to drop what it has.
export async function importInParts(api, file, name, {signal, onProgress} = {}) {
  const size = file.size, step = 1024 * 1024, hash = createSha256();
  try { for (let at = 0; at < size; at += step) { if (signal?.aborted) return CANCELLED; hash.update(await readPart(file,at,at + step)) } }
  catch { return UNREADABLE }
  if (signal?.aborted) return CANCELLED;
  let uploadId = null;
  const cancel = async () => { if (uploadId) try { await api.post('/books/import/cancel',{uploadId}) } catch { /* it expires on the next begin */ } return CANCELLED };
  try {
    let begun;
    try { begun = await api.post('/books/import/begin',{filename:name, size, sha256:hash.hex()}) }
    catch (problem) {
      // A backend from before the chunked import: as before, this connection cannot take a book.
      if (problem?.code === 'missing_backend') return {ok:false, code:'upload_unsupported', text:IMPORT_REMOTE};
      throw problem;
    }
    uploadId = typeof begun?.uploadId === 'string' ? begun.uploadId : null;
    const chunk = Number.isSafeInteger(begun?.chunkBytes) && begun.chunkBytes > 0 ? begun.chunkBytes : 0;
    if (!uploadId || !chunk) return {ok:false, code:'unavailable', text:importProblemText({})};
    onProgress?.(0,size);
    for (let index = 0, at = 0; at < size; index += 1, at += chunk) {
      if (signal?.aborted) return cancel();
      let bytes;
      try { bytes = await readPart(file,at,Math.min(size,at + chunk)) } catch { await cancel(); return UNREADABLE }
      await api.post('/books/import/chunk',{uploadId, index, data:base64(bytes)});
      onProgress?.(Math.min(size,at + chunk),size);
    }
    if (signal?.aborted) return cancel();
    return answered(await api.post('/books/import/finish',{uploadId}));
  } catch (problem) {
    if (signal?.aborted) return cancel();
    if (problem?.unreachable || problem?.code === 'upload_order' || problem?.code === 'upload_mismatch') await cancel();
    return refused(problem);
  }
}

// file: a File (picker or drop). Answers {ok:true, book, duplicate, sameIdentifierAs} or {ok:false, code, text}.
// onProgress(sent, total) is called only when the file goes in parts; `signal` can cancel that.
export async function importBook(api, file, {limit = FILE_LIMIT, signal, onProgress} = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') return {ok:false, code:'invalid_input', text:importProblemText({code:'invalid_input'})};
  if (file.size > limit) return {ok:false, code:'file_too_large', text:REFUSALS.file_too_large};
  let bytes;
  try { bytes = await file.arrayBuffer() } catch { return UNREADABLE }
  const name = String(file.name || 'book.epub').replace(/[\u0000-\u001f"\\/]/g,'_').slice(0,200) || 'book.epub';
  try {
    return answered(await api.upload('/books/import',{filename:name, contentType:'application/epub+zip', bytes},{timeoutMs:180_000}));
  } catch (problem) {
    // The app sent nothing (no multipart on this connection): send the same file as JSON parts instead.
    if (problem?.code === 'upload_unsupported' && typeof file.slice === 'function' && typeof api.post === 'function') return importInParts(api,file,name,{signal, onProgress});
    return refused(problem);
  }
}
