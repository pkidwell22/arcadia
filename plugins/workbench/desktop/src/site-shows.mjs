// A folder site whose sounds are a show: Radio + Podcasts lists it among the podcasts, under the site's own name.
// The site says so with `show.json` beside its page: {version:1, episodes:[…]}, or the path of another file of the site
// that holds that list (so that it can grow without the site being published again). An episode is {sound, title,
// published, duration, image}; `sound` and `image` are files of the site. CONTRACT.md section 10.
import { isSite } from './sites.mjs';

export const SHOW_FILE = 'show.json';
const SOUND = /^[^:?#]+\.(?:mp3|m4a)$/i, IMAGE = /^[^:?#]+\.(?:png|jpe?g|webp)$/i, LIST = /^[^:?#]+\.json$/i;
const words = value => typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,300) : '';

export function readEpisodes(list) {
  const seen = new Set(), out = [];
  for (const one of Array.isArray(list) ? list.slice(0,1000) : []) {
    const sound = one?.sound, title = words(one?.title);
    if (typeof sound !== 'string' || sound.length > 1024 || !SOUND.test(sound) || !title || seen.has(sound)) continue;
    seen.add(sound);
    out.push({sound, title, published:Number.isFinite(Date.parse(one.published)) ? new Date(one.published).toISOString() : null,
      duration:Number.isFinite(one.duration) && one.duration > 0 ? Math.min(604800,one.duration) : 0,
      image:typeof one.image === 'string' && one.image.length <= 1024 && IMAGE.test(one.image) ? one.image : ''});
  }
  return out;
}

// audio(fileId): that site's sounds in the app's one player (site-audio.mjs).
export function createSiteShows({drive, audio}) {
  const sites = new Map();
  const read = async (file, path) => { try { const out = await drive.siteRead(file,path); return typeof out?.text === 'string' ? JSON.parse(out.text) : null } catch { return null } };
  const showOf = async item => {
    let list = await read(item.id,SHOW_FILE);
    if (list?.version === 1 && typeof list.episodes === 'string' && LIST.test(list.episodes)) list = await read(item.id,list.episodes);
    const episodes = list?.version === 1 ? readEpisodes(list.episodes) : [];
    return episodes.length ? {file:item.id, title:words(item.title) || 'Untitled', episodes} : null;
  };
  return {
    async list() {
      const out = await drive.items({view:'all', kind:'all'}), items = Array.isArray(out) ? out : out?.items ?? [];
      return (await Promise.all(items.filter(isSite).map(showOf))).filter(Boolean);
    },
    // A picture of a site, or null.
    async picture(file, path) {
      if (typeof path !== 'string' || !IMAGE.test(path)) return null;
      try { const out = await drive.siteRead(file,path); return typeof out?.data === 'string' && /^image\//.test(out.mime) ? new Blob([Uint8Array.from(atob(out.data),letter => letter.charCodeAt(0))],{type:out.mime}) : null } catch { return null }
    },
    play(file, {sound, title, image, at}) {
      if (!sites.has(file)) sites.set(file,audio(file));
      return sites.get(file).do({do:'play', path:sound, title, image, at});
    },
    dispose() { for (const site of sites.values()) site.close(); sites.clear() }
  };
}
