// A site that asks to read accounts: the question, in the app's words and never the site's, and the answer.
// The backend (dashboard/sites_live.py) knows what may be asked, words it, and reads nothing until that list is allowed.
import { createElement as h } from 'react';

export const NOTHING = Object.freeze({asks:[], hash:null, allowed:false});
export function LivePanel({title, live, busy, onAllow, onStop, onLater, openLink}) {
  return h('section',{className:'wb-site__live', 'aria-label':'What this site can read', 'data-site-live':live.allowed ? 'on' : 'asks'},
    h('div',{className:'wb-site__live-text'},
      h('p',{className:'wb-site__live-head'},live.allowed ? `“${title}” can read` : `“${title}” asks to read`),
      h('ul',{className:'wb-site__live-list'},live.asks.map(ask => h('li',{key:ask.title + ask.says},h('b',null,ask.title),': ',ask.says,
        ask.link && [' ',h('button',{key:'l', type:'button', className:'wb-btn', onClick:() => openLink(ask.link)},'See it')]))),
      h('p',{className:'wb-site__live-note'},"It can look but not change anything, and it is kept from sending what it reads anywhere. If it ever asks for something else, you'll be asked again.")),
    h('div',{className:'wb-site__live-acts'},
      h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:onLater},live.allowed ? 'Close' : 'Not now'),
      live.allowed ? h('button',{type:'button', className:'wb-btn', disabled:busy, 'data-site-live-stop':'', onClick:onStop},'Stop access')
        : h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy, 'data-site-live-allow':'', onClick:onAllow},'Allow')));
}
