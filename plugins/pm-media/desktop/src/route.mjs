// The tabs, under the radio plugin's own names, and the addresses older links use: ?tab=podcasts&view=news, ?tab=articles.
export const TABS = [['stations','Radio'],['episodes','Podcasts'],['news','News'],['music','Music']];
const VIEWS = {__proto__:null, radio:'stations', stations:'stations', episodes:'episodes', podcasts:'episodes', news:'news', music:'music', articles:'articles'};
export const routeOf = tab => '/media?tab=' + ({stations:'radio', episodes:'podcasts'}[tab] ?? tab);
export function tabOf(hash) {
  const [path,query = ''] = String(hash).replace(/^#/,'').split('?'), q = new URLSearchParams(query);
  if (path !== '/media') return null;
  return VIEWS[q.get('view')] || VIEWS[q.get('tab')] || 'stations';
}
