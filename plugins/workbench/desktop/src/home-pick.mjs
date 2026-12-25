// Which computer Artifacts comes from, chosen on this device (_shared/home-link.mjs): the line over the name on the
// Artifacts page, and the state of a page whose home does not answer. With no other computer saved in the app and none
// chosen there is nothing to choose, and the page is as it was.
import { createElement as h, useEffect, useState } from 'react';
import { homeChoices } from '../../../_shared/home-link.mjs';
import { ICONS } from './icons.mjs';
import { Menu } from './ui.mjs';

// `appHost` is the app's own host: `connections()` lists what is saved in the app, with no secrets in it.
export function useHomeChoices(link, appHost) {
  const [saved,setSaved] = useState([]), [chosen,setChosen] = useState(() => link.get()), [here,setHere] = useState(() => appHost.state?.connectionId?.get?.() ?? 'local');
  useEffect(() => {
    let live = true;
    const read = () => { Promise.resolve().then(() => appHost.connections?.()).then(rows => { if (live) setSaved(Array.isArray(rows) ? rows : []) },() => {}) };
    read();
    const stops = [link.listen(setChosen),appHost.state?.connectionId?.listen?.(next => { setHere(next ?? 'local'); read() })];
    // A computer may be added in Settings while this page waits behind it.
    window.addEventListener('focus',read);
    return () => { live = false; stops.forEach(stop => stop?.()); window.removeEventListener('focus',read) };
  },[link,appHost]);
  return homeChoices(saved,here,chosen);
}

export function HomePick({home, fallback}) {
  const rows = useHomeChoices(home.link,home.appHost), on = rows.find(row => row.on);
  if (rows.length < 2 || !on) return fallback;
  return h(Menu,{className:'wb-home', ariaLabel:`Artifacts on ${on.label}. Choose another computer`, title:'Choose the computer Artifacts comes from',
    items:rows.map(row => ({label:row.label, on:row.on, onSelect:() => { if (!row.on) home.link.set(row.id ? {id:row.id, label:row.label} : null) }}))},
    h('span',null,`On ${on.id ? on.label : on.label.replace(/^This Mac$/,'this Mac')}`),ICONS.chevronDown());
}

// Why the home shows nothing, in the reader's words.
export function awayText(home, problem) {
  if (problem?.status === 401 || problem?.status === 403) return `${home.label} asks you to sign in again. Do that in Settings, under Gateways.`;
  return `${home.label} doesn’t answer. It may be asleep, or off your network.`;
}
