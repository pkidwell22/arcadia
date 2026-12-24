// "Opened" is recorded once a file, a film or a site is on screen, never from a list, a card or a search: once for each
// time it is opened, whatever is saved to it meanwhile. A tab that is only brought to the front says so itself (index.mjs).
import { useEffect } from 'react';
import { CAP } from './caps.mjs';

export function useOpened(app, drive, file) {
  const id = file && !file.trashedAt && !app.readOnly && app.caps?.has(CAP.driveDates) ? file.id : null;
  useEffect(() => { if (id) void drive.opened({kind:'file', id}) },[id]);
}
