// Book images and covers. Only this book's blob route is ever asked (`?as=json`, since the plugin's REST door
// parses answers as JSON), only an image media type is accepted, and the picture is shown from a data: URL the
// plugin builds itself. A book's own URLs are never fetched or followed.
import { createElement as h, useEffect, useRef, useState } from 'react';

const SHA = /^[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
export const IMAGE_TYPES = new Set(['image/png','image/jpeg','image/gif','image/webp','image/svg+xml','image/avif','image/bmp']);
// Keyed by the owner (connection, profile, epoch) and emptied at an owner change.
const cache = new Map(), LIMIT = 150, watched = new WeakSet();

export function dataUrlFrom(answer, sha) {
  if (!answer || answer.sha !== sha || !IMAGE_TYPES.has(answer.mediaType) || typeof answer.data !== 'string' || !BASE64.test(answer.data)) return null;
  return `data:${answer.mediaType};base64,${answer.data}`;
}
export function readBlob(api, bookId, sha) {
  if (!SHA.test(String(sha)) || !/^bk_[0-9a-f]{32}$/.test(String(bookId))) return Promise.reject(new Error('not a blob'));
  if (!watched.has(api) && api.onOwnerChange) { watched.add(api); api.onOwnerChange(() => cache.clear()) }
  const key = `${api.cacheKey?.() ?? api.epoch()}/${bookId}/${sha}`;
  if (cache.has(key)) { const hit = cache.get(key); cache.delete(key); cache.set(key,hit); return hit }
  const job = api.get(`/books/${bookId}/blobs/${sha}`,{as:'json'}).then(answer => { const url = dataUrlFrom(answer,sha); if (!url) throw new Error('not an image'); return url });
  job.catch(() => cache.delete(key));
  cache.set(key,job);
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value);
  return job;
}

// {url, failed} for one blob, asked for once the element is near the screen (or at once with eager).
export function useBlob(api, bookId, sha, {eager = false} = {}) {
  const ref = useRef(null), [state,setState] = useState({url:null, failed:false}), [near,setNear] = useState(eager);
  useEffect(() => {
    if (near || !ref.current || typeof IntersectionObserver !== 'function') { setNear(true); return }
    const watch = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setNear(true); watch.disconnect() } },{rootMargin:'1200px 0px'});
    watch.observe(ref.current);
    return () => watch.disconnect();
  },[near]);
  useEffect(() => {
    if (!near || !sha) return;
    let live = true;
    readBlob(api,bookId,sha).then(url => { if (live) setState({url, failed:false}) },() => { if (live) setState({url:null, failed:true}) });
    return () => { live = false };
  },[near,bookId,sha]);
  return {ref, ...state};
}

// An image in the running text: its box keeps the stored proportions before the picture arrives, so nothing
// moves when it does. The element is skipped by the offset walker (data-skip): alt text is not book text.
export function makeBookImage(api, bookId) {
  return function BookImage({sha, alt, width, height}) {
    const {ref, url, failed} = useBlob(api,bookId,sha);
    const box = width && height ? {aspectRatio:`${width} / ${height}`, width:`min(100%, ${width}px)`} : undefined;
    return h('span',{ref, className:'bk-img', 'data-skip':'', 'data-sha':sha, 'data-state':url ? 'ready' : failed ? 'failed' : 'loading', style:box},
      url ? h('img',{src:url, alt, width:width ?? undefined, height:height ?? undefined, decoding:'async', draggable:false})
        : h('span',{className:'bk-img__wait', role:alt ? 'img' : undefined, 'aria-label':alt || undefined},failed && alt ? alt : null));
  };
}
