// The picture the app keeps of a thing in Artifacts (_shared/kept-pictures.mjs), for a card, a row or a folder's frame.
// useKept(item, box, painted) → {picture, draw}. picture: the kept one as an element, or null. draw: whether the thing
// itself has to be drawn, because none is kept that will do. Once `painted` says that it is on the screen it is pictured,
// and then draw is false: the picture stands where the thing was.
import { createElement as h, useEffect, useLayoutEffect, useState } from 'react';
import { keptPictures } from '../../../_shared/kept-pictures.mjs';
import { ownerKey } from './api.mjs';
import { useApp } from './ui.mjs';

const NONE = {url:null, draw:true}, ASKING = {url:null, draw:false};
export function useKept(item, box, painted, quick = false) {
  const app = useApp(), key = keptPictures.keyOf(item,ownerKey(app?.api?.owner?.()));
  const [state,setState] = useState(key ? ASKING : NONE);
  useLayoutEffect(() => {
    if (!key || !box.current) { setState(NONE); return undefined }
    let here = true;
    const size = {width:box.current.clientWidth, height:box.current.clientHeight}, now = keptPictures.peek(key), url = keptPictures.fits(now,size) ? now.url : null;
    setState(url ? {url, draw:false} : ASKING);
    keptPictures.ready(item,key,size).then(picture => { if (here) setState(picture ? {url:picture.url, draw:false} : {url, draw:true}) });
    return () => { here = false };
  },[key]);
  useEffect(() => (key && painted && state.draw ? keptPictures.keep(key,box.current,picture => setState({url:picture.url, draw:false}),quick) : undefined),[key,painted,state.draw]);
  return {draw:state.draw, picture:state.url ? h('img',{className:'wb-kept', src:state.url, alt:'', draggable:false, 'data-kept':item.id}) : null};
}
