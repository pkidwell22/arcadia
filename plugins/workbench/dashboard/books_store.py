"""Books: DRM-free EPUB files imported into Spaces, in their own SQLite file.

`books.sqlite3` sits beside `pages.sqlite3` in the profile's workbench folder and shares nothing with it:
this module never opens the Pages store and the Pages store never opens this one. Book files (the EPUB
itself, images, cover thumbnails) are content-addressed under `<books folder>/blobs/<sha[:2]>/<sha>`.
The database is created on the first successful import, so a profile that never imports a book gets no
new file. Schema versioning, the backup before a schema step and the journal-mode rule follow
`pages_store.py`.

Atomicity: blob files are written temp -> fsync -> rename before the rows; all rows for one book are one
transaction. A failed import removes the files it created. A file left behind by a crash between those
steps is unreferenced and harmless, and `gc()` removes it.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import sqlite3
import sys
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Optional

_HERE = Path(__file__).resolve().parent


def _load_epub():
    name = 'hermes_workbench_epub'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, _HERE / 'epub.py')
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


epub = _load_epub()

SCHEMA = 3
_BOOK = re.compile(r'bk_[0-9a-f]{32}', re.ASCII)
_ASK = re.compile(r'ak_[0-9a-f]{32}', re.ASCII)
_SHA = re.compile(r'[0-9a-f]{64}', re.ASCII)
_HIGHLIGHT = re.compile(r'hl_[0-9a-f]{32}', re.ASCII)
SERVED_ROLES = ('image', 'thumb')        # the EPUB file itself is kept, never served by the read routes
GC_GRACE = 3600.0                        # an unreferenced file younger than this may belong to an import in flight
MAX_SEARCH = 50                          # results in one page of a search
SEARCH_CAP = 500                         # results a search pages through at most
SEARCH_HITS = 3                          # passages shown per book in a library search
HIGHLIGHT_LIMIT = 10_000                 # code points in one highlight
NOTE_LIMIT = 4_000                       # code points in one note
CONTEXT = 64                             # code points of prefix and suffix kept with a highlight
STYLES = ('mark',)
COLORS = ('amber', 'green', 'blue', 'rose')   # a highlight's tint (schema 3); the first is the default and every older row's
QUESTION_LIMIT = 4_000                   # code points in one question about a passage
ANSWER_LIMIT = 32_000                    # code points in one saved answer
ERROR_LIMIT = 300                        # code points in the plain sentence saved with a failed answer
MODEL_LIMIT = 200                        # code points in the model name saved with an answer
SENT_BYTES = 4096                        # the JSON record of what was sent (sizes and offsets, never text)
ASK_STATES = ('pending', 'done', 'failed', 'stopped')
_OPEN, _CLOSE = '\x02', '\x03'           # match markers in snippets; the import removes these characters from book text
_NOTE_CONTROL = re.compile('[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')


class Problem(Exception):
    def __init__(self, code: str, message: str, **extra: Any):
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra

    def body(self) -> dict:
        return {'code': self.code, 'safeMessage': self.message, **self.extra}


def _int(value: Any, low: int, high: int) -> Optional[int]:
    """An int (never a bool or a float) within [low, high], else None."""
    return value if type(value) is int and low <= value <= high else None


def _fold(text: str) -> str:
    """Case and accents folded, for matching titles and authors the way the full-text index matches words."""
    import unicodedata
    return ''.join(ch for ch in unicodedata.normalize('NFKD', text.casefold()) if not unicodedata.combining(ch))


def _marked(text: str) -> tuple:
    """(clean text, [[start, end], ...] in code points) from a snippet or highlight() carrying the match markers."""
    out, marks, start = [], [], None
    for ch in text or '':
        if ch == _OPEN:
            start = len(out)
        elif ch == _CLOSE:
            if start is not None and len(out) > start:
                marks.append([start, len(out)])
            start = None
        else:
            out.append(ch)
    return ''.join(out), marks


def _clip(text: str, marks: list, limit: int = 300) -> tuple:
    if len(text) <= limit:
        return text, marks
    return text[:limit - 1] + '…', [[a, min(b, limit - 1)] for a, b in marks if a < limit - 1]


def _clean_text(value: Any, limit: int, what: str) -> Optional[str]:
    """Text as stored: CRLF as LF, control characters other than tab and newline removed, at most `limit` code
    points. Blank means none."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise Problem('invalid_input', f'{what} is text.')
    text = _NOTE_CONTROL.sub('', value.replace('\r\n', '\n').replace('\r', '\n'))
    if len(text) > limit:
        raise Problem('invalid_input', f'{what} can be at most {limit:,} characters.', limit=limit)
    return text if text.strip() else None


def _color(value: Any) -> str:
    """A highlight colour: one of COLORS, else the request is refused (never stored as something else)."""
    if not isinstance(value, str) or value not in COLORS:
        raise Problem('invalid_input', 'That highlight colour isn\'t one of amber, green, blue or rose.')
    return value


def _clean_note(value: Any) -> Optional[str]:
    """A note as stored: text only, at most NOTE_LIMIT code points. Empty means no note."""
    return _clean_text(value, NOTE_LIMIT, 'A note')


def _clean_sent(value: Any) -> Optional[str]:
    """The record of what was sent with a question, as JSON: an object of numbers, booleans, short codes and objects
    of those (one level), at most SENT_BYTES. It says how much of what went (offsets, sizes, counts), never the text."""
    if value is None:
        return None
    scalar = lambda v: v is None or isinstance(v, bool) or (type(v) in (int, float) and abs(v) < 2 ** 53) or (isinstance(v, str) and len(v) <= 64)
    ok = isinstance(value, dict) and all(isinstance(k, str) and len(k) <= 40 and (scalar(v) or (isinstance(v, dict) and all(
        isinstance(k2, str) and len(k2) <= 40 and scalar(v2) for k2, v2 in v.items()))) for k, v in value.items())
    text = json.dumps(value, separators=(',', ':'), sort_keys=True) if ok else ''
    if not ok or len(text.encode('utf-8')) > SENT_BYTES:
        raise Problem('invalid_input', "The record of what was sent isn't valid.")
    return text


def reanchor(text: str, quote: str, prefix: str, suffix: str, start: int) -> Optional[tuple]:
    """Where `quote` is in `text` now: (start, end) of the occurrence whose surroundings best match the stored
    prefix and suffix (ties go to the one nearest the old start), or None when the exact quote is not there."""
    if not quote:
        return None
    found, at = [], text.find(quote)
    while at >= 0 and len(found) < 1000:
        found.append(at)
        at = text.find(quote, at + 1)
    if not found:
        return None

    def score(at: int) -> tuple:
        before, after = text[max(0, at - len(prefix)):at], text[at + len(quote):at + len(quote) + len(suffix)]
        left = next((n for n in range(min(len(before), len(prefix))) if before[-1 - n] != prefix[-1 - n]), min(len(before), len(prefix)))
        right = next((n for n in range(min(len(after), len(suffix))) if after[n] != suffix[n]), min(len(after), len(suffix)))
        return (left + right, -abs(at - start))

    best = max(found, key=score)
    return best, best + len(quote)


def _connect_read_only(path: Path):
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(str(path))
    db = sqlite3.connect(f'{path.resolve().as_uri()}?mode=rw', uri=True, timeout=5)
    db.execute('PRAGMA query_only=ON')
    return db


def backup_file(source: Path, destination: Path) -> Path:
    """A consistent copy through SQLite's backup API. Never overwrites anything."""
    destination = Path(destination)
    if destination.exists():
        raise FileExistsError(str(destination))
    src = _connect_read_only(source)
    try:
        dst = sqlite3.connect(str(destination))
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    return destination


def _schema_v1(db):
    statements = '''
    CREATE TABLE books(
      id TEXT PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, opf_identifier TEXT, title TEXT NOT NULL, authors TEXT NOT NULL,
      language TEXT, direction TEXT NOT NULL CHECK(direction IN ('ltr','rtl')), cover_sha TEXT, epub_version TEXT,
      sanitizer INTEGER NOT NULL, text_chars INTEGER NOT NULL, warnings TEXT NOT NULL DEFAULT '[]',
      imported_at REAL NOT NULL, opened_at REAL, trashed_at REAL);
    CREATE INDEX books_identifier ON books(opf_identifier);
    CREATE INDEX books_imported ON books(trashed_at, imported_at);
    CREATE TABLE blobs(sha256 TEXT PRIMARY KEY, media_type TEXT NOT NULL, bytes INTEGER NOT NULL, path TEXT NOT NULL);
    CREATE TABLE book_blobs(
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, sha256 TEXT NOT NULL REFERENCES blobs(sha256),
      role TEXT NOT NULL CHECK(role IN ('epub','image','thumb')), PRIMARY KEY(book_id, sha256));
    CREATE INDEX book_blobs_sha ON book_blobs(sha256);
    CREATE TABLE spine(
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, idx INTEGER NOT NULL, href TEXT NOT NULL,
      linear INTEGER NOT NULL, title TEXT, start_char INTEGER NOT NULL, chars INTEGER NOT NULL, digest TEXT NOT NULL,
      tree BLOB, parts TEXT NOT NULL DEFAULT '[]', anchors TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(book_id, idx));
    CREATE INDEX spine_href ON spine(book_id, href);
    CREATE TABLE toc(
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, ord INTEGER NOT NULL, depth INTEGER NOT NULL,
      label TEXT NOT NULL, spine_idx INTEGER, block_idx INTEGER, PRIMARY KEY(book_id, ord));
    CREATE TABLE blocks(
      rowid INTEGER PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, spine_idx INTEGER NOT NULL,
      block_idx INTEGER NOT NULL, start INTEGER NOT NULL, text TEXT NOT NULL);
    CREATE UNIQUE INDEX blocks_place ON blocks(book_id, spine_idx, block_idx);
    CREATE TABLE positions(
      book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE, spine_idx INTEGER NOT NULL, "offset" INTEGER NOT NULL,
      fraction REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE TABLE highlights(
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, spine_href TEXT NOT NULL,
      start INTEGER NOT NULL, "end" INTEGER NOT NULL, quote TEXT NOT NULL, prefix TEXT NOT NULL DEFAULT '',
      suffix TEXT NOT NULL DEFAULT '', chapter_digest TEXT NOT NULL, style TEXT, note TEXT,
      anchor_state TEXT NOT NULL DEFAULT 'exact' CHECK(anchor_state IN ('exact','moved','orphaned')),
      created_at REAL NOT NULL, updated_at REAL NOT NULL, deleted_at REAL, CHECK("end" >= start));
    CREATE INDEX highlights_place ON highlights(book_id, spine_href, start);
    CREATE TABLE asks(
      id TEXT PRIMARY KEY, highlight_id TEXT NOT NULL REFERENCES highlights(id) ON DELETE CASCADE, question TEXT NOT NULL,
      answer TEXT, model TEXT, sent TEXT, created_at REAL NOT NULL, deleted_at REAL);
    CREATE INDEX asks_highlight ON asks(highlight_id, created_at)
    '''
    for statement in statements.split(';'):
        if statement.strip():
            db.execute(statement)
    try:
        db.execute("CREATE VIRTUAL TABLE book_fts USING fts5(text, content='blocks', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2')")
    except sqlite3.OperationalError:
        return      # No FTS5 in this interpreter: books still import and read; search says it is off.
    db.execute("CREATE TRIGGER blocks_ai AFTER INSERT ON blocks BEGIN INSERT INTO book_fts(rowid, text) VALUES (new.rowid, new.text); END")
    db.execute("CREATE TRIGGER blocks_ad AFTER DELETE ON blocks BEGIN INSERT INTO book_fts(book_fts, rowid, text) VALUES ('delete', old.rowid, old.text); END")


def _schema_v2(db):
    """Stage 5: questions about a passage. Additive only: the `asks` table (empty until now) gains its state, the
    sentence saved with a failed answer, and two times. A row that already holds an answer is 'done'."""
    db.execute("ALTER TABLE asks ADD COLUMN status TEXT NOT NULL DEFAULT 'done' CHECK(status IN ('pending','done','failed','stopped'))")
    db.execute('ALTER TABLE asks ADD COLUMN error TEXT')
    db.execute('ALTER TABLE asks ADD COLUMN updated_at REAL')
    db.execute('ALTER TABLE asks ADD COLUMN answered_at REAL')
    db.execute("UPDATE asks SET status=CASE WHEN answer IS NULL THEN 'failed' ELSE 'done' END, updated_at=created_at, "
               'answered_at=CASE WHEN answer IS NULL THEN NULL ELSE created_at END')


def _schema_v3(db):
    """Highlight colours. Additive only: `highlights` gains `color`, one of COLORS, and every row already there
    (made before colours existed) takes the default, amber. Nothing else changes."""
    db.execute("ALTER TABLE highlights ADD COLUMN color TEXT NOT NULL DEFAULT 'amber' CHECK(color IN ('amber','green','blue','rose'))")


MIGRATIONS: dict = {1: _schema_v1, 2: _schema_v2, 3: _schema_v3}

READ_ONLY_TEXT = {'schema_newer': 'These books were saved by a newer version of Hermes. They can be read here, not changed.',
                  'integrity': "The book store didn't pass its integrity check. It can be read, not changed.",
                  'unreadable': "The book store can't be opened by this version of Hermes. Nothing was changed.",
                  'migration_failed': "The book store couldn't be upgraded, so it was left as it was. It can be read, not changed."}


class _AlreadyClean(Exception):
    """Another request cleaned the book again first."""


class BooksStore:
    """`path` is books.sqlite3; `books_dir` holds `blobs/`. Nothing is created until the first import.

    `writable`/`readable`/`read_only_reason` follow PagesStore: `schema_newer`, `integrity`, `migration_failed`
    or `unreadable`. A missing database is readable (no books) and writable (the first import creates it)."""

    def __init__(self, path: Path, books_dir: Path, clock: Callable[[], float] = time.time):
        self.path, self.books_dir, self.clock = Path(path), Path(books_dir), clock
        self.blobs_dir = self.books_dir / 'blobs'
        self.writable, self.readable, self.read_only_reason = True, True, None
        self.store_version, self.journal, self.fts, self.backups = None, None, True, []
        self._opened = False
        self._lock = threading.RLock()
        self._unrecleanable: set = set()       # books whose re-clean failed in this process: not tried again here
        self._check()

    # --- opening -------------------------------------------------------------------------------
    def _check(self):
        """Look at an existing file the way PagesStore does. A missing file is left missing."""
        if self._opened or not self.path.exists() or self.path.stat().st_size == 0:
            return      # no database yet (an empty file is what an interrupted first import can leave)
        self._opened = True
        try:
            with self._connect() as db:
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version > SCHEMA:
                    self.writable, self.read_only_reason = False, 'schema_newer'
                elif version == 0:
                    raise sqlite3.DatabaseError('not a book store')     # someone else's file (or an empty one): never adopted
                elif version < SCHEMA:
                    try:
                        self._migrate(db, version)
                        version = SCHEMA
                    except Exception:
                        self.writable, self.read_only_reason = False, 'migration_failed'
                elif db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    self.writable, self.read_only_reason = False, 'integrity'
                self.store_version = version
                self.fts = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='book_fts'").fetchone())
                self.journal = db.execute('PRAGMA journal_mode').fetchone()[0]
        except sqlite3.DatabaseError:
            self.writable, self.readable, self.read_only_reason = False, False, self.read_only_reason or 'unreadable'

    @contextmanager
    def _connect(self, create: bool = False):
        uri = f'{self.path.resolve().as_uri()}?mode={"rwc" if create else "rw"}'
        db = sqlite3.connect(uri, uri=True, timeout=5, isolation_level=None)
        try:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA busy_timeout=5000')
            yield db
        finally:
            db.close()

    def _migrate(self, db, version: int):
        # An existing store: a consistent copy first, beside it, never overwriting an earlier one.
        stamp = time.strftime('%Y%m%dT%H%M%S', time.gmtime(self.clock()))
        target = self.path.with_name(f'{self.path.name}.v{version}-{stamp}.bak')
        n = 1
        while target.exists():
            n += 1
            target = self.path.with_name(f'{self.path.name}.v{version}-{stamp}-{n}.bak')
        self.backups.append(backup_file(self.path, target))
        self._steps(db)

    def _steps(self, db):
        db.execute('BEGIN IMMEDIATE')
        try:
            current = db.execute('PRAGMA user_version').fetchone()[0]
            if current > SCHEMA:
                raise sqlite3.DatabaseError('newer')
            for step in range(current + 1, SCHEMA + 1):
                MIGRATIONS[step](db)
            db.execute(f'PRAGMA user_version={SCHEMA}')
            db.execute('COMMIT')
        except BaseException:
            db.execute('ROLLBACK')
            raise
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            self.writable, self.read_only_reason = False, 'integrity'

    def _create(self):
        """The first import makes the database. Only a file that does not exist yet is ever created."""
        if self.path.exists() and self.path.stat().st_size:
            self._check()
            return
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        try:
            with self._connect(create=True) as db:
                if db.execute('SELECT COUNT(*) FROM sqlite_master').fetchone()[0] or db.execute('PRAGMA user_version').fetchone()[0]:
                    raise Problem('busy', 'The book store changed while it was being made. Try again.')
                # As in pages_store: no WAL on SQLite builds with the WAL-reset fault (3.7.0 to 3.51.2).
                if sqlite3.sqlite_version_info >= (3, 51, 3):
                    try:
                        db.execute('PRAGMA journal_mode=WAL')
                    except sqlite3.OperationalError:
                        pass
                self._steps(db)
                self.journal = db.execute('PRAGMA journal_mode').fetchone()[0]
                self.fts = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='book_fts'").fetchone())
        except BaseException:
            self._remove_if_empty()
            raise
        self._opened, self.store_version = True, SCHEMA

    def _remove_if_empty(self):
        """A database this code began to make and could not finish: removed only while it holds nothing."""
        try:
            db = sqlite3.connect(f'{self.path.resolve().as_uri()}?mode=ro', uri=True)
            try:
                empty = not db.execute('SELECT COUNT(*) FROM sqlite_master').fetchone()[0]
            finally:
                db.close()
        except sqlite3.Error:
            return
        if empty:
            for suffix in ('', '-wal', '-shm', '-journal'):
                Path(str(self.path) + suffix).unlink(missing_ok=True)

    def _refuse_write(self):
        raise Problem('read_only', READ_ONLY_TEXT.get(self.read_only_reason, 'Changes are off for the book store.'), reason=self.read_only_reason)

    @contextmanager
    def _write(self):
        if not self.writable:
            self._refuse_write()
        with self._connect() as db:
            try:
                db.execute('BEGIN IMMEDIATE')
            except sqlite3.OperationalError:
                raise Problem('busy', 'The book store is busy. Try again.')
            try:
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version != SCHEMA:
                    self.writable, self.read_only_reason = False, 'schema_newer' if version > SCHEMA else 'unreadable'
                    self._refuse_write()
                yield db
                db.execute('COMMIT')
            except BaseException:
                db.execute('ROLLBACK')
                raise

    @contextmanager
    def _read(self):
        """A connection for reading, or None when there is no database yet (no books)."""
        self._check()
        if not self.readable:
            raise Problem('unavailable', READ_ONLY_TEXT['unreadable'], reason=self.read_only_reason)
        if not self._present():
            yield None
            return
        with self._connect() as db:
            yield db

    def _present(self) -> bool:
        return self.path.exists() and self.path.stat().st_size > 0

    def capabilities(self) -> dict:
        self._check()
        caps = (['books.read.v1'] if self.readable else []) + (['books.v1'] if self.writable else [])
        return {'capabilities': caps, 'schema': SCHEMA, 'storeSchema': self.store_version, 'created': self.path.exists(),
                'readOnly': not self.writable, 'readOnlyReason': self.read_only_reason,
                'search': 'full-text' if self.fts else 'off', 'sanitizer': epub.SANITIZER, 'limits': dict(epub.LIMITS)}

    # --- blob files ------------------------------------------------------------------------------
    def _blob_path(self, sha: str) -> Path:
        return self.blobs_dir / sha[:2] / sha

    @staticmethod
    def _fsync_dir(folder: Path):
        try:
            fd = os.open(str(folder), os.O_RDONLY)
        except OSError:
            return
        try:
            os.fsync(fd)
        except OSError:
            pass
        finally:
            os.close(fd)

    def _put(self, sha: str, write: Callable, size: int, created: list) -> None:
        """Write one content-addressed file: temp -> fsync -> rename. An existing file of the right size is kept."""
        target = self._blob_path(sha)
        if target.is_file() and not target.is_symlink() and target.stat().st_size == size and self._hash(target) == sha:
            return
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, temp = tempfile.mkstemp(prefix='.tmp-', dir=str(target.parent))
        try:
            with os.fdopen(fd, 'wb') as out:
                write(out)
                out.flush()
                os.fsync(out.fileno())
            os.replace(temp, target)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise
        created.append(sha)
        self._fsync_dir(target.parent)

    @staticmethod
    def _hash(path: Path) -> str:
        digest = hashlib.sha256()
        with open(path, 'rb') as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b''):
                digest.update(chunk)
        return digest.hexdigest()

    def _put_bytes(self, data: bytes, media_type: str, created: list, pending: dict) -> str:
        sha = hashlib.sha256(data).hexdigest()
        self._put(sha, lambda out: out.write(data), len(data), created)
        pending[sha] = (media_type, len(data))
        return sha

    def _put_upload(self, source: Path, sha: str, size: int, created: list) -> None:
        def copy(out):
            with open(source, 'rb') as handle:
                while True:
                    chunk = handle.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
        self._put(sha, copy, size, created)

    def _discard(self, shas: list):
        """Remove files this import created that no committed row refers to."""
        known = set()
        if shas and self._present():
            try:
                with self._connect() as db:
                    marks = ','.join('?' * len(shas))
                    known = {r[0] for r in db.execute(f'SELECT sha256 FROM blobs WHERE sha256 IN ({marks})', shas)}
            except sqlite3.Error:
                return      # cannot tell; gc() will decide later
        for sha in shas:
            if sha not in known:
                self._blob_path(sha).unlink(missing_ok=True)
        self._prune(shas)

    def _prune(self, shas: list):
        """Remove folders this code made that are now empty, so a refused first import leaves nothing behind.
        A books folder named by the owner's setting is never removed, only what is inside it."""
        folders = [self._blob_path(sha).parent for sha in shas] + [self.blobs_dir]
        if not self._present() and self.books_dir == self.path.parent / 'books':
            folders.append(self.books_dir)
        for folder in folders:
            try:
                folder.rmdir()
            except OSError:
                pass

    # --- import ---------------------------------------------------------------------------------
    def import_file(self, upload: Path, sha: Optional[str] = None, filename: Optional[str] = None) -> dict:
        """Import one EPUB file at `upload` (a temp file the caller owns and removes). `filename`, the name it was
        uploaded under, is the title when the book itself names none."""
        if not self.writable:
            self._refuse_write()
        upload = Path(upload)
        size = upload.stat().st_size
        if size > epub.LIMITS['fileBytes']:
            raise self._refusal(epub.Refusal('file_too_large'))
        sha = sha or self._hash(upload)
        with self._lock:
            found = self._by_sha(sha)
            if found:
                return {'book': found, 'duplicate': True, 'sameIdentifierAs': None, 'warnings': found['warnings']}
            created, pending = [], {}
            try:
                try:
                    book = epub.parse(upload, lambda data, media: self._put_bytes(data, media, created, pending), filename)
                except epub.Refusal as refusal:
                    raise self._refusal(refusal)
                self._put_upload(upload, sha, size, created)
                pending[sha] = ('application/epub+zip', size)
                self._create()
                book_id = 'bk_' + uuid.uuid4().hex
                try:
                    with self._write() as db:
                        same = db.execute('SELECT id FROM books WHERE opf_identifier=? AND opf_identifier IS NOT NULL ORDER BY imported_at DESC, id LIMIT 1',
                                          (book.identifier,)).fetchone() if book.identifier else None
                        self._insert(db, book_id, sha, book, pending)
                except sqlite3.IntegrityError:
                    # The same file was imported by another request meanwhile: that book is the answer.
                    found = self._by_sha(sha)
                    if not found:
                        raise
                    self._discard(created)
                    return {'book': found, 'duplicate': True, 'sameIdentifierAs': None, 'warnings': found['warnings']}
            except BaseException:
                self._discard(created)
                raise
            try:
                self.gc()       # files a crashed earlier import left behind
            except (OSError, sqlite3.Error, Problem):
                pass
        return {'book': self._summary_of(book_id), 'duplicate': False, 'sameIdentifierAs': same['id'] if same else None,
                'warnings': book.warnings}

    @staticmethod
    def _refusal(refusal) -> Problem:
        return Problem(refusal.code, refusal.message, refused=True)

    def _insert(self, db, book_id: str, sha: str, book, pending: dict):
        now = self.clock()
        db.execute('INSERT INTO books(id, sha256, opf_identifier, title, authors, language, direction, cover_sha, epub_version, sanitizer, text_chars, warnings, imported_at) '
                   'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
                   (book_id, sha, book.identifier, book.title, json.dumps(book.authors, ensure_ascii=False), book.language, book.direction,
                    book.cover_sha, book.epub_version, epub.SANITIZER, book.text_chars, json.dumps(book.warnings), now))
        self._insert_content(db, book_id, {sha: 'epub', **{s: role for s, (_, _, role) in book.images.items()}}, book, pending)

    @staticmethod
    def _insert_content(db, book_id: str, roles: dict, book, pending: dict):
        """The rows made from a cleaned book: its files, chapters, searchable blocks and contents."""
        for blob_sha, role in roles.items():
            media, size = pending[blob_sha]
            db.execute('INSERT OR IGNORE INTO blobs VALUES (?,?,?,?)', (blob_sha, media, size, f'blobs/{blob_sha[:2]}/{blob_sha}'))
            db.execute('INSERT OR IGNORE INTO book_blobs VALUES (?,?,?)', (book_id, blob_sha, role))
        for c in book.chapters:
            db.execute('INSERT INTO spine VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                       (book_id, c.idx, c.href, 1 if c.linear else 0, c.title, c.start_char, len(c.text), c.digest,
                        epub.compress_tree(c.tree) if c.tree is not None else None, json.dumps(c.parts), json.dumps(c.anchors, ensure_ascii=False)))
            db.executemany('INSERT INTO blocks(book_id, spine_idx, block_idx, start, text) VALUES (?,?,?,?,?)',
                           [(book_id, c.idx, i, start, text) for i, start, text in c.blocks])
        db.executemany('INSERT INTO toc VALUES (?,?,?,?,?,?)', [(book_id, *row) for row in book.toc])

    # --- cleaning a book again (CONTRACT 7.1) -----------------------------------------------------
    def reclean(self, book_id: str) -> bool:
        """Clean a book again from its kept EPUB when it was cleaned by an older cleaner (books.sanitizer below
        epub.SANITIZER). Chapters, blocks, contents, pictures and the book's names are replaced in one transaction;
        highlights keep their rows and are re-anchored by the stage-4 rule on their next read (a chapter whose text
        changed has a new digest); the reading place keeps its chapter and offset (clamped to the chapter). True when
        the book was cleaned again. Nothing happens on a store that only reads, without the EPUB file, or after a
        failure in this process (the book stays readable as it was)."""
        if not self.writable or book_id in self._unrecleanable:
            return False
        with self._lock:
            with self._read() as db:
                row = self._book(db, book_id)
                if row['sanitizer'] >= epub.SANITIZER:
                    return False
                kept = db.execute("SELECT 1 FROM book_blobs WHERE book_id=? AND sha256=? AND role='epub'", (book_id, row['sha256'])).fetchone()
            source = self._blob_path(row['sha256'])
            if not kept or not source.is_file() or source.is_symlink() or self._hash(source) != row['sha256']:
                self._unrecleanable.add(book_id)
                return False
            created, pending = [], {}
            try:
                book = epub.parse(source, lambda data, media: self._put_bytes(data, media, created, pending))
                with self._write() as db:
                    now = db.execute('SELECT * FROM books WHERE id=?', (book_id,)).fetchone()
                    if not now or now['sanitizer'] >= epub.SANITIZER:
                        raise _AlreadyClean()
                    for table in ('blocks', 'toc', 'spine'):
                        db.execute(f'DELETE FROM {table} WHERE book_id=?', (book_id,))
                    # The cover the book has now stays: it may have been set after the import (by the owner or their
                    # agent), and cleaning the text again is no reason to put the EPUB's own cover back.
                    cover_rows = db.execute("SELECT sha256, role FROM book_blobs WHERE book_id=? AND sha256=? AND role!='epub'",
                                            (book_id, now['cover_sha'])).fetchall() if now['cover_sha'] else []
                    db.execute("DELETE FROM book_blobs WHERE book_id=? AND role!='epub'", (book_id,))
                    self._insert_content(db, book_id, {s: role for s, (_, _, role) in book.images.items()}, book, pending)
                    for kept_cover in cover_rows:
                        db.execute('INSERT OR IGNORE INTO book_blobs VALUES (?,?,?)', (book_id, kept_cover[0], kept_cover[1]))
                    # The book's names stay as they are: a title, authors or cover set after the import (by the owner
                    # or their agent, editing the store) is never overwritten. Only an empty title or "Untitled book",
                    # and no authors, take what this cleaning finds.
                    title = now['title'] if (now['title'] or '').strip() and now['title'] != 'Untitled book' else book.title
                    authors = json.loads(now['authors'] or '[]') or book.authors
                    db.execute('UPDATE books SET title=?, authors=?, language=?, direction=?, cover_sha=?, epub_version=?, sanitizer=?, text_chars=?, warnings=? WHERE id=?',
                               (title, json.dumps(authors, ensure_ascii=False), book.language or now['language'], book.direction,
                                (now['cover_sha'] if cover_rows else None) or book.cover_sha or now['cover_sha'], book.epub_version, epub.SANITIZER, book.text_chars, json.dumps(book.warnings), book_id))
                    place = db.execute('SELECT spine_idx, "offset", fraction FROM positions WHERE book_id=?', (book_id,)).fetchone()
                    chapter = book.chapters[place['spine_idx']] if place and place['spine_idx'] < len(book.chapters) else None
                    if place and chapter is not None and place['fraction'] < 1:
                        offset = min(place['offset'], len(chapter.text))
                        fraction = round(min(1.0, (chapter.start_char + offset) / book.text_chars), 4) if book.text_chars else 0.0
                        if self._before_reading(db, book_id, place['spine_idx']):
                            fraction = 0.0
                        db.execute('UPDATE positions SET "offset"=?, fraction=? WHERE book_id=?', (offset, fraction, book_id))
            except _AlreadyClean:
                self._discard(created)
                return False
            except Exception:
                self._unrecleanable.add(book_id)
                self._discard(created)
                return False
        try:
            self.gc()       # pictures the old cleaning made that nothing uses now
        except (OSError, sqlite3.Error, Problem):
            pass
        return True

    # --- reads ----------------------------------------------------------------------------------
    @staticmethod
    def _summary(row, progress=None, counts=(0, 0)) -> dict:
        return {'id': row['id'], 'title': row['title'], 'authors': json.loads(row['authors']), 'language': row['language'],
                'direction': row['direction'], 'coverBlob': row['cover_sha'], 'textChars': row['text_chars'],
                'progress': progress, 'importedAt': row['imported_at'], 'openedAt': row['opened_at'],
                'trashed': row['trashed_at'] is not None, 'trashedAt': row['trashed_at'], 'warnings': json.loads(row['warnings']),
                'highlightCount': counts[0], 'noteCount': counts[1]}

    # Live (not deleted) highlights of a book and how many of them carry a note, as two columns.
    _COUNTS = ('(SELECT COUNT(*) FROM highlights h WHERE h.book_id=b.id AND h.deleted_at IS NULL) AS n_highlights, '
               "(SELECT COUNT(*) FROM highlights h WHERE h.book_id=b.id AND h.deleted_at IS NULL AND h.note IS NOT NULL) AS n_notes")

    def _by_sha(self, sha: str) -> Optional[dict]:
        with self._read() as db:
            if db is None:
                return None
            row = db.execute('SELECT * FROM books WHERE sha256=?', (sha,)).fetchone()
            return self._summary(row, self._progress(db, row['id']), self._counts(db, row['id'])) if row else None

    def _summary_of(self, book_id: str) -> dict:
        with self._read() as db:
            return self._summary(self._book(db, book_id), self._progress(db, book_id), self._counts(db, book_id))

    @staticmethod
    def _progress(db, book_id: str):
        row = db.execute('SELECT fraction FROM positions WHERE book_id=?', (book_id,)).fetchone()
        return row['fraction'] if row else None

    @classmethod
    def _counts(cls, db, book_id: str) -> tuple:
        row = db.execute(f'SELECT {cls._COUNTS} FROM books b WHERE b.id=?', (book_id,)).fetchone()
        return (row['n_highlights'], row['n_notes']) if row else (0, 0)

    @staticmethod
    def _book(db, book_id: Any):
        row = db.execute('SELECT * FROM books WHERE id=?', (book_id,)).fetchone() if db is not None and isinstance(book_id, str) and _BOOK.fullmatch(book_id) else None
        if not row:
            raise Problem('unavailable', 'Unavailable.')
        return row

    def books(self, view: str = 'library') -> dict:
        if view not in ('library', 'trash'):
            raise Problem('invalid_input', 'Unknown view.')
        with self._read() as db:
            if db is None:
                return {'view': view, 'items': [], 'scopeComplete': True}
            # The library is in the order the books were last opened (or imported, for one never opened).
            where = 'trashed_at IS NULL ORDER BY COALESCE(opened_at, imported_at) DESC, id' if view == 'library' else 'trashed_at IS NOT NULL ORDER BY trashed_at DESC, id'
            rows = db.execute(f'SELECT b.*, p.fraction, {self._COUNTS} FROM books b LEFT JOIN positions p ON p.book_id=b.id WHERE {where} LIMIT 1000').fetchall()
            return {'view': view, 'items': [self._summary(r, r['fraction'], (r['n_highlights'], r['n_notes'])) for r in rows], 'scopeComplete': len(rows) < 1000}

    def book(self, book_id: str) -> dict:
        """A book with its contents and chapters. Opening a book cleaned by an older cleaner cleans it again first."""
        if isinstance(book_id, str) and _BOOK.fullmatch(book_id) and self._present():
            self.reclean(book_id)
        with self._read() as db:
            row = self._book(db, book_id)
            out = self._summary(row, self._progress(db, book_id), self._counts(db, book_id))
            out.update(identifier=row['opf_identifier'], epubVersion=row['epub_version'], sanitizer=row['sanitizer'])
            where = db.execute('SELECT spine_idx, "offset", fraction, updated_at FROM positions WHERE book_id=?', (book_id,)).fetchone()
            out['position'] = {'spineIdx': where['spine_idx'], 'offset': where['offset'], 'fraction': where['fraction'],
                               'updatedAt': where['updated_at']} if where else None
            out['toc'] = [{'ord': r['ord'], 'depth': r['depth'], 'label': r['label'], 'spineIdx': r['spine_idx'], 'blockIdx': r['block_idx']}
                          for r in db.execute('SELECT * FROM toc WHERE book_id=? ORDER BY ord', (book_id,))]
            out['spine'] = [self._spine_item(r) for r in db.execute(
                'SELECT idx, href, linear, title, start_char, chars, digest, parts, tree IS NOT NULL AS has_tree FROM spine WHERE book_id=? ORDER BY idx', (book_id,))]
            return out

    @staticmethod
    def _spine_item(r) -> dict:
        """One spine row as the reader gets it. The parts (sanitizer 4) also carry the chapter's headings and whether
        it is a contents page: `headings:[{blockIdx, level, label}]`, `contents`."""
        parts = json.loads(r['parts'])
        return {'idx': r['idx'], 'href': r['href'], 'linear': bool(r['linear']), 'title': r['title'], 'startChar': r['start_char'],
                'chars': r['chars'], 'digest': r['digest'], 'available': r['has_tree'] == 1,
                'parts': [{'part': n, 'firstBlock': p['firstBlock'], 'blocks': p['blocks'], 'start': p['start'], 'chars': p['chars']} for n, p in enumerate(parts)],
                'headings': [{'blockIdx': h[0], 'level': h[1], 'label': h[2]} for p in parts for h in p.get('heads', ())],
                'contents': bool(parts and parts[0].get('contents'))}

    def part(self, book_id: str, spine_idx: Any, part: Any) -> dict:
        """One delivered part of one chapter: its blocks (the cleaned tree), the chapter's anchors, and the
        chapter digest that highlights are anchored to. A book in the Trash is not read."""
        with self._read() as db:
            row = self._book(db, book_id)
            if row['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            chapter = db.execute('SELECT * FROM spine WHERE book_id=? AND idx=?', (book_id, spine_idx)).fetchone() if type(spine_idx) is int else None
            if not chapter:
                raise Problem('unavailable', 'Unavailable.')
            if chapter['tree'] is None:
                raise Problem('chapter_unavailable', "This chapter couldn't be read when the book was imported.")
            parts = json.loads(chapter['parts'])
            if type(part) is not int or not 0 <= part < len(parts):
                raise Problem('unavailable', 'Unavailable.')
            tree = epub.expand_tree(chapter['tree'])
            info = parts[part]
            return {'bookId': book_id, 'spineIdx': spine_idx, 'href': chapter['href'], 'part': part, 'parts': len(parts),
                    'firstBlock': info['firstBlock'], 'blockCount': info['blocks'], 'start': info['start'], 'chars': info['chars'],
                    'chapterChars': chapter['chars'], 'digest': chapter['digest'], 'sanitizer': tree.get('v'),
                    'anchors': json.loads(chapter['anchors']), 'blocks': tree['blocks'][info['first']:info['end']]}

    def blob(self, book_id: str, sha: str) -> tuple:
        """(bytes, media type) of an image or cover the owner's book refers to. The file's own hash is checked."""
        if not isinstance(sha, str) or not _SHA.fullmatch(sha):
            raise Problem('unavailable', 'Unavailable.')
        with self._read() as db:
            self._book(db, book_id)
            roles = ','.join('?' * len(SERVED_ROLES))
            row = db.execute(f'SELECT b.media_type FROM book_blobs r JOIN blobs b ON b.sha256=r.sha256 WHERE r.book_id=? AND r.sha256=? AND r.role IN ({roles})',
                             (book_id, sha, *SERVED_ROLES)).fetchone()
        if not row:
            raise Problem('unavailable', 'Unavailable.')
        path = self._blob_path(sha)
        try:
            if path.is_symlink():
                raise OSError('link')
            data = path.read_bytes()
        except OSError:
            raise Problem('blob_missing', "This image isn't in the books folder.")
        if hashlib.sha256(data).hexdigest() != sha:
            raise Problem('blob_missing', "This image isn't in the books folder.")
        return data, row['media_type']

    # --- search (CONTRACT 7.7) ------------------------------------------------------------------------
    @staticmethod
    def _query(query: Any) -> tuple:
        """(the query as typed, the words that can match). Each word is later quoted as an FTS5 string, so quotes,
        operators (AND, OR, NOT, NEAR), column filters, `*`, `^`, `-` and parentheses are only ever text."""
        if not isinstance(query, str) or not query.strip() or len(query) > 200:
            raise Problem('invalid_input', 'Type something to search for.')
        text = query.strip()
        words = [t for t in re.split(r'\s+', text) if any(ch.isalnum() for ch in t)][:12]
        return text, words

    @staticmethod
    def _fts(words: list) -> str:
        # Each word is one FTS5 string ("" inside it is a literal quote); the last one also matches as a prefix,
        # so a word still being typed finds its matches.
        parts = ['"' + w.replace('"', '""') + '"' for w in words]
        if len(words[-1]) >= 2:
            parts[-1] += '*'
        return ' '.join(parts)

    @staticmethod
    def _cursor(cursor: Any) -> int:
        if cursor in (None, ''):
            return 0
        if not isinstance(cursor, str) or not cursor.isascii() or not cursor.isdigit() or len(cursor) > 4 or int(cursor) >= SEARCH_CAP:
            raise Problem('invalid_input', 'That page of results is not available.')
        return int(cursor)

    _HIT = '''SELECT k.book_id, b.title AS book_title, k.spine_idx, k.block_idx, k.start, s.title AS chapter_title, s.href,
        snippet(book_fts, 0, char(2), char(3), ' … ', 18) AS snip, highlight(book_fts, 0, char(2), char(3)) AS marked
        FROM book_fts JOIN blocks k ON k.rowid=book_fts.rowid JOIN books b ON b.id=k.book_id
        LEFT JOIN spine s ON s.book_id=k.book_id AND s.idx=k.spine_idx
        WHERE book_fts MATCH ? AND b.trashed_at IS NULL AND k.book_id=? ORDER BY k.spine_idx, k.block_idx LIMIT ? OFFSET ?'''

    @staticmethod
    def _hit(row) -> dict:
        excerpt, marks = _clip(*_marked(row['snip']))
        _, where = _marked(row['marked'])
        first = where[0] if where else [0, 0]
        return {'bookId': row['book_id'], 'title': row['book_title'], 'chapterTitle': row['chapter_title'], 'spineIdx': row['spine_idx'],
                'spineHref': row['href'], 'blockIdx': row['block_idx'], 'start': row['start'],
                'matchStart': row['start'] + first[0], 'matchEnd': row['start'] + first[1], 'excerpt': excerpt, 'marks': marks}

    def search(self, query: Any, book_id: Optional[str] = None, limit: Any = 20, cursor: Any = None, only: Optional[set] = None) -> dict:
        """In one book (`book_id`): matching passages in reading order, a page at a time. Across the library: books
        whose title or author matches, then books whose text matches, each with its first passages; a page is a
        number of books. Ranks from the two are never compared. Books in the Trash are left out, and with `only` every
        book that is not in it."""
        text, words = self._query(query)
        limit = max(1, min(MAX_SEARCH, limit)) if type(limit) is int else 20
        offset = self._cursor(cursor)
        out = {'query': text, 'searched': 'full-text', 'items': [], 'nextCursor': None}
        if book_id is None:
            out['groups'] = []
        with self._read() as db:
            if db is None:
                return out
            if book_id is not None and self._book(db, book_id)['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            if len(text) < 2:
                return {**out, 'searched': 'too_short'}
            if book_id is not None:
                if not self.fts or not words:
                    return {**out, 'searched': 'off' if not self.fts else 'full-text'}
                match = self._fts(words)
                rows = db.execute(self._HIT, (match, book_id, min(limit, SEARCH_CAP - offset) + 1, offset)).fetchall()
                total = db.execute('''SELECT COUNT(*) FROM (SELECT 1 FROM book_fts JOIN blocks k ON k.rowid=book_fts.rowid
                    WHERE book_fts MATCH ? AND k.book_id=? LIMIT ?)''', (match, book_id, SEARCH_CAP + 1)).fetchone()[0]
                more = len(rows) > limit and offset + limit < SEARCH_CAP
                return {**out, 'items': [self._hit(r) for r in rows[:limit]], 'total': min(total, SEARCH_CAP), 'capped': total > SEARCH_CAP,
                        'nextCursor': str(offset + limit) if more else None}
            return {**out, **self._library_search(db, text, words, min(limit, 20), offset, only)}

    def _library_search(self, db, text: str, words: list, limit: int, offset: int, only: Optional[set] = None) -> dict:
        books = db.execute('SELECT * FROM books WHERE trashed_at IS NULL ORDER BY COALESCE(opened_at, imported_at) DESC, id').fetchall()
        books = [r for r in books if only is None or r['id'] in only][:1000]
        needle = _fold(text)
        named = {}
        for row in books:
            title, authors = _fold(row['title']) , [_fold(a) for a in json.loads(row['authors'])]
            if needle in title or any(needle in a for a in authors):
                named[row['id']] = (needle in title, any(needle in a for a in authors))
        counts = {}
        if self.fts and words:
            counts = {r[0]: r[1] for r in db.execute('''SELECT k.book_id, COUNT(*) FROM book_fts JOIN blocks k ON k.rowid=book_fts.rowid
                JOIN books b ON b.id=k.book_id WHERE book_fts MATCH ? AND b.trashed_at IS NULL GROUP BY k.book_id''', (self._fts(words),))}
        order = [r for r in books if r['id'] in named] + [r for r in books if r['id'] in counts and r['id'] not in named]
        page = order[offset:offset + limit]
        groups, items = [], []
        for row in page:
            hits = [self._hit(h) for h in db.execute(self._HIT, (self._fts(words), row['id'], SEARCH_HITS, 0))] if counts.get(row['id']) else []
            title, author = named.get(row['id'], (False, False))
            groups.append({'book': self._summary(row, self._progress(db, row['id']), self._counts(db, row['id'])),
                           'matchedTitle': title, 'matchedAuthor': author, 'total': counts.get(row['id'], 0), 'hits': hits})
            items.extend(hits)
        more = offset + limit < min(len(order), SEARCH_CAP)
        return {'groups': groups, 'items': items, 'books': len(order), 'nextCursor': str(offset + limit) if more else None}

    # --- reading position (CONTRACT 7.7) ------------------------------------------------------------------
    def _writable_book(self, db, book_id: str):
        row = self._book(db, book_id)
        if row['trashed_at'] is not None:
            raise Problem('unavailable', 'Unavailable.')
        return row

    def _need_store(self):
        self._check()
        if not self._present():
            raise Problem('unavailable', 'Unavailable.')
        if not self.writable:
            self._refuse_write()

    def save_position(self, book_id: str, spine_idx: Any, offset: Any, at_end: Any = False) -> dict:
        """Where the reader is: a chapter, the code-point offset of the first leaf on screen, and the fraction of
        the book's text before it (1 when the reader reached the end of the last chapter with text). Nothing is
        written when the place is the one already stored."""
        self._need_store()
        spine_idx, offset = _int(spine_idx, 0, 999_999), _int(offset, 0, 2 ** 40)
        if spine_idx is None or offset is None or not isinstance(at_end, bool):
            raise Problem('invalid_input', 'That position is not valid.')
        with self._lock, self._write() as db:
            book = self._writable_book(db, book_id)
            chapter = db.execute('SELECT start_char, chars FROM spine WHERE book_id=? AND idx=?', (book_id, spine_idx)).fetchone()
            if not chapter or offset > chapter['chars']:
                raise Problem('invalid_input', 'That position is not in this book.')
            later = db.execute('SELECT 1 FROM spine WHERE book_id=? AND idx>? AND chars>0 AND tree IS NOT NULL LIMIT 1', (book_id, spine_idx)).fetchone()
            total = book['text_chars']
            fraction = 1.0 if at_end and not later else round(min(1.0, (chapter['start_char'] + offset) / total), 4) if total else 0.0
            if fraction < 1 and self._before_reading(db, book_id, spine_idx):
                fraction = 0.0          # a contents page (or what comes before it) is not reading progress
            old = db.execute('SELECT spine_idx, "offset", fraction, updated_at FROM positions WHERE book_id=?', (book_id,)).fetchone()
            if old and (old['spine_idx'], old['offset'], old['fraction']) == (spine_idx, offset, fraction):
                return {'bookId': book_id, 'spineIdx': spine_idx, 'offset': offset, 'fraction': fraction, 'updatedAt': old['updated_at'], 'changed': False}
            now = self.clock()
            db.execute('INSERT INTO positions VALUES (?,?,?,?,?) ON CONFLICT(book_id) DO UPDATE SET spine_idx=excluded.spine_idx, "offset"=excluded."offset", '
                       'fraction=excluded.fraction, updated_at=excluded.updated_at', (book_id, spine_idx, offset, fraction, now))
            db.execute('UPDATE books SET opened_at=? WHERE id=?', (now, book_id))
        return {'bookId': book_id, 'spineIdx': spine_idx, 'offset': offset, 'fraction': fraction, 'updatedAt': now, 'changed': True}

    @staticmethod
    def _before_reading(db, book_id: str, spine_idx: int) -> bool:
        """True for a place in a contents page that comes before the first linear chapter with text that is not one."""
        rows = db.execute('SELECT idx, parts, chars, linear FROM spine WHERE book_id=? AND idx<=? AND tree IS NOT NULL ORDER BY idx',
                          (book_id, spine_idx)).fetchall()
        contents = lambda r: bool((json.loads(r['parts']) or [{}])[0].get('contents'))
        if not rows or rows[-1]['idx'] != spine_idx or not contents(rows[-1]):
            return False
        return not any(r['chars'] > 0 and r['linear'] and not contents(r) for r in rows[:-1])

    def opened(self, book_id: str) -> dict:
        """The reader opened this book: the library lists books in the order they were last opened."""
        self._need_store()
        with self._lock, self._write() as db:
            self._writable_book(db, book_id)
            now = self.clock()
            db.execute('UPDATE books SET opened_at=? WHERE id=?', (now, book_id))
        return {'bookId': book_id, 'openedAt': now}

    # --- highlights and notes (CONTRACT 7.8) ----------------------------------------------------------------
    @staticmethod
    def _chapter_text(db, book_id: str, spine_idx: int) -> str:
        return '\n'.join(r[0] for r in db.execute('SELECT text FROM blocks WHERE book_id=? AND spine_idx=? ORDER BY block_idx', (book_id, spine_idx)))

    @staticmethod
    def _chapters(db, book_id: str) -> dict:
        """href -> the first spine row with that href (idx, title, digest, chars, readable)."""
        out = {}
        for r in db.execute('SELECT idx, href, title, digest, chars, tree IS NOT NULL AS readable FROM spine WHERE book_id=? ORDER BY idx', (book_id,)):
            out.setdefault(r['href'], r)
        return out

    @staticmethod
    def _highlight(row, chapter) -> dict:
        return {'id': row['id'], 'bookId': row['book_id'], 'spineIdx': chapter['idx'] if chapter else None, 'spineHref': row['spine_href'],
                'chapterTitle': chapter['title'] if chapter else None, 'start': row['start'], 'end': row['end'], 'quote': row['quote'],
                'prefix': row['prefix'], 'suffix': row['suffix'], 'note': row['note'], 'style': row['style'] or 'mark',
                'color': row['color'] if 'color' in row.keys() and row['color'] in COLORS else COLORS[0],
                'anchorState': row['anchor_state'], 'chapterDigest': row['chapter_digest'], 'createdAt': row['created_at'],
                'updatedAt': row['updated_at'], 'deletedAt': row['deleted_at']}

    def _stale(self, db, book_id: str, chapters: dict, href: Optional[str]) -> list:
        """Highlights whose chapter text changed since they were anchored (or whose chapter is gone)."""
        rows = db.execute('SELECT * FROM highlights WHERE book_id=? AND (? IS NULL OR spine_href=?)', (book_id, href, href)).fetchall()
        return [r for r in rows if r['spine_href'] not in chapters or r['chapter_digest'] != chapters[r['spine_href']]['digest']
                or (not chapters[r['spine_href']]['readable'] and r['anchor_state'] != 'orphaned')]

    def _reanchored(self, db, book_id: str, chapters: dict, stale: list) -> dict:
        """id -> (state, start, end, digest) for stale highlights: the same exact quote found again ('moved'), or not
        found in this edition ('orphaned', kept with its quote and note, never removed)."""
        texts, out = {}, {}
        for row in stale:
            chapter = chapters.get(row['spine_href'])
            if not chapter or not chapter['readable']:
                out[row['id']] = ('orphaned', row['start'], row['end'], row['chapter_digest'])
                continue
            if chapter['idx'] not in texts:
                texts[chapter['idx']] = self._chapter_text(db, book_id, chapter['idx'])
            found = reanchor(texts[chapter['idx']], row['quote'], row['prefix'], row['suffix'], row['start'])
            out[row['id']] = ('moved', *found, chapter['digest']) if found else ('orphaned', row['start'], row['end'], chapter['digest'])
        return out

    def _settle(self, book_id: str, href: Optional[str]) -> dict:
        """Re-anchor once: the first read of a chapter after its digest changed writes the new anchors, so later
        reads find the digests equal. A store that only reads gets the same answer without the write."""
        with self._read() as db:
            chapters = self._chapters(db, book_id)
            stale = self._stale(db, book_id, chapters, href)
            if not stale:
                return {}
            moves = self._reanchored(db, book_id, chapters, stale)
            moves = {r['id']: moves[r['id']] for r in stale if moves[r['id']] != (r['anchor_state'], r['start'], r['end'], r['chapter_digest'])}
        if not moves or not self.writable:
            return moves
        with self._lock, self._write() as db:
            for hid, (state, start, end, digest) in moves.items():
                db.execute('UPDATE highlights SET anchor_state=?, start=?, "end"=?, chapter_digest=? WHERE id=? AND book_id=?',
                           (state, start, end, digest, hid, book_id))
        return {}

    def highlights(self, book_id: str, spine_idx: Any = None) -> dict:
        """A book's highlights and notes in reading order (one chapter's with `spine_idx`); those whose passage is not
        in this edition come last with `anchorState: 'orphaned'`. The shape is the one an export would write."""
        if spine_idx is not None and _int(spine_idx, 0, 999_999) is None:
            raise Problem('invalid_input', 'Unknown chapter.')
        with self._read() as db:
            book = self._book(db, book_id)
            if book['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            chapters = self._chapters(db, book_id)
            href = None
            if spine_idx is not None:
                row = db.execute('SELECT href FROM spine WHERE book_id=? AND idx=?', (book_id, spine_idx)).fetchone()
                if not row:
                    raise Problem('unavailable', 'Unavailable.')
                href = row['href']
        pending = self._settle(book_id, href)
        with self._read() as db:
            rows = db.execute('SELECT * FROM highlights WHERE book_id=? AND deleted_at IS NULL AND (? IS NULL OR spine_href=?)', (book_id, href, href)).fetchall()
            asked = self._asks_of(db, book_id, href=href)
        items = []
        for row in rows:
            item = self._highlight(row, chapters.get(row['spine_href']))
            item['asks'] = asked.get(row['id'], [])
            if row['id'] in pending:
                item['anchorState'], item['start'], item['end'], item['chapterDigest'] = pending[row['id']]
            items.append(item)
        with self._read() as db:
            for item in items:      # the leaf the passage starts in: where it is in the contents and the headings
                found = db.execute('SELECT MAX(block_idx) FROM blocks WHERE book_id=? AND spine_idx=? AND start<=?',
                                   (book_id, item['spineIdx'], item['start'])).fetchone() if item['spineIdx'] is not None else None
                item['blockIdx'] = found[0] if found else None
        if spine_idx is not None:
            items = [i for i in items if i['spineIdx'] == spine_idx]
        placed = sorted((i for i in items if i['anchorState'] != 'orphaned'), key=lambda i: (i['spineIdx'] if i['spineIdx'] is not None else 1 << 30, i['start'], i['end'], i['createdAt']))
        lost = sorted((i for i in items if i['anchorState'] == 'orphaned'), key=lambda i: (i['createdAt'], i['id']))
        return {'bookId': book_id, 'title': book['title'], 'authors': json.loads(book['authors']), 'spineIdx': spine_idx, 'items': placed + lost}

    @staticmethod
    def _passage(body: dict) -> tuple:
        """(href, start, end, style, note, color) of a highlight request, checked before the store is touched."""
        href, start, end = body.get('spineHref'), _int(body.get('start'), 0, 2 ** 40), _int(body.get('end'), 0, 2 ** 40)
        style = body.get('style', 'mark')
        if not isinstance(href, str) or not href or len(href) > 1024 or start is None or end is None or style not in STYLES:
            raise Problem('invalid_input', "That highlight isn't valid.")
        color = _color(body.get('color', COLORS[0]))
        if end <= start:
            raise Problem('invalid_input', 'Select some text to highlight.')
        if end - start > HIGHLIGHT_LIMIT:
            raise Problem('invalid_input', f'A highlight can be at most {HIGHLIGHT_LIMIT:,} characters.', limit=HIGHLIGHT_LIMIT)
        return href, start, end, style, _clean_note(body.get('note')), color

    def _make_highlight(self, db, book_id: str, body: dict, checked: tuple) -> dict:
        """Inside a write: the highlight on that passage, made now or the live one already there (`duplicate`)."""
        href, start, end, style, note, color = checked
        self._writable_book(db, book_id)
        chapter = self._chapters(db, book_id).get(href)
        if not chapter or not chapter['readable']:
            raise Problem('invalid_input', "That chapter isn't in this book.")
        if end > chapter['chars']:
            raise Problem('invalid_input', 'That passage is outside the chapter.')
        digest = body.get('digest')
        if digest is not None and digest != chapter['digest']:
            raise Problem('stale_chapter', 'This chapter changed since it was opened. Open it again and select the passage.')
        text = self._chapter_text(db, book_id, chapter['idx'])
        quote = text[start:end]
        if 'quote' in body and body['quote'] != quote:
            raise Problem('invalid_input', "The selection doesn't match the text of this chapter.")
        if not quote.strip():
            raise Problem('invalid_input', 'Select some words to highlight.')
        same = db.execute('SELECT * FROM highlights WHERE book_id=? AND spine_href=? AND start=? AND "end"=? AND deleted_at IS NULL',
                          (book_id, href, start, end)).fetchone()
        if same:
            return {**self._highlight(same, chapter), 'duplicate': True}
        now, hid = self.clock(), 'hl_' + uuid.uuid4().hex
        db.execute('INSERT INTO highlights(id, book_id, spine_href, start, "end", quote, prefix, suffix, chapter_digest, style, note, anchor_state, created_at, updated_at, color) '
                   "VALUES (?,?,?,?,?,?,?,?,?,?,?,'exact',?,?,?)",
                   (hid, book_id, href, start, end, quote, text[max(0, start - CONTEXT):start], text[end:end + CONTEXT], chapter['digest'], style, note, now, now, color))
        row = db.execute('SELECT * FROM highlights WHERE id=?', (hid,)).fetchone()
        return {**self._highlight(row, chapter), 'duplicate': False}

    def create_highlight(self, book_id: str, body: Any) -> dict:
        """Save a highlight on a passage of one chapter: `spineHref`, `start`, `end` in code points of the chapter
        text (CONTRACT 7.3); optional `note`, `style` ('mark'), `color` (one of COLORS, amber when left out), and the
        `quote` and chapter `digest` the reader saw,
        which must match. The quote, prefix and suffix are cut from the stored chapter text, never taken from the
        request. The same passage twice answers the existing highlight."""
        self._need_store()
        body = body if isinstance(body, dict) else {}
        checked = self._passage(body)
        with self._lock, self._write() as db:
            return self._make_highlight(db, book_id, body, checked)

    def _own_highlight(self, db, book_id: str, highlight_id: Any):
        self._writable_book(db, book_id)
        row = db.execute('SELECT * FROM highlights WHERE id=? AND book_id=?', (highlight_id, book_id)).fetchone() \
            if isinstance(highlight_id, str) and _HIGHLIGHT.fullmatch(highlight_id) else None
        if not row:
            raise Problem('unavailable', 'Unavailable.')
        return row

    def _changed(self, db, book_id: str, highlight_id: str) -> dict:
        row = db.execute('SELECT * FROM highlights WHERE id=?', (highlight_id,)).fetchone()
        return self._highlight(row, self._chapters(db, book_id).get(row['spine_href']))

    def update_highlight(self, book_id: str, highlight_id: str, body: Any) -> dict:
        """Change a highlight's note (`note`: text, or empty / null for none), its colour (`color`, one of COLORS), or both."""
        self._need_store()
        body = body if isinstance(body, dict) else {}
        if 'note' not in body and 'color' not in body:
            raise Problem('invalid_input', 'Nothing to change.')
        note = _clean_note(body.get('note')) if 'note' in body else None
        color = _color(body['color']) if 'color' in body else None
        with self._lock, self._write() as db:
            row = self._own_highlight(db, book_id, highlight_id)
            if row['deleted_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            if 'note' in body and row['note'] != note:
                db.execute('UPDATE highlights SET note=?, updated_at=? WHERE id=?', (note, self.clock(), highlight_id))
            if color is not None and row['color'] != color:
                db.execute('UPDATE highlights SET color=?, updated_at=? WHERE id=?', (color, self.clock(), highlight_id))
            return self._changed(db, book_id, highlight_id)

    def delete_highlight(self, book_id: str, highlight_id: str) -> dict:
        """Soft delete: the row stays with `deleted_at` (Undo restores it) and leaves every list; so do its questions."""
        self._need_store()
        with self._lock, self._write() as db:
            row = self._own_highlight(db, book_id, highlight_id)
            if row['deleted_at'] is None:
                now = self.clock()
                db.execute('UPDATE highlights SET deleted_at=? WHERE id=?', (now, highlight_id))
                # Its questions go with it, at the same moment, so Undo brings back exactly these.
                db.execute('UPDATE asks SET deleted_at=? WHERE highlight_id=? AND deleted_at IS NULL', (now, highlight_id))
            return self._changed(db, book_id, highlight_id)

    def restore_highlight(self, book_id: str, highlight_id: str) -> dict:
        """Undo of a delete: the highlight and the questions that were deleted with it."""
        self._need_store()
        with self._lock, self._write() as db:
            row = self._own_highlight(db, book_id, highlight_id)
            if row['deleted_at'] is not None:
                db.execute('UPDATE highlights SET deleted_at=NULL WHERE id=?', (highlight_id,))
                db.execute('UPDATE asks SET deleted_at=NULL WHERE highlight_id=? AND deleted_at=?', (highlight_id, row['deleted_at']))
            return self._changed(db, book_id, highlight_id)

    # --- questions about a passage (CONTRACT 7.9) ---------------------------------------------------------------
    @staticmethod
    def _ask(row) -> dict:
        return {'id': row['id'], 'highlightId': row['highlight_id'], 'question': row['question'], 'answer': row['answer'],
                'status': row['status'], 'error': row['error'], 'model': row['model'], 'sent': json.loads(row['sent']) if row['sent'] else None,
                'createdAt': row['created_at'], 'updatedAt': row['updated_at'], 'answeredAt': row['answered_at']}

    def _asks_of(self, db, book_id: str, href: Optional[str] = None, highlight_id: Optional[str] = None) -> dict:
        """highlight id -> its live questions, oldest first (the thread), for the live highlights of a book."""
        rows = db.execute('SELECT a.* FROM asks a JOIN highlights h ON h.id=a.highlight_id WHERE h.book_id=? AND h.deleted_at IS NULL '
                          'AND a.deleted_at IS NULL AND (? IS NULL OR h.spine_href=?) AND (? IS NULL OR h.id=?) ORDER BY a.created_at, a.rowid',
                          (book_id, href, href, highlight_id, highlight_id)).fetchall()
        out: dict = {}
        for row in rows:
            out.setdefault(row['highlight_id'], []).append(self._ask(row))
        return out

    def asks(self, book_id: str, highlight_id: Any = None) -> dict:
        """A book's questions and answers, per highlight in creation order (one highlight's thread with `highlight_id`)."""
        if highlight_id is not None and not (isinstance(highlight_id, str) and _HIGHLIGHT.fullmatch(highlight_id)):
            raise Problem('invalid_input', 'Unknown highlight.')
        with self._read() as db:
            book = self._book(db, book_id)
            if book['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            if highlight_id is not None and not db.execute('SELECT 1 FROM highlights WHERE id=? AND book_id=? AND deleted_at IS NULL', (highlight_id, book_id)).fetchone():
                raise Problem('unavailable', 'Unavailable.')
            grouped = self._asks_of(db, book_id, highlight_id=highlight_id)
        items = sorted((ask for thread in grouped.values() for ask in thread), key=lambda a: (a['createdAt'], a['id']))
        return {'bookId': book_id, 'highlightId': highlight_id, 'items': items}

    @staticmethod
    def _question(value: Any) -> str:
        text = _clean_text(value, QUESTION_LIMIT, 'A question')
        if text is None:
            raise Problem('invalid_input', 'Write a question to ask.')
        return text.strip()

    @staticmethod
    def _model(value: Any) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str) or len(value) > MODEL_LIMIT or _NOTE_CONTROL.search(value) or '\n' in value:
            raise Problem('invalid_input', "That model name isn't valid.")
        return value.strip() or None

    def create_ask(self, book_id: str, body: Any) -> dict:
        """A question about a passage, saved before it is sent (`status:'pending'`). On a live highlight
        (`highlightId`), or on a passage given as for a new highlight (`spineHref`, `start`, `end`, `quote`, `digest`),
        which is highlighted in the same transaction so the question has an anchor. `model` and `sent` (the record of
        what was sent) are kept with it. Answers `{ask, highlight, highlightCreated}`."""
        self._need_store()
        body = body if isinstance(body, dict) else {}
        question, model, sent = self._question(body.get('question')), self._model(body.get('model')), _clean_sent(body.get('sent'))
        hid = body.get('highlightId')
        checked = None if hid is not None else self._passage(body)
        with self._lock, self._write() as db:
            if hid is not None:
                row = self._own_highlight(db, book_id, hid)
                if row['deleted_at'] is not None:
                    raise Problem('unavailable', 'Unavailable.')
                highlight, made = self._changed(db, book_id, hid), False
            else:
                highlight = self._make_highlight(db, book_id, body, checked)
                made = not highlight.pop('duplicate')
            now, aid = self.clock(), 'ak_' + uuid.uuid4().hex
            db.execute("INSERT INTO asks(id, highlight_id, question, answer, model, sent, created_at, status, error, updated_at) VALUES (?,?,?,NULL,?,?,?,'pending',NULL,?)",
                       (aid, highlight['id'], question, model, sent, now, now))
            ask = self._ask(db.execute('SELECT * FROM asks WHERE id=?', (aid,)).fetchone())
            highlight['asks'] = self._asks_of(db, book_id, highlight_id=highlight['id']).get(highlight['id'], [])
        return {'ask': ask, 'highlight': highlight, 'highlightCreated': made}

    def update_ask(self, book_id: str, ask_id: str, body: Any) -> dict:
        """How a question ended: `{status:'done', answer, model?}`, `{status:'failed', error}` or `{status:'stopped'}`,
        from 'pending' only; or Retry, `{status:'pending', sent?, model?}`, from anything but 'done'. A saved answer
        is not changed."""
        self._need_store()
        body = body if isinstance(body, dict) else {}
        status = body.get('status')
        if status not in ASK_STATES:
            raise Problem('invalid_input', 'Unknown state.')
        answer = _clean_text(body.get('answer'), ANSWER_LIMIT, 'An answer') if status == 'done' else None
        if status == 'done' and answer is None:
            raise Problem('invalid_input', 'An answer is needed.')
        error = _clean_text(body.get('error'), ERROR_LIMIT, 'The reason') if status == 'failed' else None
        model = self._model(body.get('model'))
        sent = _clean_sent(body.get('sent')) if status == 'pending' else None
        with self._lock, self._write() as db:
            row = db.execute('SELECT a.*, h.book_id AS book, h.deleted_at AS gone FROM asks a JOIN highlights h ON h.id=a.highlight_id WHERE a.id=?',
                             (ask_id,)).fetchone() if isinstance(ask_id, str) and _ASK.fullmatch(ask_id) else None
            if not row or row['book'] != book_id or row['gone'] is not None or row['deleted_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            self._writable_book(db, book_id)
            if row['status'] == 'done' or (status != 'pending' and row['status'] != 'pending'):
                raise Problem('invalid_input', "That question isn't waiting for an answer.")
            now = self.clock()
            if status == 'pending':
                db.execute("UPDATE asks SET status='pending', answer=NULL, error=NULL, answered_at=NULL, sent=COALESCE(?, sent), model=COALESCE(?, model), updated_at=? WHERE id=?",
                           (sent, model, now, ask_id))
            else:
                db.execute('UPDATE asks SET status=?, answer=?, error=?, model=COALESCE(?, model), answered_at=?, updated_at=? WHERE id=?',
                           (status, answer, error, model, now if status == 'done' else None, now, ask_id))
            return self._ask(db.execute('SELECT * FROM asks WHERE id=?', (ask_id,)).fetchone())

    # --- trash, restore, delete, gc --------------------------------------------------------------
    def _set_trashed(self, book_id: str, trashed: bool) -> dict:
        self._check()
        if not self._present():
            raise Problem('unavailable', 'Unavailable.')
        with self._lock, self._write() as db:
            row = self._book(db, book_id)
            if (row['trashed_at'] is not None) != trashed:
                db.execute('UPDATE books SET trashed_at=? WHERE id=?', (self.clock() if trashed else None, book_id))
        return {'bookId': book_id, 'trashed': trashed}

    def trash(self, book_id: str) -> dict:
        return self._set_trashed(book_id, True)

    def restore(self, book_id: str) -> dict:
        return self._set_trashed(book_id, False)

    def delete(self, book_id: str) -> dict:
        """Remove a book that is in the Trash: its rows, its highlights and questions, and every file no
        other book refers to. Permanent."""
        self._check()
        if not self._present():
            raise Problem('unavailable', 'Unavailable.')
        with self._lock:
            with self._write() as db:
                row = self._book(db, book_id)
                if row['trashed_at'] is None:
                    raise Problem('invalid_input', 'Move the book to the Trash before deleting it.')
                db.execute('DELETE FROM books WHERE id=?', (book_id,))
                gone = [r[0] for r in db.execute('DELETE FROM blobs WHERE sha256 NOT IN (SELECT sha256 FROM book_blobs) RETURNING sha256')]
            for sha in gone:
                self._blob_path(sha).unlink(missing_ok=True)
            self._prune(gone)
        return {'bookId': book_id, 'deleted': True, 'filesRemoved': len(gone)}

    def gc(self, grace: float = GC_GRACE) -> dict:
        """Remove blob rows no book refers to, and files no row refers to (older than `grace` seconds,
        so a file written by an import still in flight is left alone)."""
        removed_rows, removed_files = 0, 0
        with self._lock:
            known: Optional[set] = None
            self._check()
            if self._present() and self.writable:
                with self._write() as db:
                    gone = [r[0] for r in db.execute('DELETE FROM blobs WHERE sha256 NOT IN (SELECT sha256 FROM book_blobs) RETURNING sha256')]
                    known = {r[0] for r in db.execute('SELECT sha256 FROM blobs')}
                removed_rows = len(gone)
            if known is None or not self.blobs_dir.is_dir():
                # No database, or one this code cannot write: nothing can say a file is unreferenced, so none is removed.
                return {'rows': removed_rows, 'files': 0}
            now = time.time()
            for folder in self.blobs_dir.iterdir():
                if not folder.is_dir() or folder.is_symlink() or not re.fullmatch(r'[0-9a-f]{2}', folder.name):
                    continue
                for path in folder.iterdir():
                    name = path.name
                    orphan = (_SHA.fullmatch(name) and name not in known) or name.startswith('.tmp-')
                    try:
                        old = now - path.lstat().st_mtime >= grace
                    except OSError:
                        continue
                    if orphan and old and (path.is_file() or path.is_symlink()):
                        path.unlink(missing_ok=True)
                        removed_files += 1
        return {'rows': removed_rows, 'files': removed_files}
