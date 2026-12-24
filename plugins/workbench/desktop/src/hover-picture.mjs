// The picture of a site or a book for the sidebar's hover preview (the documents plugin draws the card around it):
// a site as on the Sites tab, its real page with its own files, and a book as the painting it wears on the bookcase with
// its title set into it. The same helpers as card-thumb.mjs, without React: the sidebar's list is not a React tree.
import { SITE_HOME, pageColor, serveSite } from './site-broker.mjs';
import { THUMB_WIDTH, isSite, siteFrameProps } from './sites.mjs';
import { readBlob } from './books/blobs.mjs';
import { coverFor, focalPosition, loadIndex, paintingStore, readChosen, suggestCovers } from './books/covers.mjs';
import { authorsText } from './books/helpers.mjs';
import { spineTitle } from './books/shelves.mjs';
import { isVideo } from './video-state.mjs';

const make = (doc, tag, style, props = {}) => { const el = Object.assign(doc.createElement(tag),props); el.style.cssText = style; return el };

function sitePicture(file, folder, drive) {
  return {at:file.updatedAt ?? null, mount(holder, box, done) {
    const props = siteFrameProps(file.text,'',folder ? {path:SITE_HOME, search:'', hash:'', readOnly:true} : null);
    const frame = make(holder.ownerDocument,'iframe',`position:absolute;left:0;top:0;border:0;width:${THUMB_WIDTH}px;color-scheme:light;transform-origin:0 0;pointer-events:none;background:${pageColor(file.text) ?? '#fff'}`,{tabIndex:-1, referrerPolicy:props.referrerPolicy, title:''});
    frame.setAttribute('sandbox',props.sandbox);
    // The whole width of the page, and as much of its height as the holder has room for.
    const fit = next => { const scale = next.width / THUMB_WIDTH; frame.style.transform = `scale(${scale})`; frame.style.height = `${Math.ceil(next.stage / scale)}px` };
    fit(box);
    const unserve = folder ? serveSite(() => frame,{drive, fileId:file.id}) : null;
    frame.addEventListener('load',() => done(true),{once:true});
    frame.srcdoc = props.srcDoc;
    holder.append(frame);
    return {fit, stop() { unserve?.(); frame.remove() }};
  }};
}

// A film: the same still as its card.
function filmPicture(file, poster) {
  return {at:file.updatedAt ?? null, mount(holder, box, done) {
    const img = make(holder.ownerDocument,'img','position:absolute;inset:0;width:100%;height:100%;object-fit:cover',{alt:'', draggable:false, src:`data:image/jpeg;base64,${poster}`});
    holder.append(img);
    img.decode().then(() => done(true),() => done(false));
    return {stop() { img.remove() }};
  }};
}

function bookPicture(book, url, painting) {
  // Its title is in the picture, so the line under it names the author.
  return {at:null, note:painting || !url ? authorsText(book.authors) : '', mount(holder, box, done) {
    const doc = holder.ownerDocument, wrap = make(doc,'div','position:absolute;inset:0;container-type:inline-size;background:#000');
    let img = null;
    if (url) {
      img = make(doc,'img',painting ? 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover' : 'position:absolute;inset:14px;width:calc(100% - 28px);height:calc(100% - 28px);object-fit:contain',{alt:'', draggable:false, src:url});
      if (painting) img.style.objectPosition = focalPosition(painting);
      wrap.append(img);
    }
    // As in the grid (.wb-book-title). A cover of its own usually says its title already.
    if (painting || !url) {
      const title = make(doc,'strong','position:absolute;inset:0;display:flex;align-items:flex-end;padding:0 5cqw 4cqw;font:400 8.75cqw/1.1 Michelangelus,"Iowan Old Style",Georgia,serif;letter-spacing:-.018em;color:#f5f5f5;text-align:left',{dir:'auto'});
      if (painting) title.style.background = 'linear-gradient(transparent 38%,rgb(0 0 0 / 72%) 76%,rgb(0 0 0 / 88%))';
      title.dataset.bookTitle = '';
      title.append(make(doc,'span','display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;text-wrap:balance;overflow-wrap:anywhere',{textContent:spineTitle(book.title)}));
      wrap.append(title);
    }
    holder.append(wrap);
    if (img) img.decode().then(() => done(true),() => done(false)); else done(true);
    return {stop() { wrap.remove() }};
  }};
}

// picture({kind, id}) → {at, note?, mount(holder, {width, stage}, done) → {stop, fit?}}, or null for what Artifacts has no picture of
// its own for. Reading is done before it answers; done(true) once the picture can be shown.
export function createHoverPictures({api, drive, files, storage}) {
  return async ({kind, id} = {}) => {
    if (kind === 'file') {
      const file = await drive.getFile(id);
      if (isVideo({...file, ...file?.file, kind:'file'})) {
        const about = await drive.video(id).catch(() => null);
        return about?.poster && !about.empty ? filmPicture(file.file ?? file,about.poster) : null;
      }
      if (!isSite({...file, kind:'file'}) || typeof file.text !== 'string' || !file.text.trim()) return null;
      return sitePicture({...file, id},await drive.site(id).catch(() => null),drive);
    }
    if (kind !== 'book') return null;
    const [book,works] = await Promise.all([api.get(`/books/${encodeURIComponent(id)}`),loadIndex(files)]);
    if (!book?.title) return null;
    const cover = coverFor(book,new Map(works.map(work => [work.id,work])),readChosen(storage),suggestCovers(book,works));
    const painted = cover.kind === 'painting' ? await paintingStore(files)(cover.work.id) : null;
    if (painted) return bookPicture(book,painted,cover.work);
    return bookPicture(book,book.coverBlob ? await readBlob(api,book.id ?? id,book.coverBlob).catch(() => null) : null,null);
  };
}
