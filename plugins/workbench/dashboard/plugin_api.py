"""Spaces and Pages backend, mounted at /api/plugins/workbench/.

The store is one SQLite file under the requesting profile's Hermes home; the client never names a path
or a profile. Canvas artifacts stay with their owner: this module only asks the Canvas writer to read
one exact revision (to check a link) or to save one finished preview, through the writer's own lock.
"""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import logging
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Body, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool

_HERE = Path(__file__).resolve().parent


def _load_store():
    name = 'hermes_workbench_pages_store'
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, _HERE / 'pages_store.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _load_books():
    name = 'hermes_workbench_books_store'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'books_store.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_docfiles():
    name = 'hermes_workbench_docfiles'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'docfiles.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_ask_models():
    name = 'hermes_workbench_ask_models'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'ask_models.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_drive():
    name = 'hermes_workbench_drive_store'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'drive_store.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_sites():
    name = 'hermes_workbench_sites_store'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'sites_store.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_videos():
    name = 'hermes_workbench_videos_store'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'videos_store.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _load_sites_live():
    name = 'hermes_workbench_sites_live'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'sites_live.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


ps = _load_store()
bs = _load_books()
df = _load_docfiles()
am = _load_ask_models()
ds = _load_drive()
ss = _load_sites()
sl = _load_sites_live()
vs = _load_videos()
router = APIRouter()
_STATUS = {'unavailable': 404, 'missing_revision': 404, 'unsupported_owner': 404, 'invalid_input': 400, 'size_limit': 413,
           'stale_base': 409, 'stale_tree': 409, 'receipt_mismatch': 409, 'needs_destination': 409, 'read_only': 409,
           'user_editing': 409, 'kind_mismatch': 400,
           'busy': 503, 'offline': 503, 'chapter_unavailable': 404, 'blob_missing': 404, 'stale_chapter': 409,
           'upload_unknown': 404, 'upload_order': 409, 'upload_mismatch': 409, 'unknown_model': 409, 'model_failed': 502,
           'not_allowed': 403, 'sign_in': 409, 'source_failed': 502, 'no_room': 507,
           **{code: status for code, (status, _) in bs.epub.REFUSALS.items()}}
# Observability: one line per request with a stable reason code, the operation ID, the route class,
# the duration, the response size and the status. Never a title, a body, a path, a query or an exception text.
log = logging.getLogger('hermes.workbench')
_EVENTS = {'commands': 'bytes_committed', 'pages.commit': 'bytes_committed', 'pages.restore': 'bytes_committed',
           'canvas.save': 'bytes_committed', 'canvas.commit': 'bytes_committed', 'nodes.revision': 'head_resolved',
           'context.page': 'head_resolved', 'context.file': 'head_resolved', 'context.book': 'head_resolved',
           'drive.space.context': 'head_resolved', 'canvas.read': 'head_resolved', 'books.import': 'bytes_committed',
           'books.trash': 'bytes_committed', 'books.restore': 'bytes_committed', 'books.delete': 'bytes_committed',
           'books.position': 'bytes_committed', 'books.opened': 'bytes_committed',
           'books.highlights.create': 'bytes_committed', 'books.highlights.update': 'bytes_committed',
           'books.highlights.delete': 'bytes_committed', 'books.highlights.restore': 'bytes_committed',
           'books.asks.create': 'bytes_committed', 'books.asks.update': 'bytes_committed',
           'docfiles.write-text': 'bytes_committed', 'docfiles.rename': 'bytes_committed', 'docfiles.trash': 'bytes_committed',
           'drive.place': 'bytes_committed', 'drive.star': 'bytes_committed', 'drive.context_pin': 'bytes_committed',
           'drive.space.instructions.put': 'bytes_committed', 'drive.files.upload': 'bytes_committed',
           'drive.files.commit': 'bytes_committed', 'drive.files.restore': 'bytes_committed',
           'drive.files.trash': 'bytes_committed', 'drive.files.delete': 'bytes_committed', 'drive.site.save': 'bytes_committed', 'drive.site.live.decide': 'bytes_committed'}
_stores: dict = {}
_lock = threading.Lock()
_SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*', re.ASCII)
CANVAS_LIMIT = 512 * 1024


def _home() -> Path:
    from hermes_constants import get_hermes_home
    return Path(get_hermes_home())


def _known_session(home: Path, session: str) -> bool:
    """Whether `session` is a row in this profile's own state.db `sessions` table. Opened read-only, the way
    the Canvas writer reads it; nothing is created when the file is missing. The client's word for which
    chat a save comes from is only accepted when this profile has that chat."""
    try:
        db = sqlite3.connect(f'{(home / "state.db").resolve().as_uri()}?mode=ro', uri=True, timeout=2)
    except (sqlite3.Error, OSError):
        return False
    try:
        return db.execute('SELECT 1 FROM sessions WHERE id=?', (session,)).fetchone() is not None
    except sqlite3.OperationalError as error:
        if 'locked' in str(error).lower() or 'busy' in str(error).lower():
            raise ps.Problem('busy', 'The chat store is busy. Try again.')
        return False
    except sqlite3.Error:
        return False
    finally:
        db.close()


def _check_session(home: Path, session: Any) -> None:
    if not isinstance(session, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,120}', session) or not _known_session(home, session):
        raise ps.Problem('invalid_input', "That chat isn't known on this connection, so nothing was saved.")


def _is_default_profile(home: Path) -> bool:
    try:
        from hermes_constants import profile_name_for_home
        return profile_name_for_home(home) == 'default'
    except Exception:
        return False


class Canvas:
    """The one Canvas writer, run as the agent runs it. Only the local default profile owns a Canvas
    store, so every other profile gets `unsupported_owner` and no path is ever taken from a request."""

    def __init__(self, home: Path):
        self.home = home
        self.author = home / 'skills' / 'productivity' / 'desktop-artifacts' / 'scripts' / 'author.py'
        self._abilities: Optional[tuple] = None

    def _stamp(self):
        try:
            st = self.author.lstat()
            return (st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            return None

    def _probe(self) -> tuple:
        """(abilities, reasons): what the installed writer offers, and a stable code for each it does not."""
        names = ('canvas.exact-read.v1', 'canvas.save-preview.v1')
        if not _is_default_profile(self.home):
            return set(), {n: 'not_default_profile' for n in names}
        if not self.author.is_file() or self.author.is_symlink():
            return set(), {n: 'writer_missing' for n in names}
        try:
            text = self.author.read_text(encoding='utf-8')
        except OSError:
            return set(), {n: 'writer_unreadable' for n in names}
        found: set = set()
        # The installed writer may be older than this backend. Offer only what it has.
        if "sub.add_parser('read')" in text and "sub.add_parser('list')" in text:
            found.add('canvas.exact-read.v1')
        if "'--operation'" in text:
            found.add('canvas.save-preview.v1')
        return found, {n: 'writer_too_old' for n in names if n not in found}

    def abilities(self) -> set:
        stamp = self._stamp()
        if self._abilities is None or self._abilities[0] != stamp:
            self._abilities = (stamp, *self._probe())
        return self._abilities[1]

    def reasons(self) -> dict:
        self.abilities()
        return dict(self._abilities[2])

    def _run(self, *args: str, session: Optional[str] = None) -> dict:
        env = {'PATH': os.defpath, 'HOME': str(Path.home()), 'HERMES_HOME': str(self.home)}
        if os.environ.get('HERMES_ARTIFACT_DATA'):
            env['HERMES_ARTIFACT_DATA'] = os.environ['HERMES_ARTIFACT_DATA']
        head = ['--session', session] if session else []
        try:
            done = subprocess.run([sys.executable, '-I', str(self.author), *head, *args], check=False, env=env, capture_output=True, text=True, timeout=20)
        except (OSError, subprocess.TimeoutExpired):
            raise ps.Problem('busy', 'The document store did not answer. Try again.')
        if done.returncode == 0:
            return json.loads(done.stdout)
        for line in done.stderr.splitlines():
            if line.startswith('{'):
                try:
                    row = json.loads(line)
                    raise ps.Problem(row.pop('code'), row.pop('safeMessage', 'Unavailable.'), **row)
                except (ValueError, KeyError):
                    break
        raise ps.Problem('unavailable', 'Unavailable.')

    def read(self, canvas_id: str, revision: Any, with_bytes: bool = False) -> dict:
        if 'canvas.exact-read.v1' not in self.abilities():
            raise ps.Problem('unsupported_owner', "Documents aren't available on this connection.")
        number = 'head' if revision == 'head' else str(int(revision)) if isinstance(revision, int) or (isinstance(revision, str) and revision.isascii() and revision.isdigit()) else None
        if not isinstance(canvas_id, str) or len(canvas_id) > 64 or not _SLUG.fullmatch(canvas_id) or number is None:
            raise ps.Problem('unavailable', 'Unavailable.')
        row = self._run('read', canvas_id, number, *(['--bytes'] if with_bytes else []))
        row.pop('path', None)  # A filesystem path is never part of the contract.
        if with_bytes:
            row['text'] = base64.b64decode(row.pop('bytes_b64')).decode('utf-8')
        row['ref'] = f"canvas:v{row['revision']}"
        return row

    def list(self) -> list:
        if 'canvas.exact-read.v1' not in self.abilities():
            raise ps.Problem('unsupported_owner', "Documents aren't available on this connection.")
        return self._run('list')['items']

    def resolves(self, canvas_id: str, revision: int) -> bool:
        if 'canvas.exact-read.v1' not in self.abilities():
            return False
        try:
            return self.read(canvas_id, revision)['revision'] == revision
        except ps.Problem:
            return False

    def _has_flag(self, flag: str) -> bool:
        try:
            return flag in self.author.read_text(encoding='utf-8')
        except OSError:
            return False

    def save(self, operation_id: str, session: Optional[str], title: Optional[str], html: Optional[str],
             canvas_id: Optional[str] = None, expected_revision: Optional[int] = None,
             kind: Optional[str] = None) -> dict:
        """Save one finished preview as a new artifact, or publish a new revision onto an existing one when
        `canvas_id` and `expected_revision` are given. The ID for new saves comes from the operation, so a lost
        reply and a retry reach the same artifact."""
        if 'canvas.save-preview.v1' not in self.abilities():
            raise ps.Problem('unsupported_owner', "Saving to Documents isn't available on this connection.")
        if not isinstance(operation_id, str) or not ps._OP.fullmatch(operation_id):
            raise ps.Problem('invalid_input', 'That save request is not valid.')
        if canvas_id is not None:
            if not isinstance(canvas_id, str) or len(canvas_id) > 64 or not _SLUG.fullmatch(canvas_id):
                raise ps.Problem('invalid_input', 'That document ID is not valid.')
            if type(expected_revision) is not int or expected_revision < 1:
                raise ps.Problem('invalid_input', 'An expected revision number is required.')
            if session is not None:
                _check_session(self.home, session)
            current = self.read(canvas_id, 'head')
            effective_title = ps._title(title) if title is not None else current['title']
            data = html.encode('utf-8') if isinstance(html, str) else b''
            if not data.strip():
                raise ps.Problem('invalid_input', 'There is nothing to save.')
            if len(data) > CANVAS_LIMIT:
                raise ps.Problem('size_limit', 'This document is larger than 512 KiB.', limit=CANVAS_LIMIT)
            ext = {'html': 'html', 'doc': 'md', 'slides': 'md', 'sheet': 'csv'}.get(current.get('kind', 'html'), 'html')
            extra = ['--over-draft'] if self._has_flag("'--over-draft'") else []
            with tempfile.TemporaryDirectory(prefix='workbench-save-') as folder:
                source = Path(folder) / f'revision.{ext}'
                source.write_bytes(data)
                row = self._run('publish', canvas_id, str(source), '--title', effective_title, '--base', str(expected_revision),
                                '--operation', operation_id, *extra, session=current['owner'])
            return {'operationId': operation_id, 'canvasId': canvas_id, 'revision': row['revision'], 'ref': f"canvas:v{row['revision']}",
                    'digest': row['digest'], 'title': row['title'], 'replayed': bool(row.get('replayed'))}
        if not isinstance(session, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,120}', session):
            raise ps.Problem('invalid_input', 'That save request is not valid.')
        # The chat a save names must be one this profile has: nothing is written for any other.
        _check_session(self.home, session)
        title = ps._title(title)
        data = html.encode('utf-8') if isinstance(html, str) else b''
        if not data.strip():
            raise ps.Problem('invalid_input', 'There is nothing to save.')
        if len(data) > CANVAS_LIMIT:
            raise ps.Problem('size_limit', 'This preview is larger than 512 KiB.', limit=CANVAS_LIMIT)
        if kind is not None and kind not in ('html', 'doc', 'slides', 'sheet'):
            raise ps.Problem('invalid_input', 'Unknown document kind.')
        ext = {'html': 'html', 'doc': 'md', 'slides': 'md', 'sheet': 'csv'}.get(kind or 'html', 'html')
        slug = 'work-' + hashlib.sha256(operation_id.encode()).hexdigest()[:20]
        kind_args = ['--kind', kind] if kind and self._has_flag("'--kind'") else []
        with tempfile.TemporaryDirectory(prefix='workbench-save-') as folder:
            source = Path(folder) / f'preview.{ext}'
            source.write_bytes(data)
            row = self._run('publish', slug, str(source), '--title', title, '--base', '0', '--operation', operation_id, *kind_args, session=session)
        return {'operationId': operation_id, 'canvasId': slug, 'revision': row['revision'], 'ref': f"canvas:v{row['revision']}",
                'digest': row['digest'], 'title': row['title'], 'replayed': bool(row.get('replayed'))}

    def commit(self, canvas_id: str, expected_revision: Any, text: Any, title: Any = None,
               extension: Any = None, operation_id: Any = None, reason: Any = None, provenance: Any = None) -> dict:
        """Publish a new numbered revision onto an existing Canvas artifact through the Canvas writer."""
        if 'canvas.save-preview.v1' not in self.abilities() or 'canvas.exact-read.v1' not in self.abilities():
            raise ps.Problem('unsupported_owner', "Saving to Documents isn't available on this connection.")
        if not isinstance(canvas_id, str) or len(canvas_id) > 64 or not _SLUG.fullmatch(canvas_id):
            raise ps.Problem('unavailable', 'Unavailable.')
        if type(expected_revision) is not int or expected_revision < 1:
            raise ps.Problem('invalid_input', 'An expected revision number is required.')
        data = text.encode('utf-8') if isinstance(text, str) else b''
        if not data.strip():
            raise ps.Problem('invalid_input', 'There is nothing to save.')
        if len(data) > CANVAS_LIMIT:
            raise ps.Problem('size_limit', 'This document is larger than 512 KiB.', limit=CANVAS_LIMIT)
        if operation_id is not None and (not isinstance(operation_id, str) or not ps._OP.fullmatch(operation_id)):
            raise ps.Problem('invalid_input', 'A valid operation ID is required.')
        op = operation_id or ('op-cvs-' + uuid.uuid4().hex[:24])
        current = self.read(canvas_id, 'head')
        effective_title = ps._title(title) if title is not None else current['title']
        default_ext = {'html': 'html', 'doc': 'md', 'slides': 'md', 'sheet': 'csv'}.get(current.get('kind', 'html'), 'html')
        if extension is not None:
            if not isinstance(extension, str):
                raise ps.Problem('invalid_input', 'Invalid file extension.')
            ext = extension.lstrip('.').lower()
            if not re.fullmatch(r'[a-z0-9]{1,8}', ext):
                raise ps.Problem('invalid_input', 'Invalid file extension.')
        else:
            ext = default_ext
        extra = ['--over-draft'] if self._has_flag("'--over-draft'") else []
        with tempfile.TemporaryDirectory(prefix='workbench-commit-') as folder:
            source = Path(folder) / f'commit.{ext}'
            source.write_bytes(data)
            row = self._run('publish', canvas_id, str(source), '--title', effective_title, '--base', str(expected_revision),
                            '--operation', op, *extra, session=current['owner'])
        return {'operationId': op, 'canvasId': canvas_id, 'revision': row['revision'], 'latest': row.get('latest', row['revision']),
                'ref': f"canvas:v{row['revision']}", 'digest': row['digest'], 'title': row['title'],
                'kind': row.get('kind', current.get('kind', 'html')), 'replayed': bool(row.get('replayed'))}


def _context():
    home = _home()
    key = str(home.resolve())
    with _lock:
        if key not in _stores:
            canvas = Canvas(home)
            # The resolver is asked each time: it answers False while the writer cannot read exact revisions.
            store = ps.PagesStore(home / 'workbench' / 'pages.sqlite3', canvas_resolver=canvas.resolves)
            _stores[key] = (store, canvas)
        return _stores[key]


def _store():
    return _context()[0]


def _canvas():
    return _context()[1]


def _size(result) -> int:
    if isinstance(result, Response):
        return len(result.body)
    try:
        return len(json.dumps(result, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
    except (TypeError, ValueError):
        return -1


def _record(route: str, operation: Any, started: float, status: int, reason: str, size: int) -> None:
    row = {'event': _EVENTS.get(route, 'request') if status == 200 else 'request_refused', 'route': route,
           'op': operation if isinstance(operation, str) and ps._OP.fullmatch(operation) else None,
           'status': status, 'reason': reason, 'ms': round((time.perf_counter() - started) * 1000, 1), 'bytes': size,
           'run': os.environ.get('HERMES_WORKBENCH_RUN', 'live')}
    log.info('workbench %s', json.dumps(row, separators=(',', ':'), sort_keys=True))


def _call(route: str, fn, operation: Any = None, what: str = 'Pages'):
    """Run one request: map a Problem to its status, a storage fault to a stable code, anything else to a
    plain 500; log the one line either way. No exception text reaches the response or the log."""
    started = time.perf_counter()
    try:
        result = fn()
    except (ps.Problem, bs.Problem, am.Problem, ds.Problem) as problem:
        status = _STATUS.get(problem.code, 400)
        _record(route, operation, started, status, problem.code, -1)
        raise HTTPException(status_code=status, detail=problem.body())
    except sqlite3.OperationalError as error:
        busy = 'locked' in str(error).lower() or 'busy' in str(error).lower()
        code, status = ('busy', 503) if busy else ('unavailable', 503)
        _record(route, operation, started, status, 'store_busy' if busy else 'store_error', -1)
        raise HTTPException(status_code=status, detail={'code': code, 'safeMessage': 'The store is busy. Try again.' if busy else f"The {what} store couldn't be read."})
    except sqlite3.Error:
        _record(route, operation, started, 503, 'store_error', -1)
        raise HTTPException(status_code=503, detail={'code': 'unavailable', 'safeMessage': f"The {what} store couldn't be read."})
    except HTTPException as error:
        _record(route, operation, started, error.status_code, 'refused', -1)
        raise
    except Exception:
        _record(route, operation, started, 500, 'internal', -1)
        raise HTTPException(status_code=500, detail={'code': 'unavailable', 'safeMessage': 'Unavailable.'})
    _record(route, operation, started, 200, 'ok', _size(result))
    return result


def _drive_capabilities() -> dict:
    try:
        info = _drive().capabilities()
    except (OSError, sqlite3.Error):
        info = {'storeSchema': ds.SCHEMA, 'created': False, 'readOnly': True, 'readOnlyReason': 'unavailable',
                'capabilities': [], 'limits': {'fileBytes': ds.MAX_FILE_BYTES, 'instructionsChars': ds.MAX_INSTRUCTIONS}}
    caps = list(info.get('capabilities', []))
    if 'canvas.save-preview.v1' in _canvas().abilities() and 'canvas.commit.v1' not in caps:
        caps.append('canvas.commit.v1')
    if 'drive.v1' in caps:
        caps.append('drive.dates.v1')
    if 'drive.files.v1' in caps and _is_default_profile(_home()):
        caps.append('drive.sites.v1')
        caps.append('drive.sites.live.v1')
        caps.append('drive.sites.draft.v1')
        caps.append('drive.videos.v1')
    info['capabilities'] = caps
    return info


def _capabilities(include: Optional[str] = None) -> dict:
    store, canvas = _context()
    out = store.capabilities()
    caps = set(out['capabilities'])
    # Both read one exact revision's text and nothing else, so they need only a readable store.
    if 'pages.read.v1' in caps:
        caps |= {'context.ask.v1', 'composer.work-ref.v1'}
    caps |= canvas.abilities()
    reasons = dict(canvas.reasons())
    for name in ('pages.v1', 'pages.read.v1', 'context.ask.v1', 'composer.work-ref.v1'):
        if name not in caps:
            reasons[name] = store.read_only_reason or 'unavailable'
    try:
        books = _books().capabilities()
    except (OSError, sqlite3.Error):
        # A fault in the book store (an unreachable books folder, say) must never take Spaces and Pages down.
        books = {'capabilities': [], 'readOnly': True, 'readOnlyReason': 'unavailable'}
    caps |= set(books.pop('capabilities'))
    # Questions about a passage are saved in the book store, so they need a store that can be written; the name says
    # this backend has the routes (an older one offers books.v1 without them).
    if 'books.v1' in caps:
        caps.add('books.ask.v1')
        caps.add('books.colors.v1')     # highlights carry a colour (schema 3): this backend stores and checks it
    for name in ('books.read.v1', 'books.v1', 'books.ask.v1', 'books.colors.v1'):
        if name not in caps:
            reasons[name] = books['readOnlyReason'] or 'unavailable'
    docfiles = _docfiles_reason()
    if docfiles is None:
        caps.add(DOCFILES_CAP)
    else:
        reasons[DOCFILES_CAP] = docfiles
    # Writing is offered only together with reading, and only while this process may write the folder.
    writes = docfiles or (None if df.writable_root() else 'read_only')
    if writes is None:
        caps.add(DOCFILES_WRITE_CAP)
    else:
        reasons[DOCFILES_WRITE_CAP] = writes
    # Ask with a chosen model (section 9): this process has the agent's model list and its call.
    if am.available():
        caps.add(am.CAP)
    else:
        reasons[am.CAP] = 'unavailable'
    out['books'] = books
    out['capabilities'] = sorted(caps)
    out['canvasLinks'] = 'canvas.exact-read.v1' in caps
    out['unavailable'] = dict(sorted(reasons.items()))
    drive_info = _drive_capabilities()
    if include == 'drive' or drive_info.get('created'):
        out['drive'] = drive_info
    return out


# --- Documents files (CONTRACT.md section 8): a read-only door onto this host's Documents data folder -------------
DOCFILES_CAP = 'docfiles.read.v1'
DOCFILES_WRITE_CAP = 'docfiles.write.v1'


def _docfiles_reason() -> Optional[str]:
    """None when the door is open: the default profile, and the Documents data folder exists on this host."""
    if not _is_default_profile(_home()):
        return 'not_default_profile'
    return None if df.available_root() else 'folder_missing'


def _docfiles(op: str, body: Any) -> dict:
    if not _is_default_profile(_home()):
        root = None
    else:
        root = df.writable_root() if op in df.WRITE_OPS else df.available_root()
    if root is None:
        raise ps.Problem('unavailable', "Documents aren't available on this connection." if op not in df.WRITE_OPS
                         else "Documents can't be changed on this connection.")
    return df.answer(op, root, body)


def _docfiles_call(op: str, body: Any) -> dict:
    """One log line, as every route: the route, the status and the answer's code (`ok` or its `error`). Never the
    path asked for, a file name or a byte of a file."""
    started, route = time.perf_counter(), f'docfiles.{op}'
    try:
        result = _docfiles(op, body)
    except ps.Problem as problem:
        _record(route, None, started, _STATUS.get(problem.code, 400), problem.code, -1)
        raise HTTPException(status_code=_STATUS.get(problem.code, 400), detail=problem.body())
    except Exception:
        _record(route, None, started, 500, 'internal', -1)
        raise HTTPException(status_code=500, detail={'code': 'unavailable', 'safeMessage': 'Unavailable.'})
    _record(route, None, started, 200, 'ok' if result.get('ok') else str(result.get('error')), _size(result))
    return result


@router.post('/docfiles/list')
def docfiles_list(body: dict = Body(...)):
    return _docfiles_call('list', body)


@router.post('/docfiles/stat')
def docfiles_stat(body: dict = Body(...)):
    return _docfiles_call('stat', body)


@router.post('/docfiles/read-text')
def docfiles_read_text(body: dict = Body(...)):
    return _docfiles_call('read-text', body)


@router.post('/docfiles/read-data-url')
def docfiles_read_data_url(body: dict = Body(...)):
    return _docfiles_call('read-data-url', body)


# The write half (docfiles.write.v1). The body of each is the ctx.files call's arguments: write-text {path, text,
# options: {exclusive}}, rename {from, to} (to: the new plain name, as ctx.files.rename's `name`), trash {path}.
@router.post('/docfiles/write-text')
def docfiles_write_text(body: dict = Body(...)):
    return _docfiles_call('write-text', body)


@router.post('/docfiles/rename')
def docfiles_rename(body: dict = Body(...)):
    return _docfiles_call('rename', body)


@router.post('/docfiles/trash')
def docfiles_trash(body: dict = Body(...)):
    return _docfiles_call('trash', body)


@router.get('/capabilities')
def capabilities(include: Optional[str] = None):
    return _call('capabilities', lambda: _capabilities(include))


# --- Ask with a chosen model (CONTRACT.md section 9) -------------------------------------------------------------
# Both read the profile's model list as the app's chat picker does (a question is checked against the list as it is
# now, so a provider signed out a moment ago is refused), off the event loop, as is the model call.
@router.get('/ask/models')
async def ask_models():
    return await run_in_threadpool(_call, 'ask.models', am.options)


@router.post('/ask')
async def ask(body: Any = Body(...)):
    def run():
        if not am.available():
            raise am.Problem('unavailable', "Choosing a model isn't available on this connection.")
        return am.ask(body)
    return await run_in_threadpool(_call, 'ask', run)


@router.get('/nodes')
def list_nodes(parent: Optional[str] = None, cursor: Optional[str] = None, limit: Optional[int] = None, kinds: Optional[str] = None):
    return _call('nodes.list', lambda: _store().children(parent or None, cursor, limit, kinds.split(',') if kinds else None))


@router.get('/nodes/{node_id}')
def get_node(node_id: str):
    return _call('nodes.read', lambda: _store().node(node_id))


@router.get('/nodes/{node_id}/revisions')
def list_revisions(node_id: str):
    return _call('nodes.revisions', lambda: _store().revisions(node_id))


@router.get('/nodes/{node_id}/revisions/{revision_id}')
def get_revision(node_id: str, revision_id: str):
    return _call('nodes.revision', lambda: _store().revision(node_id, revision_id))


@router.get('/context/pages/{page_id}/revisions/{revision_id}')
def context_page(page_id: str, revision_id: str):
    """What Ask and a chat message's `@work:page:` reference read: one live Page's exact revision."""
    return _call('context.page', lambda: _store().context_revision(page_id, revision_id))


@router.get('/pages')
def list_pages(order: str = 'edited', space: Optional[str] = None, cursor: Optional[str] = None, limit: Optional[int] = None):
    return _call('pages.list', lambda: _store().pages(order, space or None, cursor, limit))


@router.get('/search')
def search(q: str = Query(''), space: Optional[str] = None, cursor: Optional[str] = None, limit: Optional[int] = None):
    return _call('search', lambda: _store().search(q, space or None, cursor, limit))


@router.get('/pinned')
def pinned():
    return _call('pinned', lambda: {'items': _store().pinned()})


@router.get('/trash')
def trash_list():
    return _call('trash.list', lambda: {'items': _store().trash_list()})


@router.get('/trash/preview/{node_id}')
def trash_preview(node_id: str):
    return _call('trash.preview', lambda: _store().trash_preview(node_id))


@router.get('/receipts/{operation_id}')
def receipt(operation_id: str):
    return _call('receipts', lambda: _store().receipt(operation_id), operation_id)


@router.get('/export')
def export():
    """Every row of this profile's store as JSON: the recovery path when it is read-only, and a copy to keep."""
    return _call('export', lambda: _store().export())


def _command(body: dict):
    store = _store()
    name, operation = body.get('command'), body.get('operationId')
    if name == 'create_space':
        return store.create(operation, 'space', body.get('title'), description=body.get('description') or '')
    if name == 'create_folder':
        return store.create(operation, 'folder', body.get('title'), parent_id=body.get('parentId'))
    if name == 'create_page':
        provenance = body.get('provenance')
        if isinstance(provenance, dict) and provenance.get('kind') == 'chat-response':
            # A Page saved from chat may only name a chat this profile has.
            _check_session(_home(), provenance.get('storedSessionId'))
        return store.create(operation, 'page', body.get('title'), parent_id=body.get('parentId') or None, markdown=body.get('markdown') or '', refs=body.get('refs'), provenance=provenance)
    if name == 'rename_container':
        return store.rename(operation, body.get('nodeId'), body.get('title'), body.get('description'))
    if name == 'move':
        return store.move(operation, body.get('nodeId'), body.get('parentId') or None, body.get('afterId') or None, body.get('expectedTreeEpoch'))
    if name == 'trash':
        return store.trash(operation, body.get('nodeId'), body.get('token'))
    if name == 'restore_node':
        return store.restore_node(operation, body.get('nodeId'), body.get('destinationId') or None, bool(body.get('toRoot')))
    raise ps.Problem('invalid_input', 'Unknown command.')


@router.post('/commands')
def command(body: dict = Body(...)):
    return _call('commands', lambda: _command(body), body.get('operationId'))


@router.get('/pages/{page_id}/drafts')
def drafts(page_id: str):
    return _call('drafts.list', lambda: {'items': _store().drafts(page_id)})


@router.post('/pages/{page_id}/drafts')
def open_draft(page_id: str):
    return _call('drafts.open', lambda: _store().open_draft(page_id))


@router.put('/pages/{page_id}/drafts/{slot}')
def put_draft(page_id: str, slot: str, body: dict = Body(...)):
    return _call('drafts.put', lambda: _store().put_draft(page_id, slot, body.get('generation'), body.get('title'), body.get('markdown'), body.get('refs')))


@router.delete('/pages/{page_id}/drafts/{slot}')
def discard_draft(page_id: str, slot: str):
    return _call('drafts.discard', lambda: _store().discard_draft(page_id, slot))


@router.post('/pages/{page_id}/commit')
def commit(page_id: str, body: dict = Body(...)):
    return _call('pages.commit', lambda: _store().commit_page(body.get('operationId'), page_id, body.get('expectedHead'), body.get('title'), body.get('markdown'),
                 body.get('refs'), body.get('draftSlot'), body.get('draftGeneration'), provenance=body.get('provenance')), body.get('operationId'))


@router.post('/pages/{page_id}/restore')
def restore_revision(page_id: str, body: dict = Body(...)):
    return _call('pages.restore', lambda: _store().restore_revision(body.get('operationId'), page_id, body.get('revisionId'), body.get('expectedHead')), body.get('operationId'))


@router.post('/view/{node_id}/pin')
def pin(node_id: str, body: dict = Body(...)):
    return _call('view.pin', lambda: _store().set_pinned(node_id, bool(body.get('pinned'))))


@router.post('/view/{node_id}/opened')
def opened(node_id: str):
    return _call('view.opened', lambda: _store().record_open(node_id))


@router.get('/canvas')
def canvas_list():
    return _call('canvas.list', lambda: {'items': _canvas().list(), 'scopeComplete': True})


@router.get('/canvas/{canvas_id}/revisions/{revision}')
def canvas_read(canvas_id: str, revision: str, body: bool = False):
    return _call('canvas.read', lambda: _canvas().read(canvas_id, revision, body))


@router.get('/canvas/{canvas_id}/pages')
def canvas_backlinks(canvas_id: str):
    return _call('canvas.backlinks', lambda: {'items': _store().references_to(canvas_id)})


@router.post('/canvas/save')
def canvas_save(body: dict = Body(...)):
    def run():
        folder_id = body.get('folderId') or None
        if folder_id is not None:
            _require_active_folder(folder_id)
        content = body.get('html') if 'html' in body else body.get('text')
        result = _canvas().save(
            body.get('operationId'),
            body.get('session'),
            body.get('title'),
            content,
            canvas_id=body.get('canvasId') or None,
            expected_revision=body.get('expectedRevision'),
            kind=body.get('kind') or None,
        )
        if folder_id is not None:
            _drive().set_placement('canvas', result['canvasId'], folder_id)
            result['folderId'] = folder_id
        return result
    return _call('canvas.save', run, body.get('operationId'))


@router.post('/canvas/{canvas_id}/commit')
def canvas_commit(canvas_id: str, body: dict = Body(...)):
    return _call('canvas.commit', lambda: _canvas().commit(
        canvas_id,
        body.get('expectedRevision'),
        body.get('text'),
        title=body.get('title'),
        extension=body.get('extension'),
        operation_id=body.get('operationId'),
        reason=body.get('reason'),
        provenance=body.get('provenance'),
    ), body.get('operationId'))


# --- Books (CONTRACT.md section 7) ----------------------------------------------------------------------
# A separate store (books.sqlite3 and a books folder) beside the Pages store; no route here touches Pages.
BOOKS_DIR_ENV = 'HERMES_WORKBENCH_BOOKS_DIR'


def _books_dir(home: Path) -> Path:
    """Where book files live. `$HERMES_WORKBENCH_BOOKS_DIR` (an absolute path) moves them for the default
    profile only, so one process serving several profiles never mixes their files; the database stays in
    the workbench folder either way."""
    override = os.environ.get(BOOKS_DIR_ENV, '').strip()
    if override and _is_default_profile(home):
        folder = Path(override).expanduser()
        if folder.is_absolute():
            return folder
    return home / 'workbench' / 'books'


def _books():
    home = _home()
    key = 'books:' + str(home.resolve())
    with _lock:
        if key not in _stores:
            _stores[key] = bs.BooksStore(home / 'workbench' / 'books.sqlite3', _books_dir(home))
        return _stores[key]


def _book_call(route: str, fn, operation: Any = None):
    return _call(route, fn, operation, what='book')


@router.get('/books')
def books_list(view: str = 'library'):
    return _book_call('books.list', lambda: _books().books(view))


@router.get('/books/search')
def books_search(q: str = Query(''), book: Optional[str] = None, limit: Optional[int] = None, cursor: Optional[str] = None,
                 starred: bool = False):
    # A book's star is kept with everything else's in Artifacts, not in the books store.
    only = lambda: {i for (kind, i), p in _drive().all_placements().items() if kind == 'book' and p['starred']} if starred else None
    return _book_call('books.search', lambda: _books().search(q, book or None, limit if limit is not None else 20, cursor, only()))


async def _stage_upload(request: Request, store) -> tuple:
    """Stream the one uploaded file to a temp file with a hard cap, hashing it as it goes.
    Returns (path, sha256, operation id, the file's name as uploaded), or raises a Problem. The caller removes the file."""
    import hashlib
    from starlette.datastructures import UploadFile
    cap = bs.epub.LIMITS['fileBytes']
    if not store.writable:
        store._refuse_write()
    length = request.headers.get('content-length', '')
    if length.isdigit() and int(length) > cap + 1024 * 1024:
        raise bs.Problem('file_too_large', bs.epub.REFUSALS['file_too_large'][1], refused=True)
    try:
        form = await request.form(max_files=1, max_fields=4)
    except Exception:
        raise bs.Problem('invalid_input', 'Send one EPUB file.')
    try:
        upload, operation = form.get('file'), form.get('operationId')
        if not isinstance(upload, UploadFile):
            raise bs.Problem('invalid_input', 'Send one EPUB file.')
        fd, name = tempfile.mkstemp(prefix='hermes-book-', suffix='.upload')
        digest, total = hashlib.sha256(), 0
        try:
            with os.fdopen(fd, 'wb') as out:
                while True:
                    chunk = await upload.read(1024 * 1024)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > cap:
                        raise bs.Problem('file_too_large', bs.epub.REFUSALS['file_too_large'][1], refused=True)
                    digest.update(chunk)
                    out.write(chunk)
        except BaseException:
            Path(name).unlink(missing_ok=True)
            raise
        return Path(name), digest.hexdigest(), operation if isinstance(operation, str) else None, upload.filename if isinstance(upload.filename, str) else None
    finally:
        await form.close()


@router.post('/books/import')
async def books_import(request: Request):
    """Multipart upload, one part named `file` (and optionally `operationId`, used only for the log line)."""
    store = await run_in_threadpool(_books)
    try:
        path, sha, operation, filename = await _stage_upload(request, store)
    except (bs.Problem, ps.Problem) as problem:
        def refuse(problem=problem):
            raise problem
        return await run_in_threadpool(_book_call, 'books.import', refuse)
    try:
        return await run_in_threadpool(_book_call, 'books.import', lambda: store.import_file(path, sha, filename), operation)
    finally:
        path.unlink(missing_ok=True)


# --- Chunked import (CONTRACT.md 7.4): the same import as POST /books/import, sent as JSON parts ------------------------
# The app sends no multipart body to a remote reached through a password or cookie sign-in, so there the file arrives
# in parts of IMPORT_CHUNK_BYTES, base64 in JSON. 512 KiB raw is about 683 KiB of JSON: under the 1 MiB request body a
# default nginx in front of a remote allows, and the app and gateway set no lower JSON limit. One upload in flight per
# profile, assembled in `<books folder>/.uploads/`, never larger than its declared size (at most the 50 MiB file
# limit), verified by size and SHA-256, then handed to the same import_file as the multipart route.
IMPORT_CHUNK_BYTES = 512 * 1024
IMPORT_CHUNK_BODY_MAX = 4 * -(-IMPORT_CHUNK_BYTES // 3) + 4096
IMPORT_IDLE_SECONDS = 120
_UPLOAD_ID = re.compile(r'up_[0-9a-f]{32}', re.ASCII)
_SHA = re.compile(r'[0-9a-f]{64}', re.ASCII)
_uploads: dict = {}
_uploads_lock = threading.Lock()


class _Upload:
    __slots__ = ('digest', 'filename', 'id', 'last', 'next', 'path', 'received', 'sha', 'size', 'touched')

    def __init__(self, upload_id: str, path: Path, filename: Optional[str], size: int, sha: str):
        import hashlib
        self.id, self.path, self.filename, self.size, self.sha = upload_id, path, filename, size, sha
        self.digest, self.received, self.next, self.last, self.touched = hashlib.sha256(), 0, 0, None, time.monotonic()

    def expected(self, index: int) -> int:
        return max(0, min(IMPORT_CHUNK_BYTES, self.size - index * IMPORT_CHUNK_BYTES))


def _uploads_dir(store) -> Path:
    return Path(store.books_dir) / '.uploads'


def _upload_key() -> str:
    return 'books:' + str(_home().resolve())


def _drop_upload(upload: _Upload) -> None:
    upload.path.unlink(missing_ok=True)
    try:
        upload.path.parent.rmdir()
    except OSError:
        pass


def _upload_gone() -> bs.Problem:
    return bs.Problem('upload_unknown', "That import is no longer open, so the book wasn't imported. Try again.")


def _import_begin(body: Any) -> dict:
    store = _books()
    if not store.writable:
        store._refuse_write()
    body = body if isinstance(body, dict) else {}
    cap = bs.epub.LIMITS['fileBytes']
    size, sha, filename = bs._int(body.get('size'), 0, 2 ** 53), body.get('sha256'), body.get('filename')
    if size is not None and size > cap:
        raise bs.Problem('file_too_large', bs.epub.REFUSALS['file_too_large'][1], refused=True)
    if size is None or not isinstance(sha, str) or not _SHA.fullmatch(sha):
        raise bs.Problem('invalid_input', 'Send the file\'s name, size and SHA-256.')
    filename = filename if isinstance(filename, str) and 0 < len(filename) <= 255 and '\0' not in filename else None
    key, folder = _upload_key(), _uploads_dir(store)
    with _uploads_lock:
        live = _uploads.get(key)
        if live is not None:
            if time.monotonic() - live.touched < IMPORT_IDLE_SECONDS:
                raise bs.Problem('busy', 'Another book is being sent to this connection. Try again when it is done.')
            _uploads.pop(key)
            _drop_upload(live)
        # Abandoned parts (a closed window, a restarted backend): nothing in the folder belongs to a live upload now.
        if folder.is_dir() and not folder.is_symlink():
            for stale in folder.iterdir():
                if stale.name.endswith('.part') and not stale.is_symlink() and stale.is_file():
                    stale.unlink(missing_ok=True)
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        if folder.is_symlink() or not folder.is_dir():
            raise bs.Problem('unavailable', "The books folder couldn't be used.")
        upload_id = 'up_' + os.urandom(16).hex()
        path = folder / f'{upload_id}.part'
        os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600))
        _uploads[key] = _Upload(upload_id, path, filename, size, sha)
    return {'uploadId': upload_id, 'chunkBytes': IMPORT_CHUNK_BYTES}


def _live_upload(upload_id: Any) -> _Upload:
    upload = _uploads.get(_upload_key())
    if upload is None or not isinstance(upload_id, str) or upload.id != upload_id:
        raise _upload_gone()
    return upload


def _import_chunk(raw: bytes) -> dict:
    import hashlib
    try:
        body = json.loads(raw)
    except ValueError:
        raise bs.Problem('invalid_input', 'Send one part of the file as JSON.')
    body = body if isinstance(body, dict) else {}
    index, data = bs._int(body.get('index'), 0, 2 ** 31), body.get('data')
    try:
        part = base64.b64decode(data, validate=True) if isinstance(data, str) else None
    except ValueError:
        part = None
    if index is None or part is None:
        raise bs.Problem('invalid_input', 'Send one part of the file: its index and its bytes as base64.')
    with _uploads_lock:
        upload = _live_upload(body.get('uploadId'))
        upload.touched = time.monotonic()
        digest = hashlib.sha256(part).hexdigest()
        if index == upload.next - 1 and digest == upload.last:
            return {'received': upload.received}        # a resent part (its answer was lost): already written
        if index != upload.next:
            raise bs.Problem('upload_order', "Parts of the book arrived out of order, so it wasn't imported. Try again.")
        if len(part) != upload.expected(index) or not part:
            raise bs.Problem('upload_mismatch', "A part of the book wasn't the size it should be, so it wasn't imported. Try again.")
        fd = os.open(upload.path, os.O_WRONLY | os.O_APPEND | getattr(os, 'O_NOFOLLOW', 0))
        try:
            view = memoryview(part)
            while view:
                view = view[os.write(fd, view):]
        finally:
            os.close(fd)
        upload.digest.update(part)
        upload.received += len(part)
        upload.next, upload.last = index + 1, digest
        return {'received': upload.received}


def _import_take(upload_id: Any) -> _Upload:
    """Close the upload for good and check it: every byte, and the SHA-256 it was begun with."""
    with _uploads_lock:
        upload = _live_upload(upload_id)
        _uploads.pop(_upload_key(), None)
    if upload.received != upload.size or upload.digest.hexdigest() != upload.sha or upload.path.stat().st_size != upload.size:
        _drop_upload(upload)
        raise bs.Problem('upload_mismatch', "The book didn't arrive whole, so it wasn't imported. Try again.")
    return upload


def _import_cancel(body: Any) -> dict:
    upload_id = body.get('uploadId') if isinstance(body, dict) else None
    with _uploads_lock:
        upload = _uploads.get(_upload_key())
        if upload is None or upload.id != upload_id:
            return {'cancelled': False}
        _uploads.pop(_upload_key())
    _drop_upload(upload)
    return {'cancelled': True}


@router.post('/books/import/begin')
def books_import_begin(body: dict = Body(...)):
    return _book_call('books.import.begin', lambda: _import_begin(body))


@router.post('/books/import/chunk')
async def books_import_chunk(request: Request):
    """{uploadId, index, data}: one part, base64. The body is read with a hard cap before it is parsed."""
    raw, total = bytearray(), 0
    async for piece in request.stream():
        total += len(piece)
        if total > IMPORT_CHUNK_BODY_MAX:
            def refuse():
                raise bs.Problem('size_limit', 'That part of the file is larger than a part may be.')
            return await run_in_threadpool(_book_call, 'books.import.chunk', refuse)
        raw += piece
    return await run_in_threadpool(_book_call, 'books.import.chunk', lambda: _import_chunk(bytes(raw)))


@router.post('/books/import/finish')
def books_import_finish(body: dict = Body(...)):
    """Exactly what POST /books/import answers for the same file, refusals included."""
    def finish():
        upload = _import_take(body.get('uploadId'))
        try:
            return _books().import_file(upload.path, upload.sha, upload.filename)
        finally:
            _drop_upload(upload)
    return _book_call('books.import', finish)


@router.post('/books/import/cancel')
def books_import_cancel(body: dict = Body(...)):
    return _book_call('books.import.cancel', lambda: _import_cancel(body))


@router.get('/books/covers/{name}')
def books_covers(name: str):
    """A painting a book can wear, or `index`, the list of them, from the library that Arcadia's collection brings. The
    interface asks here only when the plugin's own data folder has no covers."""
    return _drive_call('books.covers', lambda: _sites().painting(name))


@router.get('/books/{book_id}')
def books_read(book_id: str):
    return _book_call('books.read', lambda: _books().book(book_id))


def _index(value: str) -> Optional[int]:
    return int(value) if value.isascii() and value.isdigit() and len(value) <= 6 else None


@router.get('/books/{book_id}/spine/{spine_idx}/parts/{part}')
def books_part(book_id: str, spine_idx: str, part: str):
    return _book_call('books.part', lambda: _books().part(book_id, _index(spine_idx), _index(part)))


# Book images are inert data: never sniffed, never run (an SVG opened on its own cannot script the app).
_BLOB_HEADERS = {'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff',
                 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin'}


@router.get('/books/{book_id}/blobs/{sha}')
def books_blob(book_id: str, sha: str, as_: Optional[str] = Query(None, alias='as')):
    """The bytes, or with `?as=json` the same bytes as base64 in JSON: the Desktop plugin's REST door
    (`ctx.rest`) parses every answer as JSON text, so the reader asks this way and builds a data: URL."""
    def read():
        if as_ not in (None, 'json'):
            raise bs.Problem('invalid_input', 'Unknown format.')
        data, media = _books().blob(book_id, sha)
        if as_ == 'json':
            return {'sha': sha, 'mediaType': media, 'bytes': len(data), 'data': base64.b64encode(data).decode('ascii')}
        return Response(content=data, media_type=media, headers={**_BLOB_HEADERS, 'ETag': f'"{sha}"'})
    return _book_call('books.blob', read)


@router.put('/books/{book_id}/position')
def books_position(book_id: str, body: dict = Body(...)):
    return _book_call('books.position', lambda: _books().save_position(book_id, body.get('spineIdx'), body.get('offset'), body.get('atEnd', False)))


@router.post('/books/{book_id}/opened')
def books_opened(book_id: str):
    return _book_call('books.opened', lambda: _books().opened(book_id))


@router.get('/books/{book_id}/highlights')
def books_highlights(book_id: str, spine: Optional[str] = None):
    def read():
        idx = _index(spine) if spine is not None else None
        if spine is not None and idx is None:
            raise bs.Problem('invalid_input', 'Unknown chapter.')
        return _books().highlights(book_id, idx)
    return _book_call('books.highlights.list', read)


@router.post('/books/{book_id}/highlights')
def books_highlight_create(book_id: str, body: dict = Body(...)):
    return _book_call('books.highlights.create', lambda: _books().create_highlight(book_id, body), body.get('operationId'))


@router.put('/books/{book_id}/highlights/{highlight_id}')
def books_highlight_update(book_id: str, highlight_id: str, body: dict = Body(...)):
    return _book_call('books.highlights.update', lambda: _books().update_highlight(book_id, highlight_id, body))


@router.delete('/books/{book_id}/highlights/{highlight_id}')
def books_highlight_delete(book_id: str, highlight_id: str):
    return _book_call('books.highlights.delete', lambda: _books().delete_highlight(book_id, highlight_id))


@router.post('/books/{book_id}/highlights/{highlight_id}/restore')
def books_highlight_restore(book_id: str, highlight_id: str):
    return _book_call('books.highlights.restore', lambda: _books().restore_highlight(book_id, highlight_id))


# Questions about a passage (CONTRACT 7.9). One log line each, as everywhere: codes and sizes, never a question,
# an answer or the passage.
@router.get('/books/{book_id}/asks')
def books_asks(book_id: str, highlight: Optional[str] = None):
    return _book_call('books.asks.list', lambda: _books().asks(book_id, highlight or None))


@router.post('/books/{book_id}/asks')
def books_ask_create(book_id: str, body: dict = Body(...)):
    return _book_call('books.asks.create', lambda: _books().create_ask(book_id, body), body.get('operationId'))


@router.put('/books/{book_id}/asks/{ask_id}')
def books_ask_update(book_id: str, ask_id: str, body: dict = Body(...)):
    return _book_call('books.asks.update', lambda: _books().update_ask(book_id, ask_id, body))


@router.post('/books/{book_id}/trash')
def books_trash(book_id: str):
    return _book_call('books.trash', lambda: _books().trash(book_id))


@router.post('/books/{book_id}/restore')
def books_restore(book_id: str):
    return _book_call('books.restore', lambda: _books().restore(book_id))


@router.delete('/books/{book_id}')
def books_delete(book_id: str):
    return _book_call('books.delete', lambda: _books().delete(book_id))


# --- Artifacts: unified Spaces, Folders, Pages, Canvas, Books and Files --------------------------------------------
_FOLDER_ID = re.compile(r'(sp|fd)_[0-9a-f]{32}', re.ASCII)
_DRIVE_KINDS = frozenset({'all', 'page', 'canvas', 'html', 'doc', 'slides', 'sheet', 'book', 'file'})
_DRIVE_VIEWS = frozenset({'all', 'recent', 'starred', 'trash'})
_DRIVE_SORTS = frozenset({'modified', 'created', 'opened', 'name', 'kind', 'type'})
CONTEXT_LIMIT_BYTES = 16 * 1024
_FILE_CONTENT_HEADERS = {
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
}


def _drive():
    home = _home()
    key = 'drive:' + str(home.resolve())
    with _lock:
        if key not in _stores:
            _stores[key] = ds.DriveStore(home / 'workbench' / 'drive.sqlite3', home / 'workbench' / 'files')
        return _stores[key]


def _sites():
    home = _home()
    key = 'sites:' + str(home.resolve())
    with _lock:
        if key not in _stores:
            _stores[key] = ss.Sites(home, df, ds.Problem)
        return _stores[key]


def _videos():
    if not _is_default_profile(_home()):
        raise ds.Problem('unavailable', "Films aren't available on this connection.")
    return vs.Videos(_home(), _drive(), ds.Problem)


def _drive_call(route: str, fn, operation: Any = None):
    return _call(route, fn, operation, what='Artifacts')


def _require_active_folder(folder_id: Any) -> dict:
    if not isinstance(folder_id, str) or not _FOLDER_ID.fullmatch(folder_id):
        raise ds.Problem('invalid_input', 'Choose a Space or folder.')
    node = _store().node(folder_id, with_body=False)
    if node.get('trashed') or node.get('kind') not in ('space', 'folder'):
        raise ds.Problem('unavailable', 'That folder is unavailable.')
    return node


def _pages_snapshot() -> tuple[list[dict], list[dict]]:
    """Read active folders/spaces (tree-ordered) and active pages without modifying pages.sqlite3."""
    store = _store()
    if not store.readable:
        return [], []
    with store._connect() as db:
        live_cte = '''WITH RECURSIVE dead(id) AS (
            SELECT node_id FROM trash_events WHERE restored_at IS NULL
            UNION SELECT n.id FROM nodes n JOIN dead ON n.parent_id=dead.id)'''
        folder_rows = db.execute(
            live_cte + '''
            SELECT n.id, n.kind, n.parent_id, n.title, n.description, n.sort_key, n.created_at, n.modified_at
            FROM nodes n
            WHERE n.kind IN ('space', 'folder') AND n.id NOT IN (SELECT id FROM dead)
            ORDER BY n.sort_key, n.id'''
        ).fetchall()
        page_rows = db.execute(
            live_cte + '''
            SELECT n.id, n.parent_id, n.title, n.created_at, n.modified_at, n.head_revision_id,
                   v.pinned, v.pin_order, v.last_opened_at
            FROM nodes n LEFT JOIN view_state v ON v.node_id=n.id
            WHERE n.kind='page' AND n.id NOT IN (SELECT id FROM dead)
            ORDER BY n.modified_at DESC, n.id'''
        ).fetchall()
    by_parent: dict[Optional[str], list[dict]] = {}
    for r in folder_rows:
        entry = {
            'id': r['id'],
            'kind': r['kind'],
            'parentId': r['parent_id'],
            'title': r['title'],
            'description': r['description'] if r['kind'] == 'space' else '',
            'sortKey': r['sort_key'],
            'createdAt': r['created_at'],
            'modifiedAt': r['modified_at'],
        }
        by_parent.setdefault(r['parent_id'], []).append(entry)
    ordered_folders: list[dict] = []

    def walk(parent: Optional[str]) -> None:
        for child in by_parent.get(parent, ()):
            ordered_folders.append(child)
            walk(child['id'])

    walk(None)
    pages = [
        {
            'id': r['id'],
            'parentId': r['parent_id'],
            'title': r['title'],
            'createdAt': r['created_at'],
            'modifiedAt': r['modified_at'],
            'head': r['head_revision_id'],
            'pinned': bool(r['pinned']),
            'pinOrder': r['pin_order'],
            'lastOpenedAt': r['last_opened_at'],
        }
        for r in page_rows
    ]
    return ordered_folders, pages


def _folder_descendants(folders: list[dict], root_id: str) -> set[str]:
    children_map: dict[Optional[str], list[str]] = {}
    for f in folders:
        children_map.setdefault(f['parentId'], []).append(f['id'])
    seen = {root_id}
    stack = [root_id]
    while stack:
        curr = stack.pop()
        for nxt in children_map.get(curr, ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


def _canvas_items_safe() -> list[dict]:
    canvas = _canvas()
    if 'canvas.exact-read.v1' not in canvas.abilities():
        return []
    try:
        return canvas.list()
    except ps.Problem:
        return []


def _books_items_safe(view: str = 'library') -> list[dict]:
    books = _books()
    if not books.readable or not books._present():
        return []
    try:
        return books.books(view)['items']
    except (bs.Problem, sqlite3.Error, OSError):
        return []


def _canvas_created(root: Optional[str], canvas_id: str) -> Optional[float]:
    """When a document's first version was written: the oldest file of its folder (author.py keeps one per version)."""
    if not root:
        return None
    try:
        with os.scandir(Path(root) / 'canvas-work' / canvas_id) as entries:
            return min((e.stat(follow_symlinks=False).st_mtime for e in entries if e.is_file(follow_symlinks=False)), default=None)
    except OSError:
        return None


def _publication_items_safe() -> tuple[list[dict], list[dict]]:
    """Read published artifacts from pm-artifact-catalogue's catalogue.json + library-state.json (read-only)."""
    active: list[dict] = []
    trashed: list[dict] = []
    try:
        raw_root = df.available_root()
        if not raw_root:
            return active, trashed
        root = Path(raw_root)
        cat_path = root / 'catalogue.json'
        if not cat_path.is_file():
            return active, trashed
        cat = json.loads(cat_path.read_text('utf-8'))
        entries = cat.get('entries') if isinstance(cat, dict) else None
        if not isinstance(entries, list):
            return active, trashed
        state_path = root / 'library-state.json'
        state = json.loads(state_path.read_text('utf-8')) if state_path.is_file() else {}
        starred_map = state.get('starred') if isinstance(state, dict) and isinstance(state.get('starred'), dict) else {}
        deleted_map = state.get('deleted') if isinstance(state, dict) and isinstance(state.get('deleted'), dict) else {}
        known_map = state.get('known') if isinstance(state, dict) and isinstance(state.get('known'), dict) else {}
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            eid = entry.get('id')
            title = entry.get('title') or eid
            if not isinstance(eid, str) or not eid:
                continue
            pub_file = root / 'publications' / f'{eid}.html'
            mtime = None
            try:
                if pub_file.is_file():
                    mtime = pub_file.stat().st_mtime
            except OSError:
                pass
            # When the library first saw it: a page that is published again keeps its first date.
            known_at = float(known_map[eid]) / 1000.0 if isinstance(known_map.get(eid), (int, float)) else None
            if mtime is None:
                mtime = known_at
            subtype = 'slides' if entry.get('kind') == 'slides' or re.search(r'-(?:slides?|deck)$', eid) else 'html'
            del_info = deleted_map.get(eid)
            if isinstance(del_info, dict):
                trashed_at = float(del_info['at']) / 1000.0 if isinstance(del_info.get('at'), (int, float)) else mtime
                trashed.append({
                    'kind': 'canvas',
                    'subtype': subtype,
                    'publication': True,
                    'id': eid,
                    'title': str(title),
                    'folderId': None,
                    'starred': False,
                    'pinnedContext': False,
                    'updatedAt': trashed_at,
                    'trashed': True,
                    'trashedAt': trashed_at,
                    'route': '/artifact-library',
                })
            else:
                active.append({
                    'id': eid,
                    'title': str(title),
                    'subtype': subtype,
                    'starred': bool(starred_map.get(eid, False)),
                    'createdAt': min(known_at, mtime) if known_at and mtime else known_at or mtime,
                    'updatedAt': mtime,
                })
    except Exception:
        return [], []
    return active, trashed


def _active_polymorphic_items(folders: list[dict], pages: list[dict]) -> list[dict]:
    """Assemble all active items across Pages, Canvas, Books, and Artifacts Files."""
    active_folder_ids = {f['id'] for f in folders}
    placements = _drive().all_placements()
    opens = _drive().all_opens()
    canvas_root = df.available_root()
    items: list[dict] = []

    for p in pages:
        pl = placements.get(('page', p['id']), {})
        fid = p['parentId'] if p['parentId'] in active_folder_ids else None
        items.append({
            'kind': 'page',
            'subtype': 'markdown',
            'id': p['id'],
            'title': p['title'],
            'folderId': fid,
            'starred': p['pinned'],
            'starOrder': p['pinOrder'],
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'head': p['head'],
            'createdAt': p['createdAt'],
            'updatedAt': p['modifiedAt'],
            'lastOpenedAt': p['lastOpenedAt'],
            'openedAt': p['lastOpenedAt'],
            'trashed': False,
            'route': f"/pages/{p['id']}",
        })

    seen_canvas_ids: set[str] = set()
    for c in _canvas_items_safe():
        seen_canvas_ids.add(c['id'])
        pl = placements.get(('canvas', c['id']), {})
        raw_fid = pl.get('folderId')
        fid = raw_fid if raw_fid in active_folder_ids else None
        items.append({
            'kind': 'canvas',
            'subtype': c.get('kind', 'html'),
            'id': c['id'],
            'title': c['title'],
            'folderId': fid,
            'starred': bool(pl.get('starred', False)),
            'starOrder': pl.get('starOrder'),
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'revision': c['latest'],
            'latest': c['latest'],
            'format': c.get('format', 'html'),
            'by': c.get('by', 'agent'),
            'createdAt': _canvas_created(canvas_root, c['id']) or c.get('modified'),
            'updatedAt': c.get('modified'),
            'openedAt': opens.get(('canvas', c['id'])),
            'trashed': False,
            'route': f"/canvas/{c['id']}",
        })

    pub_active, _ = _publication_items_safe()
    for pub in pub_active:
        if pub['id'] in seen_canvas_ids:
            continue
        pl = placements.get(('canvas', pub['id']), {})
        raw_fid = pl.get('folderId')
        fid = raw_fid if raw_fid in active_folder_ids else None
        starred = bool(pl['starred']) if 'starred' in pl else bool(pub.get('starred', False))
        items.append({
            'kind': 'canvas',
            'subtype': pub.get('subtype', 'html'),
            'publication': True,
            'id': pub['id'],
            'title': pub['title'],
            'folderId': fid,
            'starred': starred,
            'starOrder': pl.get('starOrder'),
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'format': 'html',
            'createdAt': pub.get('createdAt'),
            'updatedAt': pub.get('updatedAt'),
            'openedAt': opens.get(('canvas', pub['id'])),
            'trashed': False,
            'route': '/artifact-library',
        })

    for b in _books_items_safe('library'):
        pl = placements.get(('book', b['id']), {})
        raw_fid = pl.get('folderId')
        fid = raw_fid if raw_fid in active_folder_ids else None
        items.append({
            'kind': 'book',
            'subtype': 'epub',
            'id': b['id'],
            'title': b['title'],
            'folderId': fid,
            'starred': bool(pl.get('starred', False)),
            'starOrder': pl.get('starOrder'),
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'authors': b.get('authors', []),
            'progress': b.get('progress'),
            'coverBlob': b.get('coverBlob'),
            'highlightCount': b.get('highlightCount', 0),
            'noteCount': b.get('noteCount', 0),
            'importedAt': b.get('importedAt'),
            'createdAt': b.get('importedAt'),
            'openedAt': b.get('openedAt'),
            'updatedAt': b.get('importedAt'),
            'trashed': False,
            'route': f"/books/{b['id']}",
        })

    for fl in _drive().list_files(trashed=False):
        pl = placements.get(('file', fl['id']), {})
        raw_fid = fl.get('folderId')
        fid = raw_fid if raw_fid in active_folder_ids else None
        items.append({
            **fl,
            'folderId': fid,
            'starred': bool(pl.get('starred', False)),
            'starOrder': pl.get('starOrder'),
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'openedAt': opens.get(('file', fl['id'])),
        })

    return items


def _trashed_polymorphic_items() -> list[dict]:
    items: list[dict] = []
    store = _store()
    if store.readable:
        for row in store.trash_list():
            if row.get('kind') != 'page':
                continue
            items.append({
                'kind': 'page',
                'subtype': 'markdown',
                'id': row['id'],
                'title': row['title'],
                'folderId': row.get('originalParentId'),
                'starred': False,
                'pinnedContext': False,
                'head': row.get('head'),
                'createdAt': row.get('createdAt'),
                'updatedAt': row.get('trashedAt') or row.get('modifiedAt'),
                'trashed': True,
                'trashedAt': row.get('trashedAt'),
                'route': f"/pages/{row['id']}",
            })
    for b in _books_items_safe('trash'):
        items.append({
            'kind': 'book',
            'subtype': 'epub',
            'id': b['id'],
            'title': b['title'],
            'folderId': None,
            'starred': False,
            'pinnedContext': False,
            'authors': b.get('authors', []),
            'progress': b.get('progress'),
            'coverBlob': b.get('coverBlob'),
            'createdAt': b.get('importedAt'),
            'updatedAt': b.get('trashedAt') or b.get('importedAt'),
            'trashed': True,
            'trashedAt': b.get('trashedAt'),
            'route': f"/books/{b['id']}",
        })
    for fl in _drive().list_files(trashed=True):
        items.append({**fl, 'updatedAt': fl.get('trashedAt') or fl.get('updatedAt')})
    _, pub_trashed = _publication_items_safe()
    items.extend(pub_trashed)
    return items


def _book_context_packet(book_id: str) -> dict:
    books = _books()
    if not books.readable or not books._present():
        raise bs.Problem('unavailable', 'Unavailable.')
    detail = books.book(book_id)
    if detail.get('trashed'):
        raise bs.Problem('unavailable', 'Unavailable.')
    highlights = books.highlights(book_id).get('items', [])
    lines = [f"# Book: {detail['title']}"]
    authors = detail.get('authors') or []
    if authors:
        lines.append('Authors: ' + ', '.join(authors))
    if detail.get('language'):
        lines.append(f"Language: {detail['language']}")
    if detail.get('progress') is not None:
        lines.append(f"Reading progress: {round(detail['progress'] * 100)}%")
    toc = detail.get('toc') or []
    if toc:
        lines.append('\n## Table of Contents')
        for entry in toc[:60]:
            indent = '  ' * min(4, max(0, int(entry.get('depth') or 0)))
            lines.append(f"{indent}- {entry['label']}")
    if highlights:
        lines.append('\n## Highlights & Notes')
        for h in highlights[:80]:
            chapter = f" ({h['chapterTitle']})" if h.get('chapterTitle') else ''
            lines.append(f"- \"{h['quote']}\"{chapter}")
            if h.get('note'):
                lines.append(f"  Note: {h['note']}")
            for a in h.get('asks') or []:
                if a.get('status') == 'done' and a.get('answer'):
                    lines.append(f"  Q: {a['question']}")
                    lines.append(f"  A: {a['answer']}")
    text = ds._cap_utf8('\n'.join(lines), CONTEXT_LIMIT_BYTES)
    raw = text.encode('utf-8')
    return {
        'bookId': book_id,
        'title': detail['title'],
        'text': text,
        'digest': hashlib.sha256(raw).hexdigest(),
        'bytes': len(raw),
    }


def _drive_tree() -> dict:
    folders, pages = _pages_snapshot()
    items = _active_polymorphic_items(folders, pages)
    instructions_map = _drive().all_space_instructions()

    direct_counts: dict[str, int] = {}
    pinned_by_folder: dict[str, int] = {}
    for item in items:
        fid = item.get('folderId')
        if fid:
            direct_counts[fid] = direct_counts.get(fid, 0) + 1
            if item.get('pinnedContext'):
                pinned_by_folder[fid] = pinned_by_folder.get(fid, 0) + 1

    tree_folders = []
    for f in folders:
        fid = f['id']
        descendants = _folder_descendants(folders, fid)
        instr = (instructions_map.get(fid) or {}).get('instructions', '')
        tree_folders.append({
            'id': fid,
            'kind': f['kind'],
            'parentId': f['parentId'],
            'title': f['title'],
            'description': f.get('description', ''),
            'hasInstructions': bool(instr.strip()),
            'itemCount': direct_counts.get(fid, 0),
            'pinnedContextCount': sum(pinned_by_folder.get(d, 0) for d in descendants),
        })

    starred_items = [item for item in items if item.get('starred')]
    starred_items.sort(key=lambda x: (
        x.get('starOrder') is None,
        x.get('starOrder') if x.get('starOrder') is not None else 0,
        -(x.get('updatedAt') or 0),
        x['id'],
    ))
    starred = [
        {
            'kind': x['kind'],
            'id': x['id'],
            'title': x['title'],
            'folderId': x.get('folderId'),
            'route': x['route'],
            'updatedAt': x.get('updatedAt'),
            'subtype': x.get('subtype'),
        }
        for x in starred_items
    ]
    return {'folders': tree_folders, 'starred': starred}


def _drive_items(folder: Optional[str], kind: str, view: str, q: Optional[str], sort: str) -> dict:
    if kind not in _DRIVE_KINDS:
        raise ds.Problem('invalid_input', 'Unknown item filter.')
    if view not in _DRIVE_VIEWS:
        raise ds.Problem('invalid_input', 'Unknown view.')
    if sort not in _DRIVE_SORTS:
        raise ds.Problem('invalid_input', 'Unknown sort order.')
    q_clean = (q or '').strip()
    if len(q_clean) > 200:
        raise ds.Problem('invalid_input', 'Search query is too long.')

    folders, pages = _pages_snapshot()
    instructions_map = _drive().all_space_instructions()

    current_folder = None
    scope_folder_ids: Optional[set[str]] = None
    if folder is not None and folder != 'root':
        node = _require_active_folder(folder)
        scope_folder_ids = _folder_descendants(folders, folder)
        instr_row = instructions_map.get(folder) or {'instructions': '', 'updatedAt': None}
        current_folder = {
            'id': node['id'],
            'kind': node['kind'],
            'parentId': node.get('parentId'),
            'title': node['title'],
            'description': node.get('description', ''),
            'breadcrumb': node.get('breadcrumb', []),
            'instructions': instr_row['instructions'],
            'instructionsUpdatedAt': instr_row['updatedAt'],
            'pinnedContextItems': [],
        }

    if view == 'trash':
        items = _trashed_polymorphic_items()
        child_folders: list[dict] = []
    else:
        all_active = _active_polymorphic_items(folders, pages)
        if current_folder is not None and scope_folder_ids is not None:
            current_folder['pinnedContextItems'] = [
                {
                    'kind': x['kind'],
                    'id': x['id'],
                    'title': x['title'],
                    'subtype': x.get('subtype'),
                    'folderId': x.get('folderId'),
                    'route': x['route'],
                }
                for x in all_active
                if x.get('pinnedContext') and x.get('folderId') in scope_folder_ids
            ]

        items = list(all_active)
        if folder == 'root':
            items = [x for x in items if x.get('folderId') is None]
        elif folder is not None and scope_folder_ids is not None:
            if q_clean:
                items = [x for x in items if x.get('folderId') in scope_folder_ids]
            else:
                items = [x for x in items if x.get('folderId') == folder]

        if view == 'starred':
            items = [x for x in items if x.get('starred')]

        # Child folders for the current folder view.
        direct_counts: dict[str, int] = {}
        for x in all_active:
            fid = x.get('folderId')
            if fid:
                direct_counts[fid] = direct_counts.get(fid, 0) + 1
        target_parent = None if folder in (None, 'root') else folder
        if view in ('all', 'recent') and not q_clean:
            child_folders = [
                {
                    'id': f['id'],
                    'kind': f['kind'],
                    'parentId': f['parentId'],
                    'title': f['title'],
                    'description': f.get('description', ''),
                    'hasInstructions': bool((instructions_map.get(f['id']) or {}).get('instructions', '').strip()),
                    'itemCount': direct_counts.get(f['id'], 0),
                }
                for f in folders
                if f['parentId'] == target_parent
            ]
        else:
            child_folders = []

    if q_clean:
        needle = q_clean.casefold()
        excerpts: dict[tuple[str, str], str] = {}
        matched_ids: set[tuple[str, str]] = set()
        if view == 'trash':
            for x in items:
                if needle in (x.get('title') or '').casefold() or needle in (x.get('filename') or '').casefold():
                    matched_ids.add((x['kind'], x['id']))
        else:
            # Pages FTS
            store = _store()
            if store.readable:
                try:
                    page_hits = store.search(q_clean, space_id=folder if folder not in (None, 'root') else None, limit=100)
                    for h in page_hits.get('items', []):
                        matched_ids.add(('page', h['id']))
                        if h.get('excerpt'):
                            excerpts[('page', h['id'])] = h['excerpt']
                except ps.Problem:
                    pass
            # Artifacts FTS + filename/title
            file_hits = _drive().search_files(q_clean, limit=100)
            for fid, excerpt in file_hits.items():
                matched_ids.add(('file', fid))
                if excerpt:
                    excerpts[('file', fid)] = excerpt
            # Books FTS + title/author
            books = _books()
            if books.readable and books._present():
                if len(q_clean) >= 2:
                    try:
                        b_hits = books.search(q_clean, limit=50)
                        for g in b_hits.get('groups', []):
                            bid = g['book']['id']
                            matched_ids.add(('book', bid))
                            if g.get('hits'):
                                excerpts[('book', bid)] = g['hits'][0].get('excerpt', '')
                    except bs.Problem:
                        pass
                else:
                    for x in items:
                        if x['kind'] == 'book':
                            if needle in (x.get('title') or '').casefold() or any(needle in a.casefold() for a in x.get('authors') or []):
                                matched_ids.add(('book', x['id']))
            # Canvas titles / IDs + page/book title substring fallback
            for x in items:
                if x['kind'] == 'canvas' and (needle in (x.get('title') or '').casefold() or needle in x['id'].casefold()):
                    matched_ids.add(('canvas', x['id']))
                elif x['kind'] == 'page' and needle in (x.get('title') or '').casefold():
                    matched_ids.add(('page', x['id']))

        filtered = []
        for x in items:
            key = (x['kind'], x['id'])
            if key in matched_ids:
                row = dict(x)
                if key in excerpts:
                    row['excerpt'] = excerpts[key]
                filtered.append(row)
        items = filtered

    counts = {'all': len(items), 'page': 0, 'canvas': 0, 'html': 0, 'slides': 0, 'sheet': 0, 'book': 0, 'file': 0}
    for x in items:
        if x['kind'] in counts:
            counts[x['kind']] += 1
        if x['kind'] == 'canvas':
            sub = x.get('subtype') or 'html'
            if sub in ('html', 'slides', 'sheet'):
                counts[sub] += 1
            else:
                counts['html'] += 1

    if kind in ('page', 'canvas', 'book', 'file'):
        items = [x for x in items if x['kind'] == kind]
    elif kind in ('html', 'doc', 'slides', 'sheet'):
        items = [x for x in items if x['kind'] == 'canvas' and x.get('subtype') == kind]

    if sort == 'name':
        items.sort(key=lambda x: ((x.get('title') or '').casefold(), x['id']))
    elif sort in ('kind', 'type'):
        items.sort(key=lambda x: (x['kind'], x.get('subtype') or '', (x.get('title') or '').casefold(), x['id']))
    else:
        # The newest first. What was never opened follows what was, the last changed first.
        if sort == 'opened':
            items.sort(key=lambda x: (-(x.get('openedAt') or 0), -(x.get('updatedAt') or 0), x['id']))
        elif sort == 'created':
            items.sort(key=lambda x: (-(x.get('createdAt') or 0), (x.get('title') or '').casefold(), x['id']))
        elif view == 'recent':
            items.sort(key=lambda x: (-max(x.get('openedAt') or 0, x.get('updatedAt') or 0), x['id']))
        else:
            items.sort(key=lambda x: (-(x.get('updatedAt') or 0), (x.get('title') or '').casefold(), x['id']))

    for x in items:
        x.pop('starOrder', None)

    return {'items': items, 'folders': child_folders, 'folder': current_folder, 'counts': counts}


def _compile_space_context(node_id: str) -> dict:
    node = _require_active_folder(node_id)
    folders, pages = _pages_snapshot()
    scope_ids = _folder_descendants(folders, node_id)
    all_active = _active_polymorphic_items(folders, pages)
    instr_row = _drive().get_space_instructions(node_id)
    instructions = instr_row['instructions']

    pinned = [x for x in all_active if x.get('pinnedContext') and x.get('folderId') in scope_ids]
    pinned.sort(key=lambda x: (x['kind'], (x.get('title') or '').casefold(), x['id']))

    header_parts = [f"# Space: {node['title']}"]
    if node.get('description'):
        header_parts.append(node['description'])
    if instructions.strip():
        header_parts.append(f"\n## Instructions\n{instructions.strip()}")
    compiled = ds._cap_utf8('\n'.join(header_parts), CONTEXT_LIMIT_BYTES)
    remaining = CONTEXT_LIMIT_BYTES - len(compiled.encode('utf-8'))

    pinned_meta: list[dict] = []
    per_item_cap = max(512, (remaining // max(1, len(pinned))) - 64) if pinned else 0

    for item in pinned:
        kind, item_id, title = item['kind'], item['id'], item['title']
        body_text = ''
        ref = ''
        try:
            if kind == 'page':
                rev = _store().context_revision(item_id, item['head'])
                body_text = rev.get('markdown', '')
                ref = f"@work:page:{item_id}:{item['head']}"
            elif kind == 'canvas':
                rev = _canvas().read(item_id, 'head', with_bytes=True)
                body_text = rev.get('text', '')
                ref = f"@work:canvas:{item_id}:v{rev['revision']}"
            elif kind == 'file':
                rev = _drive().context_file_revision(item_id, 'head')
                body_text = rev.get('text', '')
                ref = f"@work:file:{item_id}:v{rev['version']}"
            elif kind == 'book':
                pkt = _book_context_packet(item_id)
                body_text = pkt['text']
                ref = f"@work:book:{item_id}:v1"
        except (ps.Problem, bs.Problem, ds.Problem):
            body_text = ''

        included_bytes = 0
        if remaining > 64:
            label = {'page': 'Page', 'canvas': 'Document', 'file': 'File', 'book': 'Book'}[kind]
            prefix = f"\n\n## {label}: {title}\n"
            prefix_bytes = len(prefix.encode('utf-8'))
            budget = min(per_item_cap, remaining - prefix_bytes)
            if budget > 0:
                snippet = ds._cap_utf8(body_text.strip(), budget) if body_text.strip() else '(no text preview)'
                section = prefix + snippet
                sec_bytes = len(section.encode('utf-8'))
                if sec_bytes <= remaining:
                    compiled += section
                    remaining -= sec_bytes
                    included_bytes = sec_bytes

        pinned_meta.append({
            'kind': kind,
            'id': item_id,
            'title': title,
            'subtype': item.get('subtype'),
            'folderId': item.get('folderId'),
            'ref': ref,
            'includedBytes': included_bytes,
        })

    compiled = ds._cap_utf8(compiled, CONTEXT_LIMIT_BYTES)
    raw = compiled.encode('utf-8')
    return {
        'nodeId': node_id,
        'title': node['title'],
        'instructions': instructions,
        'pinnedItems': pinned_meta,
        'compiledText': compiled,
        'digest': hashlib.sha256(raw).hexdigest(),
        'bytes': len(raw),
    }


def _verify_drive_target(kind: str, target_id: str) -> None:
    if kind == 'page':
        node = _store().node(target_id, with_body=False)
        if node.get('kind') != 'page' or node.get('trashed'):
            raise ds.Problem('unavailable', 'Unavailable.')
    elif kind == 'canvas':
        pub_active, _ = _publication_items_safe()
        if not any(p['id'] == target_id for p in pub_active):
            _canvas().read(target_id, 'head')
    elif kind == 'book':
        detail = _books().book(target_id)
        if detail.get('trashed'):
            raise ds.Problem('unavailable', 'Unavailable.')
    elif kind == 'file':
        _drive().require_file(target_id, allow_trashed=False)
    else:
        raise ds.Problem('invalid_input', 'Unknown item kind.')


@router.get('/drive/capabilities')
def drive_capabilities():
    return _drive_call('drive.capabilities', _drive_capabilities)


@router.get('/drive/tree')
def drive_tree():
    return _drive_call('drive.tree', _drive_tree)


@router.get('/drive/items')
def drive_items(folder: Optional[str] = None, kind: str = 'all', view: str = 'all',
                q: Optional[str] = None, sort: str = 'modified'):
    return _drive_call('drive.items', lambda: _drive_items(folder or None, kind, view, q, sort))


@router.post('/drive/place')
def drive_place(body: dict = Body(...)):
    def run():
        kind, item_id = body.get('kind'), body.get('id')
        folder_id = body.get('folderId') or None
        if kind not in ds.PLACEMENT_KINDS:
            raise ds.Problem('invalid_input', 'Unknown item kind.')
        if not isinstance(item_id, str) or not item_id:
            raise ds.Problem('invalid_input', 'An item ID is required.')
        if kind == 'page':
            op = body.get('operationId') or ('op-drv-' + uuid.uuid4().hex[:24])
            res = _store().move(op, item_id, folder_id)
            return {'kind': 'page', 'id': item_id, 'folderId': folder_id, 'treeEpoch': res['treeEpoch'], 'operationId': op}
        if folder_id is not None:
            _require_active_folder(folder_id)
        _verify_drive_target(kind, item_id)
        return _drive().set_placement(kind, item_id, folder_id)
    return _drive_call('drive.place', run, body.get('operationId'))


@router.post('/drive/star')
def drive_star(body: dict = Body(...)):
    def run():
        kind, item_id = body.get('kind'), body.get('id')
        starred = bool(body.get('starred'))
        if kind not in ds.PLACEMENT_KINDS:
            raise ds.Problem('invalid_input', 'Unknown item kind.')
        if not isinstance(item_id, str) or not item_id:
            raise ds.Problem('invalid_input', 'An item ID is required.')
        if kind == 'page':
            _store().set_pinned(item_id, starred)
            return {'kind': 'page', 'id': item_id, 'starred': starred}
        _verify_drive_target(kind, item_id)
        return _drive().set_starred(kind, item_id, starred)
    return _drive_call('drive.star', run)


@router.post('/drive/opened')
def drive_opened(body: dict = Body(...)):
    def run():
        kind, item_id = body.get('kind'), body.get('id')
        if kind not in ds.OPEN_KINDS:
            raise ds.Problem('invalid_input', 'Unknown item kind.')
        if not isinstance(item_id, str) or not item_id:
            raise ds.Problem('invalid_input', 'An item ID is required.')
        _verify_drive_target(kind, item_id)
        return _drive().record_open(kind, item_id)
    return _drive_call('drive.opened', run)


@router.post('/drive/context-pin')
def drive_context_pin(body: dict = Body(...)):
    def run():
        kind, item_id = body.get('kind'), body.get('id')
        pinned = bool(body.get('pinned'))
        if kind not in ds.PLACEMENT_KINDS:
            raise ds.Problem('invalid_input', 'Unknown item kind.')
        if not isinstance(item_id, str) or not item_id:
            raise ds.Problem('invalid_input', 'An item ID is required.')
        _verify_drive_target(kind, item_id)
        return _drive().set_pinned_context(kind, item_id, pinned)
    return _drive_call('drive.context_pin', run)


@router.get('/drive/spaces/{node_id}/instructions')
def drive_space_instructions_get(node_id: str):
    def run():
        _require_active_folder(node_id)
        return _drive().get_space_instructions(node_id)
    return _drive_call('drive.space.instructions.get', run)


@router.put('/drive/spaces/{node_id}/instructions')
def drive_space_instructions_put(node_id: str, body: dict = Body(...)):
    def run():
        _require_active_folder(node_id)
        return _drive().set_space_instructions(node_id, body.get('instructions'))
    return _drive_call('drive.space.instructions.put', run)


@router.get('/drive/spaces/{node_id}/context')
def drive_space_context(node_id: str):
    return _drive_call('drive.space.context', lambda: _compile_space_context(node_id))


@router.post('/drive/files/upload')
def drive_files_upload(body: dict = Body(...)):
    def run():
        raw_b64 = body.get('contentBase64')
        if not isinstance(raw_b64, str):
            raise ds.Problem('invalid_input', 'File content as base64 is required.')
        max_b64 = (ds.MAX_FILE_BYTES * 4 // 3) + 64
        if len(raw_b64) > max_b64:
            raise ds.Problem('size_limit', f'Files can be at most {ds.MAX_FILE_BYTES // (1024 * 1024)} MiB.', limit=ds.MAX_FILE_BYTES)
        try:
            data = base64.b64decode(raw_b64, validate=True)
        except ValueError:
            raise ds.Problem('invalid_input', 'File content is not valid base64.')
        if len(data) > ds.MAX_FILE_BYTES:
            raise ds.Problem('size_limit', f'Files can be at most {ds.MAX_FILE_BYTES // (1024 * 1024)} MiB.', limit=ds.MAX_FILE_BYTES)
        folder_id = body.get('folderId') or None
        if folder_id is not None:
            _require_active_folder(folder_id)
        return _drive().upload_file(body.get('filename'), data, title=body.get('title'), mime=body.get('mime'), folder_id=folder_id)
    return _drive_call('drive.files.upload', run, body.get('operationId'))


@router.get('/drive/files/{file_id}')
def drive_files_read(file_id: str):
    return _drive_call('drive.files.read', lambda: _drive().get_file(file_id))


@router.get('/drive/files/{file_id}/content')
def drive_files_content(file_id: str, as_: Optional[str] = Query(None, alias='as')):
    def run():
        if as_ not in (None, 'json'):
            raise ds.Problem('invalid_input', 'Unknown format.')
        data, mime, filename, sha = _drive().get_file_content(file_id)
        if as_ == 'json':
            return {'fileId': file_id, 'filename': filename, 'mime': mime, 'sha256': sha, 'bytes': len(data),
                    'data': base64.b64encode(data).decode('ascii')}
        return Response(content=data, media_type=mime, headers={**_FILE_CONTENT_HEADERS, 'ETag': f'"{sha}"'})
    return _drive_call('drive.files.content', run)


@router.get('/drive/files/{file_id}/revisions')
def drive_files_revisions(file_id: str):
    return _drive_call('drive.files.revisions', lambda: _drive().list_file_revisions(file_id))


@router.get('/drive/files/{file_id}/revisions/{version}')
def drive_files_revision(file_id: str, version: str):
    return _drive_call('drive.files.revision', lambda: _drive().get_file_revision(file_id, version))


@router.put('/drive/files/{file_id}')
def drive_files_commit(file_id: str, body: dict = Body(...)):
    return _drive_call('drive.files.commit', lambda: _drive().commit_file(
        file_id,
        body.get('expectedVersion'),
        body.get('text'),
        title=body.get('title'),
        reason=body.get('reason', 'edit'),
        provenance=body.get('provenance'),
    ), body.get('operationId'))


@router.post('/drive/files/{file_id}/restore')
def drive_files_restore(file_id: str, body: Optional[dict] = Body(default=None)):
    payload = body if isinstance(body, dict) else {}
    return _drive_call('drive.files.restore', lambda: _drive().restore_file(
        file_id,
        version=payload.get('version'),
        from_trash=bool(payload.get('fromTrash')),
        expected_version=payload.get('expectedVersion'),
    ), payload.get('operationId'))


@router.post('/drive/files/{file_id}/trash')
def drive_files_trash(file_id: str):
    return _drive_call('drive.files.trash', lambda: _drive().trash_file(file_id))


@router.delete('/drive/files/{file_id}')
def drive_files_delete(file_id: str):
    def run():
        out = _drive().delete_file(file_id)
        vs.Videos(_home(), _drive(), ds.Problem).forget(file_id)
        return out
    return _drive_call('drive.files.delete', run)


# --- Films (CONTRACT.md section 11) --------------------------------------------------------------------------------------
@router.get('/drive/files/{file_id}/video')
def drive_video(file_id: str, version: Optional[str] = None):
    return _drive_call('drive.video', lambda: _videos().describe(file_id, version))


@router.get('/drive/files/{file_id}/video/render')
def drive_video_render(file_id: str):
    return _drive_call('drive.video.render', lambda: _videos().render(file_id))


@router.get('/drive/files/{file_id}/video/frame')
def drive_video_frame(file_id: str, name: Optional[str] = None):
    return _drive_call('drive.video.frame', lambda: _videos().frame(file_id, name))


@router.post('/drive/videos/add')
def drive_video_add(body: dict = Body(...)):
    """A film dropped on Artifacts, by its place on this Mac: too long to be sent as text."""
    def run():
        path, folder_id = body.get('path'), body.get('folderId') or None
        if not isinstance(path, str) or not os.path.isabs(path):
            raise ds.Problem('invalid_input', 'The full path of a film is required.')
        if folder_id is not None:
            _require_active_folder(folder_id)
        return _videos().add(path, title=body.get('title'), folder_id=folder_id)
    return _drive_call('drive.video.add', run, body.get('operationId'))


# --- Folder sites (CONTRACT.md section 10): the files and the saved state of the site an Artifacts page belongs to ----------
def _site_call(route: str, file_id: str, fn):
    def run():
        if not _is_default_profile(_home()):
            raise ds.Problem('unavailable', "Sites aren't available on this connection.")
        _drive().require_file(file_id, allow_trashed=False)
        return fn(_sites())
    return _drive_call(route, run)


@router.get('/drive/files/{file_id}/site')
def drive_site(file_id: str):
    return _site_call('drive.site', file_id, lambda sites: sites.describe(file_id))


@router.post('/drive/files/{file_id}/site/read')
def drive_site_read(file_id: str, body: dict = Body(...)):
    draft = body.get('draft') is True
    return _site_call('drive.site.read', file_id, lambda sites: sites.read(file_id, body.get('path'), _drive().require_file(file_id)['headVersion'] if draft else None))


# What Hermes is changing, for a page that is open (sites_store.py): which release is published, and whether the draft differs.
@router.get('/drive/files/{file_id}/site/draft')
def drive_site_draft(file_id: str):
    def run(sites):
        page = _drive().get_file(file_id)
        return sites.draft(file_id, page['file']['headVersion'], page['text'])
    return _site_call('drive.site.draft', file_id, run)


@router.get('/drive/files/{file_id}/site/state')
def drive_site_state(file_id: str):
    return _site_call('drive.site.state', file_id, lambda sites: sites.state(file_id))


@router.put('/drive/files/{file_id}/site/state')
def drive_site_save(file_id: str, body: dict = Body(...)):
    return _site_call('drive.site.save', file_id, lambda sites: sites.save(file_id, body.get('baseRev'), body.get('data')))


# Data of the owner's accounts, for a site that was allowed to read it (sites_live.py).
def _live_call(route: str, file_id: str, fn):
    def run(sites):
        hit = sites.find(file_id)
        key = 'sites-live:' + str(_home().resolve())
        with _lock:
            live = _stores.get(key) or _stores.setdefault(key, sl.Live(_home()))
        try:
            return fn(live, hit[1] if hit else None)
        except sl.Refused as no:
            raise ds.Problem(no.code, no.message)
    return _site_call(route, file_id, run)


@router.get('/drive/files/{file_id}/site/live')
def drive_site_live(file_id: str):
    return _live_call('drive.site.live', file_id, lambda live, manifest: live.describe(file_id, manifest))


@router.put('/drive/files/{file_id}/site/live')
def drive_site_live_decide(file_id: str, body: dict = Body(...)):
    return _live_call('drive.site.live.decide', file_id, lambda live, manifest: live.decide(file_id, manifest, body.get('hash'), body.get('allow')))


@router.post('/drive/files/{file_id}/site/live/read')
def drive_site_live_read(file_id: str, body: dict = Body(...)):
    return _live_call('drive.site.live.read', file_id, lambda live, manifest: live.read(file_id, manifest, body.get('key')))


@router.get('/context/files/{file_id}/revisions/{version}')
def context_file(file_id: str, version: str):
    return _drive_call('context.file', lambda: _drive().context_file_revision(file_id, version))


@router.get('/context/books/{book_id}')
def context_book(book_id: str):
    return _book_call('context.book', lambda: _book_context_packet(book_id))
