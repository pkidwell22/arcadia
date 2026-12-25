// A folder site's sound, played by Hermes's one player (pm-radio-podcasts) instead of inside the page: it goes on when
// the page is left, stops the radio, and shows under Audio in the sidebar. The page names a sound file of its own
// folder and hears only of that site's sounds. Without the player every call is refused as `no_player`.
const PLAYER = 'hermes:rss-radio:v1', REPORT = 'hermes:site-sound:v1';
const refuse = (code, message) => Object.assign(Error(message),{code});
const PICTURE = /^[^:?#]+\.(?:png|jpe?g|webp)$/i;
const blobOf = out => new Blob([Uint8Array.from(atob(out.data),letter => letter.charCodeAt(0))],{type:out.mime});
const seconds = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

// owner(): the player's word for the connection and profile a sound belongs to. target: the window, except in tests.
export function createSiteAudio({drive, fileId, owner, target = globalThis.window}) {
  const prefix = `site:${fileId}:`;
  let wanted = 0, closed = false;
  // The player answers while the event is being sent. No answer: there is none, or one from before it knew sites.
  const tell = detail => {
    let answer = null;
    target.dispatchEvent(new CustomEvent(PLAYER,{detail:{version:1, ...detail, respond:value => { answer = value }}}));
    return answer;
  };
  const sound = (path, what, at) => {
    const answer = tell({kind:'sound', id:prefix + path, do:what, at});
    if (!answer?.ok) throw refuse('no_player','There is no player for this here.');
    return {path, state:answer.state, time:answer.time, duration:answer.duration};
  };
  // The picture shown beside the sound. It is only that: one that cannot be read never stops the sound.
  const pictureOf = async path => {
    if (typeof path !== 'string' || path.length > 1024 || !PICTURE.test(path)) return null;
    try { const out = await drive.siteRead(fileId,path); return typeof out?.data === 'string' && /^image\//.test(out.mime) ? blobOf(out) : null } catch { return null }
  };
  return {
    async do(value) {
      const path = String(value?.path ?? ''), at = seconds(value?.at);
      if (path.length > 1024 || !/^[^:?#]+\.(?:mp3|m4a)$/i.test(path)) throw refuse('invalid_input','Not a sound file of this site.');
      if (value.do !== 'play') {
        if (!['state','pause','seek'].includes(value.do)) throw refuse('invalid_input','Unknown request.');
        if (value.do === 'pause') wanted += 1;
        return sound(path,value.do,at);
      }
      const mine = wanted += 1, now = sound(path,'state');
      if (now.state !== 'idle') return sound(path,'play',at);
      const [out,picture] = await Promise.all([drive.siteRead(fileId,path),pictureOf(value.image)]);
      // Another sound was asked for meanwhile, or the page has gone: this one no longer starts.
      if (mine !== wanted || closed) return sound(path,'state');
      if (typeof out?.data !== 'string' || !/^audio\//.test(out.mime)) throw refuse('unavailable','That file is not available.');
      const title = String(value.title ?? '').replace(/\s+/g,' ').trim().slice(0,200) || path.split('/').at(-1);
      const taken = tell({kind:'episode', owner:owner(), id:prefix + path, title, mediaType:out.mime, blob:blobOf(out), picture, resumeAt:at ?? now.time});
      if (!taken?.ok) throw refuse('unavailable','It could not be played.');
      return sound(path,'state');
    },
    // hear({path, state, time, duration}) for this site's sounds, until the returned function is called.
    listen(hear) {
      const on = ({detail}) => {
        if (typeof detail?.id === 'string' && detail.id.startsWith(prefix)) hear({path:detail.id.slice(prefix.length), state:detail.state, time:detail.time, duration:detail.duration});
      };
      target.addEventListener(REPORT,on);
      return () => target.removeEventListener(REPORT,on);
    },
    close() { closed = true }
  };
}
