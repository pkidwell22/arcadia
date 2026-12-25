// Arcadia extras: a page for scheduled jobs, a look at a chat by resting on it, and quoting a line into the message box.
import { createElement as h } from 'react';
import * as sdk from '@hermes/plugin-sdk';
import { Page } from './jobs.mjs';
import { installPreviews } from './preview.mjs';
import { installQuotes } from './quote.mjs';
import { looseCss } from './style.mjs';
import { ROUTE, jobRoute } from './words.mjs';
const {PALETTE_AREA, SESSION_ROW_AREAS, host} = sdk, NAV = 'sidebar.nav', PREFS = 'sidebarNav.prefs';

export default {
  id:'pm-extras',
  name:'Arcadia extras',
  register(ctx) {
    // A customized build that has these three already keeps its own.
    if (typeof sdk.BROWSER_LIBRARY_AREA === 'string') return;
    ctx.register({id:'jobs', area:'routes', title:'Scheduled jobs', data:{path:ROUTE}, render:() => h(Page,{ctx})});
    const command = (id, label, path, keywords) => ctx.register({id, area:PALETTE_AREA, data:{id, label, keywords, run:() => host.navigate(path)}});
    command('open-jobs','Open scheduled jobs',ROUTE,['jobs','cron','routines','schedule']); command('new-job','New scheduled job',`${ROUTE}?new=1`,['job','cron','routine','create']);
    // Two rows of one thing would stand in the sidebar, so Hermes's own is put away while this one is there. Its page stays
    // in the command menu, and this page leads to it for what it has more of.
    ctx.register({id:'nav', area:NAV, data:{codicon:'calendar', label:'Scheduled jobs', path:ROUTE}}); ctx.register({id:'nav-one', area:PREFS, data:{hide:['cron']}});
    // The left sidebar's own list of jobs (Sessions navigation) opens them here.
    globalThis.arcadiaJobs = {route:ROUTE, jobRoute}; dispatchEvent(new CustomEvent('arcadia:jobs'));
    const style = document.createElement('style'); style.textContent = looseCss; document.head.append(style);
    const stops = [installQuotes(host.composer,host.notify)];
    if (SESSION_ROW_AREAS) {
      ctx.register({id:'mark', area:SESSION_ROW_AREAS.trailing, data:{render:({sessionId}) => h('i',{hidden:true, 'data-ax-chat':sessionId})}});
      stops.push(installPreviews(id => ctx.rest(`/chats/${encodeURIComponent(id)}`)));
    }
    ctx.onDispose(() => { stops.forEach(stop => stop()); style.remove(); delete globalThis.arcadiaJobs; dispatchEvent(new CustomEvent('arcadia:jobs')) });
  }
};
