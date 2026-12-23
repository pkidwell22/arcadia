// A site that stays current: refresh.json beside its page says when its data was fetched (skills/meadows-sites writes it).
// {at, tried, next, error} in seconds: the data shown, the last try, when the job runs again, why the last try failed.
// No React here, so it is tested in Node; site-view.mjs shows the line and asks again when the next run is due.
export const REFRESH_FILE = 'refresh.json';
const LATE = 15 * 60, SOON = 40, AGAIN = 180, FAR = 24 * 3600;
const seconds = value => (Number.isSafeInteger(value) && value > 0 ? value : null);

export function parseRefresh(text) {
  try {
    const out = JSON.parse(text);
    return seconds(out?.at) ? {at:out.at, tried:seconds(out.tried) ?? out.at, next:seconds(out.next), error:typeof out.error === 'string' && out.error ? out.error : null} : null;
  } catch { return null }
}

export function timeText(at, now) {
  const day = value => new Date(value * 1000).toDateString(), date = new Date(at * 1000), time = date.toLocaleTimeString('en-US',{hour:'numeric', minute:'2-digit'});
  if (day(at) === day(now)) return time;
  if (day(at) === day(now - 86400)) return `yesterday ${time}`;
  return `${date.toLocaleDateString('en-US',{month:'short', day:'numeric'})}, ${time}`;
}

// What the bar says. at: the data the page is showing, which can be older than what has arrived since.
export function refreshLine(status, now, at = status.at) {
  const late = !status.error && status.next !== null && now > status.next + LATE;
  return {
    text:`Updated ${timeText(at,now)}${status.error ? ' · last try failed' : late ? ' · overdue' : ''}`,
    title:status.error ? `The try at ${timeText(status.tried,now)} failed, so the site shows the last good data. ${status.error}`
      : late ? 'The refresh due since then has not run. This Mac may have been asleep, or its job is paused.'
      : status.next ? `Refreshes again at ${timeText(status.next,now)}` : 'No refresh is scheduled',
    bad:Boolean(status.error || late)
  };
}

// Milliseconds until it is worth reading again, or null: once just after the next run is due, twice more if that is slow.
export function nextLook(status, now, tries) {
  if (status.next === null) return null;
  const wait = status.next - now + SOON;
  if (wait > 0) return wait < FAR ? wait * 1000 : null;
  return tries < 2 ? AGAIN * 1000 : null;
}
