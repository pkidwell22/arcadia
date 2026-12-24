"""Live data for sites, with the owner's approval (CONTRACT.md section 10).

A site's `site.json` may ask for data of the owner's accounts: "live": {"<key>": {"source": "calendar", "days": 7}, ...}. The
sources are the ones below and nothing else; each only reads (every request is a GET to one fixed address), and each
says in the app's own words what it would read. Nothing is read until the owner allows exactly that list in Artifacts. The approval
is kept outside the site's folder and names the list by its hash, so a site that later asks for anything else has to ask
again. What is read goes to the page and is kept for a minute in memory; it is never written to disk or to a log.

The sign-in is the one Hermes already has (<home>/google_token.json). It is read, never written: a renewed access token
stays in memory. Importing this module needs nothing but the standard library, so skills/meadows-sites checks a site's
list with the same rules.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

KEY = re.compile(r'[a-z][a-z0-9_]{0,31}', re.ASCII)
SHEET_ID = re.compile(r'[A-Za-z0-9_-]{20,100}', re.ASCII)
ASKS_MAX, KEEP_SECONDS = 8, 60


class Refused(Exception):
    """`code` for the page and the API, the message in words for a person."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def _whole(ask: dict, name: str, default: int, most: int) -> int:
    value = ask.get(name, default)
    if type(value) is not int or not 1 <= value <= most:
        raise ValueError('"%s" is a whole number from 1 to %d' % (name, most))
    return value


def _words(ask: dict, name: str, most: int, default: Optional[str] = None) -> str:
    value = ask.get(name, default)
    if not isinstance(value, str) or not value.strip() or len(value) > most or any(ord(c) < 32 for c in value):
        raise ValueError('"%s" is one line of at most %d characters' % (name, most))
    return value.strip()


# --- what a site can ask for: the settings it may give, what the owner is told, and the reading -------------------------------
def _calendar(ask):
    return {'days': _whole(ask, 'days', 7, 31)}


def _calendar_says(ask):
    return 'Google Calendar', 'your main calendar, today and the next %s: titles, times, places' % ('day' if ask['days'] == 1 else '%d days' % ask['days'])


def _calendar_read(ask, get):
    now = datetime.now().astimezone()
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    out = get('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        'timeMin': start.isoformat(), 'timeMax': (start + timedelta(days=ask['days'] + 1)).isoformat(), 'singleEvents': 'true', 'orderBy': 'startTime', 'maxResults': 250,
        'fields': 'items(id,summary,start,end,location,status,htmlLink)'})
    at = lambda when: (when or {}).get('dateTime') or (when or {}).get('date')
    return [{'id': e.get('id'), 'title': e.get('summary') or '(no title)', 'start': at(e.get('start')), 'end': at(e.get('end')), 'allDay': 'date' in (e.get('start') or {}),
             'location': e.get('location') or '', 'link': e.get('htmlLink') or ''} for e in out.get('items', []) if e.get('status') != 'cancelled']


def _mail(ask):
    return {'query': _words(ask, 'query', 200, 'in:inbox is:unread'), 'max': _whole(ask, 'max', 10, 25)}


def _mail_says(ask):
    return 'Gmail', 'up to %d messages found by the search “%s”: sender, subject, date and first line, never the whole message' % (ask['max'], ask['query'])


def _mail_read(ask, get):
    base = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
    found = get(base, {'q': ask['query'], 'maxResults': ask['max'], 'includeSpamTrash': 'false', 'fields': 'messages(id)'}).get('messages', [])

    def one(message):
        full = get('%s/%s' % (base, quote(str(message['id']), safe='')), {'format': 'metadata', 'metadataHeaders': ['From', 'Subject'], 'fields': 'id,threadId,snippet,internalDate,labelIds,payload/headers'})
        heads = {str(h.get('name')).lower(): h.get('value') or '' for h in (full.get('payload') or {}).get('headers', [])}
        when = datetime.fromtimestamp(int(full.get('internalDate') or 0) / 1000, timezone.utc).isoformat()
        return {'id': full.get('id'), 'from': heads.get('from', ''), 'subject': heads.get('subject') or '(no subject)', 'date': when, 'firstLine': full.get('snippet') or '',
                'unread': 'UNREAD' in (full.get('labelIds') or []), 'link': 'https://mail.google.com/mail/u/0/#all/%s' % quote(str(full.get('threadId') or ''), safe='')}
    with ThreadPoolExecutor(max_workers=5) as pool:
        return list(pool.map(one, found))


def _tasks(ask):
    return {'max': _whole(ask, 'max', 50, 100)}


def _tasks_says(ask):
    return 'Google Tasks', 'your open tasks, up to %d: titles, notes, due dates and lists' % ask['max']


def _tasks_read(ask, get):
    base, out = 'https://tasks.googleapis.com/tasks/v1', []
    for row in get(base + '/users/@me/lists', {'maxResults': 20, 'fields': 'items(id,title)'}).get('items', []):
        found = get('%s/lists/%s/tasks' % (base, quote(str(row['id']), safe='')), {'showCompleted': 'false', 'maxResults': ask['max'], 'fields': 'items(id,title,notes,due)'})
        out += [{'id': t.get('id'), 'title': t.get('title') or '', 'notes': t.get('notes') or '', 'due': (t.get('due') or '')[:10] or None, 'list': row.get('title') or ''} for t in found.get('items', [])]
        if len(out) >= ask['max']:
            break
    return sorted(out, key=lambda t: t['due'] or '9999')[:ask['max']]


def _sheet(ask):
    ident = ask.get('id')
    if not isinstance(ident, str) or not SHEET_ID.fullmatch(ident):
        raise ValueError('"id" is the long name in the sheet\'s address')
    return {'id': ident, 'range': _words(ask, 'range', 100)}


def _sheet_says(ask):
    return 'Google Sheets', 'the cells %s of one spreadsheet' % ask['range']


def _sheet_read(ask, get):
    out = get('https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s' % (ask['id'], quote(ask['range'], safe='')), {'valueRenderOption': 'UNFORMATTED_VALUE', 'dateTimeRenderOption': 'FORMATTED_STRING'})
    rows = out.get('values', [])
    if len(rows) > 2000:
        raise Refused('source_failed', 'That part of the spreadsheet has more than 2,000 rows.')
    return rows


SOURCES = {
    'calendar': (_calendar, _calendar_says, _calendar_read), 'mail': (_mail, _mail_says, _mail_read),
    'tasks': (_tasks, _tasks_says, _tasks_read), 'sheet': (_sheet, _sheet_says, _sheet_read)}


def asks_of(manifest: Any) -> dict:
    """key → the ask with every setting filled in. ValueError when the list is not one that can be put to anyone."""
    live = manifest.get('live') if isinstance(manifest, dict) else None
    if live is None:
        return {}
    if not isinstance(live, dict) or not 1 <= len(live) <= ASKS_MAX:
        raise ValueError('"live" is an object with one to %d entries' % ASKS_MAX)
    out = {}
    for key, ask in live.items():
        if not KEY.fullmatch(key):
            raise ValueError('live: "%s" is not a name (lowercase letters, digits and _)' % key)
        if not isinstance(ask, dict) or ask.get('source') not in SOURCES:
            raise ValueError('live.%s: "source" is one of %s' % (key, ', '.join(SOURCES)))
        settle = SOURCES[ask['source']][0]
        try:
            settled = settle(ask)
        except ValueError as problem:
            raise ValueError('live.%s: %s' % (key, problem))
        extra = set(ask) - set(settled) - {'source'}
        if extra:
            raise ValueError('live.%s does not know %s' % (key, ', '.join(sorted(extra))))
        out[key] = {'source': ask['source'], **settled}
    return out


def named(asks: dict) -> str:
    """The hash an approval is for: what is read, whatever the site calls it."""
    rows = sorted(json.dumps(ask, sort_keys=True, ensure_ascii=False) for ask in asks.values())
    return hashlib.sha256('\n'.join(sorted(set(rows))).encode('utf-8')).hexdigest()


class Google:
    """GET with the sign-in Hermes has. Nothing else is offered, so nothing here can change anything."""

    def __init__(self, home: Path):
        self.path = Path(home) / 'google_token.json'
        self._lock, self._stamp, self._credentials = threading.Lock(), None, None

    def _token(self) -> str:
        from google.auth.exceptions import RefreshError, TransportError
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        with self._lock:
            try:
                stamp = self.path.stat().st_mtime_ns
                if stamp != self._stamp or self._credentials is None:
                    self._credentials, self._stamp = Credentials.from_authorized_user_file(str(self.path)), stamp
                if not self._credentials.valid:
                    self._credentials.refresh(Request())
            except (OSError, ValueError):
                raise Refused('sign_in', 'Hermes is not signed in to Google.')
            except RefreshError:
                self._credentials = None
                raise Refused('sign_in', 'Google needs you to sign in again. Ask Hermes to reconnect Google.')
            except TransportError:
                raise Refused('source_failed', "Google couldn't be reached.")
            return self._credentials.token

    def get(self, url: str, params: dict) -> dict:
        import requests
        try:
            answer = requests.get(url, params=params, headers={'Authorization': 'Bearer ' + self._token()}, timeout=(5, 20), allow_redirects=False)
        except requests.RequestException:
            raise Refused('source_failed', "Google couldn't be reached.")
        if answer.status_code == 401:
            raise Refused('sign_in', 'Google needs you to sign in again. Ask Hermes to reconnect Google.')
        if answer.status_code == 403:
            raise Refused('source_failed', 'Google does not allow this with the sign-in Hermes has.')
        if answer.status_code == 404:
            raise Refused('source_failed', 'Google did not find that.')
        try:
            data = answer.json() if answer.status_code == 200 else None
        except ValueError:
            data = None
        if not isinstance(data, dict):
            raise Refused('source_failed', 'Google did not answer as expected. Try again in a minute.')
        return data


class Live:
    def __init__(self, home: Path, google: Any = None):
        self.path = Path(home) / 'workbench/site-live.json'
        self.google = google or Google(home)
        self._lock, self._cache, self._busy = threading.Lock(), {}, {}

    def _allowed(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return {}          # unreadable: nothing is allowed
        return data if isinstance(data, dict) else {}

    def _asks(self, manifest: dict) -> dict:
        try:
            return asks_of(manifest)
        except ValueError:
            raise Refused('unavailable', 'This site asks for data in a way that is not understood.')

    def describe(self, file_id: str, manifest: Optional[dict]) -> dict:
        """What the site asks for, in the app's words, and whether exactly that is allowed."""
        asks = self._asks(manifest or {})
        if not asks:
            return {'asks': [], 'hash': None, 'allowed': False}
        rows = []
        for ask in asks.values():
            title, says = SOURCES[ask['source']][1](ask)
            row = {'title': title, 'says': says, **({'link': 'https://docs.google.com/spreadsheets/d/%s' % ask['id']} if ask['source'] == 'sheet' else {})}
            if row not in rows:
                rows.append(row)
        mark = named(asks)
        return {'asks': rows, 'hash': mark, 'allowed': (self._allowed().get(file_id) or {}).get('hash') == mark}

    def decide(self, file_id: str, manifest: Optional[dict], mark: Any, allow: Any) -> dict:
        """Allow the list that was shown (`mark`), or take the approval back."""
        asks = self._asks(manifest or {})
        if type(allow) is not bool:
            raise Refused('invalid_input', 'Allow or stop.')
        if allow and (not asks or mark != named(asks)):
            raise Refused('stale_base', 'This site now asks for something else. Look at it again.')
        with self._lock:
            saved = self._allowed()
            saved.pop(file_id, None)
            if allow:
                saved[file_id] = {'hash': mark, 'at': int(time.time())}
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            fd, temp = tempfile.mkstemp(dir=self.path.parent, prefix='.site-live-')
            with os.fdopen(fd, 'w', encoding='utf-8') as out:
                json.dump(saved, out)
            os.replace(temp, self.path)
            for at in [at for at in self._cache if at[0] == file_id]:
                del self._cache[at]
        return self.describe(file_id, manifest)

    def read(self, file_id: str, manifest: Optional[dict], key: Any) -> dict:
        asks = self._asks(manifest or {})
        if not isinstance(key, str) or key not in asks:
            raise Refused('unavailable', 'This site does not ask for that.')
        mark = named(asks)
        allowed = lambda: (self._allowed().get(file_id) or {}).get('hash') == mark
        if not allowed():
            raise Refused('not_allowed', 'Not allowed yet.')
        ask = asks[key]
        at = (file_id, json.dumps(ask, sort_keys=True))
        with self._lock:
            turn = self._busy.setdefault(at, threading.Lock())
        with turn:                      # two windows asking at once read once
            hit = self._cache.get(at)
            if hit is None or time.time() - hit['at'] >= KEEP_SECONDS:
                data = SOURCES[ask['source']][2](ask, self.google.get)
                hit = {'at': int(time.time()), 'data': data}
                with self._lock:
                    if not allowed():   # taken back while it was being read
                        raise Refused('not_allowed', 'Not allowed any more.')
                    now = time.time()
                    for old in [k for k, v in self._cache.items() if now - v['at'] >= KEEP_SECONDS]:
                        del self._cache[old]
                    self._cache[at] = hit
        return hit
