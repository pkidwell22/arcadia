"""Artifacts: placements, space instructions, and uploaded files in a profile-local store.

`drive.sqlite3` sits beside `pages.sqlite3` and `books.sqlite3` in the profile's workbench folder and
never modifies either of those stores. File blobs are content-addressed under `<files_dir>/<sha[:2]>/<sha>`.
Neither the database nor the files folder is created until the first Artifacts write or upload, so a profile
that never uses Artifacts gets no extra files on disk.
"""
from __future__ import annotations

import errno
import hashlib
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Optional

SCHEMA = 1
OPEN_KINDS = frozenset({'canvas', 'file'})
MAX_FILE_BYTES = 25 * 1024 * 1024        # 25 MiB
MAX_INSTRUCTIONS = 16_000                # characters
MAX_EXTRACTED_TEXT = 256 * 1024          # 256 KiB UTF-8 for FTS and previews
MAX_FILENAME = 180
MAX_TITLE = 180
MAX_PROVENANCE_BYTES = 4096

PLACEMENT_KINDS = ('page', 'canvas', 'book', 'file')
FILE_REASONS = ('upload', 'edit', 'proposal', 'restore')

EDITABLE_EXTS = frozenset({
    '.md', '.txt', '.csv', '.tsv', '.json', '.html', '.css',
    '.js', '.ts', '.py', '.yaml', '.yml', '.xml', '.sql', '.sh',
})
CODE_EXTS = frozenset({
    '.json', '.html', '.css', '.js', '.ts', '.py', '.yaml', '.yml', '.xml', '.sql', '.sh',
})
IMAGE_EXTS = frozenset({'.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'})
VIDEO_EXTS = frozenset({'.mp4', '.m4v', '.mov', '.webm'})

_EXT_MIME = {
    '.md': 'text/markdown',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.tsv': 'text/tab-separated-values',
    '.json': 'application/json',
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.ts': 'text/typescript',
    '.py': 'text/x-python',
    '.yaml': 'application/yaml',
    '.yml': 'application/yaml',
    '.xml': 'application/xml',
    '.sql': 'application/sql',
    '.sh': 'application/x-sh',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.m4v': 'video/x-m4v',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
}

_FILE_ID = re.compile(r'fl_[0-9a-f]{32}', re.ASCII)
_MIME = re.compile(r'[a-z0-9][a-z0-9.+-]{0,63}/[a-z0-9][a-z0-9.+-]{0,127}', re.ASCII)
_UNSAFE = re.compile(r'[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]')
_TEXT_CONTROL = re.compile(r'[\x00]')
_SHA = re.compile(r'[0-9a-f]{64}', re.ASCII)

READ_ONLY_TEXT = {
    'schema_newer': 'This Artifacts store was saved by a newer version of Hermes. It can be read here, not changed.',
    'integrity': "The Artifacts store didn't pass its integrity check. It can be read, not changed.",
    'unreadable': "The Artifacts store can't be opened by this version of Hermes. Nothing was changed.",
    'migration_failed': "The Artifacts store couldn't be upgraded, so it was left as it was. It can be read, not changed.",
}


class Problem(Exception):
    def __init__(self, code: str, message: str, **extra: Any):
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra

    def body(self) -> dict:
        return {'code': self.code, 'safeMessage': self.message, **self.extra}


def copy_file(source: Path, target: Path) -> None:
    """A copy that shares the original's blocks where the disk can (APFS), so a long film costs no time and no space
    until one of the two changes; an ordinary copy anywhere else."""
    if sys.platform == 'darwin':
        done = subprocess.run(['/bin/cp', '-c', str(source), str(target)], capture_output=True)
        if done.returncode == 0:
            return
        Path(target).unlink(missing_ok=True)
    shutil.copyfile(source, target)


def _cap_utf8(text: str, limit_bytes: int) -> str:
    raw = text.encode('utf-8')
    if len(raw) <= limit_bytes:
        return text
    return raw[:limit_bytes].decode('utf-8', errors='ignore')


def sanitize_filename(value: Any) -> str:
    """Validate and clean a plain filename: no path separators, no '..', no control chars, max 180 chars."""
    if not isinstance(value, str):
        raise Problem('invalid_input', 'A plain filename is required.')
    name = value.strip()
    if (not name or len(name) > MAX_FILENAME or '/' in name or '\\' in name
            or '..' in name or name in ('.', '..') or _UNSAFE.search(name)):
        raise Problem('invalid_input', f'Give the file a plain name up to {MAX_FILENAME} characters without path separators.')
    return name


def sanitize_title(value: Any, fallback: Optional[str] = None) -> str:
    if value is None and fallback is not None:
        return fallback[:MAX_TITLE]
    if not isinstance(value, str) or not value.strip() or len(value) > MAX_TITLE or _UNSAFE.search(value):
        raise Problem('invalid_input', f'Give it a plain title of up to {MAX_TITLE} characters.')
    return value.strip()


def infer_mime(filename: str, provided: Any = None) -> str:
    ext = Path(filename).suffix.lower()
    inferred = _EXT_MIME.get(ext, 'application/octet-stream')
    if isinstance(provided, str):
        cleaned = provided.split(';', 1)[0].strip().lower()
        if cleaned and cleaned != 'application/octet-stream' and _MIME.fullmatch(cleaned):
            return cleaned
    return inferred


def file_subtype(filename: str, mime: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext == '.pdf' or mime == 'application/pdf':
        return 'pdf'
    if ext in IMAGE_EXTS or mime.startswith('image/'):
        return 'image'
    if ext in VIDEO_EXTS:
        return 'video'
    if ext == '.md' or mime == 'text/markdown':
        return 'markdown'
    if ext in ('.csv', '.tsv') or mime in ('text/csv', 'text/tab-separated-values'):
        return 'csv'
    if ext in CODE_EXTS:
        return 'code'
    if ext == '.txt' or mime.startswith('text/'):
        return 'text'
    return 'file'


def _extract_pdf_text(data: bytes) -> str:
    try:
        try:
            import pypdf  # type: ignore
            reader = pypdf.PdfReader(io.BytesIO(data))
            chunks, total = [], 0
            for page in reader.pages:
                txt = page.extract_text() or ''
                if txt:
                    chunks.append(txt)
                    total += len(txt)
                    if total >= MAX_EXTRACTED_TEXT:
                        break
            return _cap_utf8('\n'.join(chunks), MAX_EXTRACTED_TEXT)
        except ImportError:
            pass
        try:
            import fitz  # type: ignore
            doc = fitz.open(stream=data, filetype='pdf')
            try:
                chunks, total = [], 0
                for page in doc:
                    txt = page.get_text() or ''
                    if txt:
                        chunks.append(txt)
                        total += len(txt)
                        if total >= MAX_EXTRACTED_TEXT:
                            break
                return _cap_utf8('\n'.join(chunks), MAX_EXTRACTED_TEXT)
            finally:
                doc.close()
        except ImportError:
            pass
    except Exception:
        return ''
    return ''


def _extract_content(filename: str, mime: str, data: bytes) -> tuple[int, Optional[str], str]:
    """Return (editable, content_text, extracted_text) for uploaded bytes."""
    ext = Path(filename).suffix.lower()
    if ext in EDITABLE_EXTS:
        try:
            decoded = data.decode('utf-8')
        except UnicodeDecodeError:
            return 0, None, ''
        if '\x00' in decoded:
            return 0, None, ''
        normalized = decoded.replace('\r\n', '\n').replace('\r', '\n')
        return 1, normalized, _cap_utf8(normalized, MAX_EXTRACTED_TEXT)
    if ext == '.pdf' or mime == 'application/pdf':
        return 0, None, _extract_pdf_text(data)
    if ext in IMAGE_EXTS or mime.startswith('image/'):
        return 0, None, ''
    return 0, None, ''


def _clean_provenance(value: Any) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise Problem('invalid_input', 'The change record is not valid.')
    try:
        encoded = json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    except (TypeError, ValueError):
        raise Problem('invalid_input', 'The change record is not valid.')
    if len(encoded.encode('utf-8')) > MAX_PROVENANCE_BYTES:
        raise Problem('invalid_input', 'The change record is too large.')
    return encoded


def _connect_read_only(path: Path):
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(str(path))
    db = sqlite3.connect(f'{path.resolve().as_uri()}?mode=rw', uri=True, timeout=5)
    db.execute('PRAGMA query_only=ON')
    return db


def backup_file(source: Path, destination: Path) -> Path:
    """Consistent copy through SQLite's backup API. Never overwrites an existing file."""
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
    CREATE TABLE placements(
      kind TEXT NOT NULL CHECK(kind IN ('page','canvas','book','file')),
      target_id TEXT NOT NULL,
      folder_id TEXT,
      starred INTEGER NOT NULL DEFAULT 0,
      star_order INTEGER,
      pinned_context INTEGER NOT NULL DEFAULT 0,
      sort_key INTEGER NOT NULL DEFAULT 0,
      updated_at REAL NOT NULL,
      PRIMARY KEY(kind, target_id));
    CREATE INDEX placements_folder ON placements(folder_id, kind, sort_key);
    CREATE INDEX placements_starred ON placements(starred, star_order);
    CREATE INDEX placements_context ON placements(pinned_context, folder_id);
    CREATE TABLE space_settings(
      node_id TEXT PRIMARY KEY,
      instructions TEXT NOT NULL DEFAULT '',
      updated_at REAL NOT NULL);
    CREATE TABLE drive_files(
      id TEXT PRIMARY KEY,
      folder_id TEXT,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      editable INTEGER NOT NULL DEFAULT 0,
      head_version INTEGER NOT NULL DEFAULT 1,
      extracted_text TEXT NOT NULL DEFAULT '',
      created_at REAL NOT NULL,
      updated_at REAL NOT NULL,
      trashed_at REAL);
    CREATE INDEX drive_files_folder ON drive_files(folder_id, trashed_at, updated_at);
    CREATE INDEX drive_files_trashed ON drive_files(trashed_at, updated_at);
    CREATE TABLE file_revisions(
      file_id TEXT NOT NULL REFERENCES drive_files(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      content_text TEXT,
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT 'upload',
      provenance TEXT,
      created_at REAL NOT NULL,
      PRIMARY KEY(file_id, version))
    '''
    for statement in statements.split(';'):
        if statement.strip():
            db.execute(statement)
    try:
        db.execute("CREATE VIRTUAL TABLE file_fts USING fts5(file_id UNINDEXED, title, filename, body, tokenize='unicode61')")
    except sqlite3.OperationalError:
        pass


MIGRATIONS: dict = {1: _schema_v1}


class DriveStore:
    """Profile-local Artifacts store. Created lazily on the first write or upload."""

    def __init__(self, path: Path, files_dir: Path, clock: Callable[[], float] = time.time):
        self.path, self.files_dir, self.clock = Path(path), Path(files_dir), clock
        self.writable, self.readable, self.read_only_reason = True, True, None
        self.store_version, self.journal, self.fts, self.backups = None, None, True, []
        self._opened = False
        self._lock = threading.RLock()
        self._check()

    # --- lifecycle and schema --------------------------------------------------
    def _present(self) -> bool:
        return self.path.exists() and self.path.stat().st_size > 0

    def _check(self):
        if self._opened or not self._present():
            return
        self._opened = True
        try:
            with self._connect() as db:
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version > SCHEMA:
                    self.writable, self.read_only_reason = False, 'schema_newer'
                elif version == 0:
                    raise sqlite3.DatabaseError('not a drive store')
                elif version < SCHEMA:
                    try:
                        self._migrate(db, version)
                        version = SCHEMA
                    except Exception:
                        self.writable, self.read_only_reason = False, 'migration_failed'
                elif db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    self.writable, self.read_only_reason = False, 'integrity'
                self.store_version = version
                self.fts = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='file_fts'").fetchone())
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
        if self._present():
            self._check()
            return
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        try:
            with self._connect(create=True) as db:
                if db.execute('SELECT COUNT(*) FROM sqlite_master').fetchone()[0] or db.execute('PRAGMA user_version').fetchone()[0]:
                    raise Problem('busy', 'The Artifacts store changed while it was being made. Try again.')
                if sqlite3.sqlite_version_info >= (3, 51, 3):
                    try:
                        db.execute('PRAGMA journal_mode=WAL')
                    except sqlite3.OperationalError:
                        pass
                self._steps(db)
                self.journal = db.execute('PRAGMA journal_mode').fetchone()[0]
                self.fts = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='file_fts'").fetchone())
        except BaseException:
            self._remove_if_empty()
            raise
        self._opened, self.store_version = True, SCHEMA

    def _remove_if_empty(self):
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
        raise Problem('read_only', READ_ONLY_TEXT.get(self.read_only_reason, 'Changes are off for this store.'), reason=self.read_only_reason)

    @contextmanager
    def _read(self):
        self._check()
        if not self.readable:
            raise Problem('unavailable', READ_ONLY_TEXT['unreadable'], reason=self.read_only_reason)
        if not self._present():
            yield None
            return
        with self._connect() as db:
            yield db

    @contextmanager
    def _write(self, ensure_created: bool = True):
        self._check()
        if not self.writable:
            self._refuse_write()
        if ensure_created and not self._present():
            self._create()
        elif not self._present():
            raise Problem('unavailable', 'Unavailable.')
        with self._connect() as db:
            try:
                db.execute('BEGIN IMMEDIATE')
            except sqlite3.OperationalError:
                raise Problem('busy', 'The Artifacts store is busy. Try again.')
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

    def capabilities(self) -> dict:
        self._check()
        caps = []
        if self.writable:
            caps = ['drive.v1', 'drive.files.v1', 'drive.spaces.v1']
        elif self.readable:
            caps = ['drive.v1']
        return {
            'storeSchema': self.store_version or SCHEMA,
            'created': self.path.exists(),
            'readOnly': not self.writable,
            'readOnlyReason': self.read_only_reason,
            'capabilities': caps,
            'limits': {'fileBytes': MAX_FILE_BYTES, 'instructionsChars': MAX_INSTRUCTIONS},
        }

    # --- content-addressed blobs -----------------------------------------------
    def _blob_path(self, sha: str) -> Path:
        return self.files_dir / sha[:2] / sha

    @staticmethod
    def _hash_path(path: Path) -> str:
        digest = hashlib.sha256()
        with open(path, 'rb') as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b''):
                digest.update(chunk)
        return digest.hexdigest()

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

    def _put_blob(self, data: bytes) -> tuple[str, bool]:
        """Write blob atomically; returns (sha256, created_new)."""
        sha = hashlib.sha256(data).hexdigest()
        target = self._blob_path(sha)
        if target.is_file() and not target.is_symlink() and target.stat().st_size == len(data) and self._hash_path(target) == sha:
            return sha, False
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, temp = tempfile.mkstemp(prefix='.tmp-', dir=str(target.parent))
        try:
            with os.fdopen(fd, 'wb') as out:
                out.write(data)
                out.flush()
                os.fsync(out.fileno())
            os.replace(temp, target)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise
        self._fsync_dir(target.parent)
        return sha, True

    def _put_blob_from(self, source: Path) -> tuple[str, int, bool]:
        """_put_blob for a file of any size: copied, never held in memory. Returns (sha256, bytes, created_new)."""
        self.files_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self._sweep()
        temp = self.files_dir / f'.tmp-{uuid.uuid4().hex}'
        try:
            copy_file(source, temp)
            os.chmod(temp, 0o600)
            sha, size = self._hash_path(temp), temp.stat().st_size
            target = self._blob_path(sha)
            if target.is_file() and not target.is_symlink() and target.stat().st_size == size:
                return sha, size, False
            target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with open(temp, 'rb') as handle:
                os.fsync(handle.fileno())
            os.replace(temp, target)
            self._fsync_dir(target.parent)
            return sha, size, True
        except OSError as error:
            if error.errno == errno.ENOSPC:
                raise Problem('no_room', "There isn't enough room on the disk for this film. Nothing was changed.")
            raise Problem('unavailable', "The file couldn't be copied into Artifacts. Nothing was changed.")
        finally:
            temp.unlink(missing_ok=True)

    def _read_blob(self, sha: str) -> bytes:
        if not isinstance(sha, str) or not _SHA.fullmatch(sha):
            raise Problem('blob_missing', "This file's data is missing.")
        path = self._blob_path(sha)
        try:
            if path.is_symlink() or not path.is_file():
                raise OSError('missing')
            data = path.read_bytes()
        except OSError:
            raise Problem('blob_missing', "This file's data is missing.")
        if hashlib.sha256(data).hexdigest() != sha:
            raise Problem('blob_missing', "This file's data did not pass its integrity check.")
        return data

    def _prune_unused(self, shas) -> int:
        """Remove bytes no file and no version uses. The gateway and the agents' scripts save at the same time, so this is
        looked up and done under the store's own write lock. If that cannot be had the bytes stay: they cost room, no more."""
        shas = set(shas)
        if not self._present():
            for sha in shas:
                self._prune_blob(sha)
            return len(shas)
        try:
            with self._write(ensure_created=False) as db:
                gone = self._unused(db, shas)
                for sha in gone:
                    self._prune_blob(sha)
                return len(gone)
        except (Problem, sqlite3.Error):
            return 0

    def _ensure_blob(self, sha: str, again: Callable[[], Any]) -> None:
        """Asked inside the write that will use the bytes: another program may have removed them since they were put there."""
        if not self._blob_path(sha).is_file():
            again()

    def _sweep(self) -> None:
        """A copy whose program was killed. Its age is when it was made here: a cloned file keeps its original's dates."""
        for left in self.files_dir.glob('.tmp-*'):
            try:
                if time.time() - left.stat().st_ctime > 6 * 3600:
                    left.unlink()
            except OSError:
                pass

    def _prune_blob(self, sha: str) -> None:
        path = self._blob_path(sha)
        path.unlink(missing_ok=True)
        for beside in path.parent.glob(f'{sha}.*'):       # what videos_store.py keeps with a film
            beside.unlink(missing_ok=True)
        for folder in (path.parent, self.files_dir):
            try:
                folder.rmdir()
            except OSError:
                pass

    # --- FTS indexing ----------------------------------------------------------
    def _index_file(self, db, file_id: str, title: Optional[str], filename: Optional[str], body: Optional[str]):
        if not self.fts:
            return
        db.execute('DELETE FROM file_fts WHERE file_id=?', (file_id,))
        if title is not None:
            db.execute('INSERT INTO file_fts(file_id, title, filename, body) VALUES (?,?,?,?)',
                       (file_id, title, filename or '', body or ''))

    # --- placements ------------------------------------------------------------
    @staticmethod
    def _check_kind(kind: Any) -> str:
        if not isinstance(kind, str) or kind not in PLACEMENT_KINDS:
            raise Problem('invalid_input', 'Unknown item kind.')
        return kind

    @staticmethod
    def _check_target_id(target_id: Any) -> str:
        if not isinstance(target_id, str) or not target_id or len(target_id) > 120 or _UNSAFE.search(target_id):
            raise Problem('invalid_input', 'Invalid item ID.')
        return target_id

    def all_placements(self) -> dict[tuple[str, str], dict]:
        with self._read() as db:
            if db is None:
                return {}
            rows = db.execute('SELECT * FROM placements').fetchall()
            return {
                (r['kind'], r['target_id']): {
                    'folderId': r['folder_id'],
                    'starred': bool(r['starred']),
                    'starOrder': r['star_order'],
                    'pinnedContext': bool(r['pinned_context']),
                    'sortKey': r['sort_key'],
                    'updatedAt': r['updated_at'],
                }
                for r in rows
            }

    def set_placement(self, kind: str, target_id: str, folder_id: Optional[str]) -> dict:
        kind = self._check_kind(kind)
        target_id = self._check_target_id(target_id)
        with self._lock, self._write() as db:
            now = self.clock()
            if kind == 'file':
                row = self._file_row(db, target_id)
                if row['trashed_at'] is not None:
                    raise Problem('unavailable', 'Restore the file from the Trash first.')
                db.execute('UPDATE drive_files SET folder_id=?, updated_at=? WHERE id=?', (folder_id, now, target_id))
            db.execute(
                '''INSERT INTO placements(kind, target_id, folder_id, updated_at) VALUES (?,?,?,?)
                   ON CONFLICT(kind, target_id) DO UPDATE SET folder_id=excluded.folder_id, updated_at=excluded.updated_at''',
                (kind, target_id, folder_id, now),
            )
            return {'kind': kind, 'id': target_id, 'folderId': folder_id, 'updatedAt': now}

    def set_starred(self, kind: str, target_id: str, starred: bool) -> dict:
        kind = self._check_kind(kind)
        target_id = self._check_target_id(target_id)
        flag = 1 if starred else 0
        with self._lock, self._write() as db:
            now = self.clock()
            if kind == 'file':
                row = self._file_row(db, target_id)
                if row['trashed_at'] is not None:
                    raise Problem('unavailable', 'Unavailable.')
            order = db.execute('SELECT COALESCE(MAX(star_order),0)+1 FROM placements').fetchone()[0] if flag else None
            db.execute(
                '''INSERT INTO placements(kind, target_id, starred, star_order, updated_at) VALUES (?,?,?,?,?)
                   ON CONFLICT(kind, target_id) DO UPDATE SET
                     starred=excluded.starred,
                     star_order=CASE WHEN excluded.starred=1 THEN COALESCE(placements.star_order, excluded.star_order) ELSE NULL END,
                     updated_at=excluded.updated_at''',
                (kind, target_id, flag, order, now),
            )
            return {'kind': kind, 'id': target_id, 'starred': bool(starred), 'updatedAt': now}

    def set_pinned_context(self, kind: str, target_id: str, pinned: bool) -> dict:
        kind = self._check_kind(kind)
        target_id = self._check_target_id(target_id)
        flag = 1 if pinned else 0
        with self._lock, self._write() as db:
            now = self.clock()
            if kind == 'file':
                row = self._file_row(db, target_id)
                if row['trashed_at'] is not None:
                    raise Problem('unavailable', 'Unavailable.')
            db.execute(
                '''INSERT INTO placements(kind, target_id, pinned_context, updated_at) VALUES (?,?,?,?)
                   ON CONFLICT(kind, target_id) DO UPDATE SET pinned_context=excluded.pinned_context, updated_at=excluded.updated_at''',
                (kind, target_id, flag, now),
            )
            return {'kind': kind, 'id': target_id, 'pinned': bool(pinned), 'updatedAt': now}

    # --- when a thing was last opened --------------------------------------------
    # Files (sites and films too) and canvases; docs and books keep it in their own stores. The table stands beside
    # the numbered schema and is made with the first opening. The store's version stays as it is on purpose: site.py and
    # video.py load this file while an older gateway may still be running, and a newer version would turn that read-only.
    @staticmethod
    def _has_opens(db) -> bool:
        return bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='item_opens'").fetchone())

    def all_opens(self) -> dict[tuple[str, str], float]:
        with self._read() as db:
            if db is None or not self._has_opens(db):
                return {}
            return {(r['kind'], r['target_id']): r['opened_at'] for r in db.execute('SELECT kind, target_id, opened_at FROM item_opens')}

    def record_open(self, kind: str, target_id: str) -> dict:
        """Called once a thing is on screen, never from a list, a card or a search. It is no change to the thing."""
        if kind not in OPEN_KINDS:
            raise Problem('invalid_input', 'Unknown item kind.')
        target_id = self._check_target_id(target_id)
        with self._lock, self._write() as db:
            now = self.clock()
            db.execute('''CREATE TABLE IF NOT EXISTS item_opens(
                            kind TEXT NOT NULL, target_id TEXT NOT NULL, opened_at REAL NOT NULL, PRIMARY KEY(kind, target_id))''')
            db.execute('''INSERT INTO item_opens(kind, target_id, opened_at) VALUES (?,?,?)
                          ON CONFLICT(kind, target_id) DO UPDATE SET opened_at=excluded.opened_at''', (kind, target_id, now))
            return {'kind': kind, 'id': target_id, 'openedAt': now}

    # --- space instructions ----------------------------------------------------
    def all_space_instructions(self) -> dict[str, dict]:
        with self._read() as db:
            if db is None:
                return {}
            rows = db.execute('SELECT node_id, instructions, updated_at FROM space_settings').fetchall()
            return {r['node_id']: {'instructions': r['instructions'], 'updatedAt': r['updated_at']} for r in rows}

    def get_space_instructions(self, node_id: str) -> dict:
        with self._read() as db:
            if db is None:
                return {'nodeId': node_id, 'instructions': '', 'updatedAt': None}
            row = db.execute('SELECT instructions, updated_at FROM space_settings WHERE node_id=?', (node_id,)).fetchone()
            if not row:
                return {'nodeId': node_id, 'instructions': '', 'updatedAt': None}
            return {'nodeId': node_id, 'instructions': row['instructions'], 'updatedAt': row['updated_at']}

    def set_space_instructions(self, node_id: str, instructions: Any) -> dict:
        if not isinstance(instructions, str) or _TEXT_CONTROL.search(instructions):
            raise Problem('invalid_input', 'Space instructions must be plain text.')
        text = instructions.replace('\r\n', '\n').replace('\r', '\n')
        if len(text) > MAX_INSTRUCTIONS:
            raise Problem('size_limit', f'Space instructions can be at most {MAX_INSTRUCTIONS:,} characters.', limit=MAX_INSTRUCTIONS)
        with self._lock, self._write() as db:
            now = self.clock()
            db.execute(
                '''INSERT INTO space_settings(node_id, instructions, updated_at) VALUES (?,?,?)
                   ON CONFLICT(node_id) DO UPDATE SET instructions=excluded.instructions, updated_at=excluded.updated_at''',
                (node_id, text, now),
            )
            return {'nodeId': node_id, 'instructions': text, 'updatedAt': now}

    # --- drive files -----------------------------------------------------------
    @staticmethod
    def _file_row(db, file_id: Any):
        row = db.execute('SELECT * FROM drive_files WHERE id=?', (file_id,)).fetchone() \
            if db is not None and isinstance(file_id, str) and _FILE_ID.fullmatch(file_id) else None
        if not row:
            raise Problem('unavailable', 'Unavailable.')
        return row

    @staticmethod
    def _file_summary(row, placement: Optional[dict] = None) -> dict:
        pl = placement or {}
        return {
            'id': row['id'],
            'kind': 'file',
            'subtype': file_subtype(row['filename'], row['mime']),
            'folderId': pl.get('folderId') if 'folderId' in pl else row['folder_id'],
            'title': row['title'],
            'filename': row['filename'],
            'mime': row['mime'],
            'sizeBytes': row['size_bytes'],
            'sha256': row['sha256'],
            'editable': bool(row['editable']),
            'headVersion': row['head_version'],
            'starred': bool(pl.get('starred', False)),
            'pinnedContext': bool(pl.get('pinnedContext', False)),
            'createdAt': row['created_at'],
            'updatedAt': row['updated_at'],
            'trashed': row['trashed_at'] is not None,
            'trashedAt': row['trashed_at'],
            'route': f"/drive?file={row['id']}",
        }

    def require_file(self, file_id: str, allow_trashed: bool = False) -> dict:
        with self._read() as db:
            row = self._file_row(db, file_id)
            if not allow_trashed and row['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            return self._file_summary(row)

    def upload_file(self, filename: Any, data: bytes, title: Any = None, mime: Any = None, folder_id: Optional[str] = None) -> dict:
        clean_name = sanitize_filename(filename)
        if not isinstance(data, (bytes, bytearray)):
            raise Problem('invalid_input', 'File bytes are required.')
        raw = bytes(data)
        if len(raw) > MAX_FILE_BYTES:
            raise Problem('size_limit', f'Files can be at most {MAX_FILE_BYTES // (1024 * 1024)} MiB.', limit=MAX_FILE_BYTES)
        clean_title = sanitize_title(title, fallback=clean_name)
        clean_mime = infer_mime(clean_name, mime)
        editable, content_text, extracted = _extract_content(clean_name, clean_mime, raw)
        with self._lock:
            self._check()
            if not self.writable:
                self._refuse_write()
            sha, created_blob = self._put_blob(raw)
            file_id = 'fl_' + uuid.uuid4().hex
            try:
                with self._write() as db:
                    self._ensure_blob(sha, lambda: self._put_blob(raw))
                    now = self.clock()
                    db.execute(
                        '''INSERT INTO drive_files(id, folder_id, title, filename, mime, size_bytes, sha256,
                           editable, head_version, extracted_text, created_at, updated_at, trashed_at)
                           VALUES (?,?,?,?,?,?,?,?,1,?,?,?,NULL)''',
                        (file_id, folder_id, clean_title, clean_name, clean_mime, len(raw), sha, editable, extracted, now, now),
                    )
                    db.execute(
                        '''INSERT INTO file_revisions(file_id, version, title, content_text, sha256, size_bytes, reason, provenance, created_at)
                           VALUES (?,1,?,?,?,?,'upload',NULL,?)''',
                        (file_id, clean_title, content_text, sha, len(raw), now),
                    )
                    if folder_id is not None:
                        db.execute(
                            '''INSERT INTO placements(kind, target_id, folder_id, updated_at) VALUES ('file',?,?,?)
                               ON CONFLICT(kind, target_id) DO UPDATE SET folder_id=excluded.folder_id, updated_at=excluded.updated_at''',
                            (file_id, folder_id, now),
                        )
                    self._index_file(db, file_id, clean_title, clean_name, extracted)
                    row = db.execute('SELECT * FROM drive_files WHERE id=?', (file_id,)).fetchone()
                    return {'file': self._file_summary(row)}
            except BaseException:
                if created_blob:
                    self._prune_unused([sha])
                raise

    # --- films: bytes that are copied in, never read whole -----------------------
    @staticmethod
    def _unused(db, shas) -> list[str]:
        return [sha for sha in shas if not (
            db.execute('SELECT 1 FROM drive_files WHERE sha256=? LIMIT 1', (sha,)).fetchone()
            or db.execute('SELECT 1 FROM file_revisions WHERE sha256=? LIMIT 1', (sha,)).fetchone())]

    def add_media(self, path: Path, filename: Any, title: Any = None, folder_id: Optional[str] = None, provenance: Any = None) -> dict:
        clean_name = sanitize_filename(filename)
        clean_title, prov = sanitize_title(title, fallback=Path(clean_name).stem), _clean_provenance(provenance)
        with self._lock:
            self._check()
            if not self.writable:
                self._refuse_write()
            sha, size, created = self._put_blob_from(path)
            file_id = 'fl_' + uuid.uuid4().hex
            try:
                with self._write() as db:
                    self._ensure_blob(sha, lambda: self._put_blob_from(path))
                    now = self.clock()
                    db.execute(
                        '''INSERT INTO drive_files(id, folder_id, title, filename, mime, size_bytes, sha256,
                           editable, head_version, extracted_text, created_at, updated_at, trashed_at)
                           VALUES (?,?,?,?,?,?,?,0,1,'',?,?,NULL)''',
                        (file_id, folder_id, clean_title, clean_name, infer_mime(clean_name, None), size, sha, now, now))
                    db.execute(
                        '''INSERT INTO file_revisions(file_id, version, title, content_text, sha256, size_bytes, reason, provenance, created_at)
                           VALUES (?,1,?,NULL,?,?,'upload',?,?)''', (file_id, clean_title, sha, size, prov, now))
                    if folder_id is not None:
                        db.execute(
                            '''INSERT INTO placements(kind, target_id, folder_id, updated_at) VALUES ('file',?,?,?)
                               ON CONFLICT(kind, target_id) DO UPDATE SET folder_id=excluded.folder_id, updated_at=excluded.updated_at''',
                            (file_id, folder_id, now))
                    self._index_file(db, file_id, clean_title, clean_name, '')
                    return {'file': self._file_summary(self._file_row(db, file_id))}
            except BaseException:
                if created:
                    self._prune_unused([sha])
                raise

    def commit_media(self, file_id: str, expected_version: Any, path: Path, filename: Any = None, provenance: Any = None,
                     drop: Callable[[dict], bool] = lambda provenance: False) -> dict:
        """A new version of a film. `drop` is asked, with what each earlier version was saved with, whether it goes now."""
        prov = _clean_provenance(provenance)
        clean_name = sanitize_filename(filename) if filename is not None else None
        with self._lock:
            self._check()
            if not self.writable:
                self._refuse_write()
            sha, size, created = self._put_blob_from(path)
            gone: list[str] = []
            try:
                with self._write(ensure_created=False) as db:
                    row = self._file_row(db, file_id)
                    if row['trashed_at'] is not None:
                        raise Problem('unavailable', 'Restore the film from the Trash first.')
                    if type(expected_version) is not int or expected_version != row['head_version']:
                        raise Problem('stale_base', 'A newer version was saved. Look at it before saving over it.', currentVersion=row['head_version'])
                    rows = db.execute('SELECT version, sha256, provenance FROM file_revisions WHERE file_id=?', (file_id,)).fetchall()
                    dropped = [r for r in rows if drop(json.loads(r['provenance']) if r['provenance'] else {})]
                    if sha == row['sha256'] and row['head_version'] not in {r['version'] for r in dropped}:
                        return {'version': row['head_version'], 'unchanged': True, 'file': self._file_summary(row)}
                    self._ensure_blob(sha, lambda: self._put_blob_from(path))
                    version, now, name = row['head_version'] + 1, self.clock(), clean_name or row['filename']
                    for r in dropped:
                        db.execute('DELETE FROM file_revisions WHERE file_id=? AND version=?', (file_id, r['version']))
                    db.execute(
                        '''INSERT INTO file_revisions(file_id, version, title, content_text, sha256, size_bytes, reason, provenance, created_at)
                           VALUES (?,?,?,NULL,?,?,'edit',?,?)''', (file_id, version, row['title'], sha, size, prov, now))
                    db.execute('UPDATE drive_files SET filename=?, mime=?, size_bytes=?, sha256=?, head_version=?, updated_at=? WHERE id=?',
                               (name, infer_mime(name, None), size, sha, version, now, file_id))
                    gone = self._unused(db, {r['sha256'] for r in dropped})
                    out = {'version': version, 'unchanged': False, 'file': self._file_summary(self._file_row(db, file_id))}
            except BaseException:
                if created:
                    self._prune_unused([sha])
                raise
            self._prune_unused(gone)
            return out

    def list_files(self, trashed: bool = False) -> list[dict]:
        with self._read() as db:
            if db is None:
                return []
            where = 'trashed_at IS NOT NULL ORDER BY trashed_at DESC, id' if trashed else 'trashed_at IS NULL ORDER BY updated_at DESC, id'
            rows = db.execute(f'SELECT * FROM drive_files WHERE {where} LIMIT 2000').fetchall()
            placements = {
                r['target_id']: {
                    'folderId': r['folder_id'],
                    'starred': bool(r['starred']),
                    'starOrder': r['star_order'],
                    'pinnedContext': bool(r['pinned_context']),
                }
                for r in db.execute("SELECT * FROM placements WHERE kind='file'")
            }
            return [self._file_summary(r, placements.get(r['id'])) for r in rows]

    def get_file(self, file_id: str) -> dict:
        with self._read() as db:
            row = self._file_row(db, file_id)
            pl_row = db.execute("SELECT * FROM placements WHERE kind='file' AND target_id=?", (file_id,)).fetchone()
            pl = {
                'folderId': pl_row['folder_id'],
                'starred': bool(pl_row['starred']),
                'pinnedContext': bool(pl_row['pinned_context']),
            } if pl_row else None
            summary = self._file_summary(row, pl)
            rev_rows = db.execute(
                'SELECT version, title, sha256, size_bytes, reason, provenance, created_at FROM file_revisions WHERE file_id=? ORDER BY version DESC',
                (file_id,),
            ).fetchall()
            head_rev = db.execute(
                'SELECT content_text FROM file_revisions WHERE file_id=? AND version=?',
                (file_id, row['head_version']),
            ).fetchone()
            text = head_rev['content_text'] if (row['editable'] and head_rev and head_rev['content_text'] is not None) else row['extracted_text']
            revisions = [
                {
                    'version': r['version'],
                    'title': r['title'],
                    'sha256': r['sha256'],
                    'sizeBytes': r['size_bytes'],
                    'reason': r['reason'],
                    'provenance': json.loads(r['provenance']) if r['provenance'] else None,
                    'createdAt': r['created_at'],
                    'current': r['version'] == row['head_version'],
                }
                for r in rev_rows
            ]
            return {**summary, 'file': dict(summary), 'text': text, 'revisions': revisions}

    def get_file_content(self, file_id: str) -> tuple[bytes, str, str, str]:
        with self._read() as db:
            row = self._file_row(db, file_id)
            sha, mime, filename = row['sha256'], row['mime'], row['filename']
            if row['size_bytes'] > MAX_FILE_BYTES:
                raise Problem('size_limit', 'This file is too large to be read at once.', limit=MAX_FILE_BYTES)
        return self._read_blob(sha), mime, filename, sha

    def list_file_revisions(self, file_id: str) -> dict:
        with self._read() as db:
            row = self._file_row(db, file_id)
            revs = db.execute(
                'SELECT version, title, sha256, size_bytes, reason, provenance, created_at FROM file_revisions WHERE file_id=? ORDER BY version DESC',
                (file_id,),
            ).fetchall()
            return {
                'fileId': file_id,
                'headVersion': row['head_version'],
                'editable': bool(row['editable']),
                'revisions': [
                    {
                        'version': r['version'],
                        'title': r['title'],
                        'sha256': r['sha256'],
                        'sizeBytes': r['size_bytes'],
                        'reason': r['reason'],
                        'provenance': json.loads(r['provenance']) if r['provenance'] else None,
                        'createdAt': r['created_at'],
                        'current': r['version'] == row['head_version'],
                    }
                    for r in revs
                ],
            }

    @staticmethod
    def _parse_version(version: Any, head_version: int) -> int:
        if version == 'head':
            return head_version
        if type(version) is int:
            num = version
        elif isinstance(version, str):
            raw = version[1:] if version.startswith('v') else version
            if not raw.isascii() or not raw.isdigit() or len(raw) > 6:
                raise Problem('missing_revision', 'This version is unavailable.')
            num = int(raw)
        else:
            raise Problem('missing_revision', 'This version is unavailable.')
        if num < 1 or num > head_version:
            raise Problem('missing_revision', 'This version is unavailable.')
        return num

    def get_file_revision(self, file_id: str, version: Any) -> dict:
        with self._read() as db:
            row = self._file_row(db, file_id)
            num = self._parse_version(version, row['head_version'])
            rev = db.execute('SELECT * FROM file_revisions WHERE file_id=? AND version=?', (file_id, num)).fetchone()
            if not rev:
                raise Problem('missing_revision', 'This version is unavailable.')
            text = rev['content_text'] if rev['content_text'] is not None else (row['extracted_text'] if num == row['head_version'] else '')
            return {
                'fileId': file_id,
                'version': rev['version'],
                'headVersion': row['head_version'],
                'current': rev['version'] == row['head_version'],
                'title': rev['title'],
                'text': text,
                'sha256': rev['sha256'],
                'sizeBytes': rev['size_bytes'],
                'reason': rev['reason'],
                'provenance': json.loads(rev['provenance']) if rev['provenance'] else None,
                'createdAt': rev['created_at'],
            }

    def commit_file(self, file_id: str, expected_version: Any, text: Any, title: Any = None,
                    reason: Any = 'edit', provenance: Any = None) -> dict:
        if type(expected_version) is not int or expected_version < 1:
            raise Problem('invalid_input', 'An expected version number is required.')
        if not isinstance(text, str) or _TEXT_CONTROL.search(text):
            raise Problem('invalid_input', 'File text must be valid UTF-8 text.')
        normalized = text.replace('\r\n', '\n').replace('\r', '\n')
        raw = normalized.encode('utf-8')
        if len(raw) > MAX_FILE_BYTES:
            raise Problem('size_limit', f'Files can be at most {MAX_FILE_BYTES // (1024 * 1024)} MiB.', limit=MAX_FILE_BYTES)
        clean_reason = reason if isinstance(reason, str) and reason in FILE_REASONS else 'edit'
        clean_prov = _clean_provenance(provenance)
        with self._lock:
            self._check()
            if not self.writable:
                self._refuse_write()
            sha, created_blob = self._put_blob(raw)
            try:
                with self._write(ensure_created=False) as db:
                    row = self._file_row(db, file_id)
                    if row['trashed_at'] is not None:
                        raise Problem('unavailable', 'Restore the file from the Trash before editing it.')
                    if not row['editable']:
                        raise Problem('invalid_input', 'This file type cannot be edited as text.')
                    if expected_version != row['head_version']:
                        raise Problem('stale_base', 'A newer version was saved. Reload before saving.', currentVersion=row['head_version'])
                    new_title = sanitize_title(title) if title is not None else row['title']
                    if sha == row['sha256'] and new_title == row['title']:
                        return {
                            'fileId': file_id,
                            'version': row['head_version'],
                            'headVersion': row['head_version'],
                            'title': row['title'],
                            'sha256': row['sha256'],
                            'sizeBytes': row['size_bytes'],
                            'reason': clean_reason,
                            'unchanged': True,
                            'file': self._file_summary(row),
                        }
                    self._ensure_blob(sha, lambda: self._put_blob(raw))
                    new_version = row['head_version'] + 1
                    extracted = _cap_utf8(normalized, MAX_EXTRACTED_TEXT)
                    now = self.clock()
                    db.execute(
                        '''INSERT INTO file_revisions(file_id, version, title, content_text, sha256, size_bytes, reason, provenance, created_at)
                           VALUES (?,?,?,?,?,?,?,?,?)''',
                        (file_id, new_version, new_title, normalized, sha, len(raw), clean_reason, clean_prov, now),
                    )
                    db.execute(
                        '''UPDATE drive_files SET title=?, size_bytes=?, sha256=?, head_version=?, extracted_text=?, updated_at=?
                           WHERE id=?''',
                        (new_title, len(raw), sha, new_version, extracted, now, file_id),
                    )
                    self._index_file(db, file_id, new_title, row['filename'], extracted)
                    updated = db.execute('SELECT * FROM drive_files WHERE id=?', (file_id,)).fetchone()
                    return {
                        'fileId': file_id,
                        'version': new_version,
                        'headVersion': new_version,
                        'title': new_title,
                        'sha256': sha,
                        'sizeBytes': len(raw),
                        'reason': clean_reason,
                        'unchanged': False,
                        'file': self._file_summary(updated),
                    }
            except BaseException:
                if created_blob:
                    self._prune_unused([sha])
                raise

    def restore_file(self, file_id: str, version: Any = None, from_trash: bool = False,
                     expected_version: Any = None) -> dict:
        with self._lock, self._write(ensure_created=False) as db:
            row = self._file_row(db, file_id)
            now = self.clock()
            if from_trash or (version is None and row['trashed_at'] is not None):
                if row['trashed_at'] is None:
                    return {'fileId': file_id, 'restoredFromTrash': False, 'trashed': False, 'file': self._file_summary(row)}
                db.execute('UPDATE drive_files SET trashed_at=NULL, updated_at=? WHERE id=?', (now, file_id))
                self._index_file(db, file_id, row['title'], row['filename'], row['extracted_text'])
                updated = db.execute('SELECT * FROM drive_files WHERE id=?', (file_id,)).fetchone()
                return {'fileId': file_id, 'restoredFromTrash': True, 'trashed': False, 'file': self._file_summary(updated)}
            if row['trashed_at'] is not None:
                raise Problem('unavailable', 'Restore the file from the Trash first.')
            film = file_subtype(row['filename'], row['mime']) == 'video'
            if not row['editable'] and not film:
                raise Problem('invalid_input', 'This file type does not have editable text versions.')
            if expected_version is not None:
                if type(expected_version) is not int or expected_version != row['head_version']:
                    raise Problem('stale_base', 'A newer version was saved. Check it before restoring.', currentVersion=row['head_version'])
            num = self._parse_version(version, row['head_version'])
            rev = db.execute('SELECT * FROM file_revisions WHERE file_id=? AND version=?', (file_id, num)).fetchone()
            if not rev:
                raise Problem('missing_revision', 'This version is unavailable.')
            new_version = row['head_version'] + 1
            content = rev['content_text'] or ''
            extracted = _cap_utf8(content, MAX_EXTRACTED_TEXT)
            prov = json.dumps({'restoredFrom': num}, separators=(',', ':'))
            db.execute(
                '''INSERT INTO file_revisions(file_id, version, title, content_text, sha256, size_bytes, reason, provenance, created_at)
                   VALUES (?,?,?,?,?,?,'restore',?,?)''',
                (file_id, new_version, rev['title'], None if film else content, rev['sha256'], rev['size_bytes'], prov, now),
            )
            db.execute(
                '''UPDATE drive_files SET title=?, size_bytes=?, sha256=?, head_version=?, extracted_text=?, updated_at=?
                   WHERE id=?''',
                (rev['title'], rev['size_bytes'], rev['sha256'], new_version, extracted, now, file_id),
            )
            self._index_file(db, file_id, rev['title'], row['filename'], extracted)
            updated = db.execute('SELECT * FROM drive_files WHERE id=?', (file_id,)).fetchone()
            return {
                'fileId': file_id,
                'version': new_version,
                'headVersion': new_version,
                'restoredFrom': num,
                'file': self._file_summary(updated),
            }

    def trash_file(self, file_id: str) -> dict:
        with self._lock, self._write(ensure_created=False) as db:
            row = self._file_row(db, file_id)
            if row['trashed_at'] is None:
                now = self.clock()
                db.execute('UPDATE drive_files SET trashed_at=?, updated_at=? WHERE id=?', (now, now, file_id))
                db.execute("UPDATE placements SET starred=0, star_order=NULL, pinned_context=0, updated_at=? WHERE kind='file' AND target_id=?", (now, file_id))
                self._index_file(db, file_id, None, None, None)
            return {'fileId': file_id, 'trashed': True}

    def delete_file(self, file_id: str) -> dict:
        with self._lock:
            removed_shas: list[str] = []
            with self._write(ensure_created=False) as db:
                row = self._file_row(db, file_id)
                if row['trashed_at'] is None:
                    raise Problem('invalid_input', 'Move the file to the Trash before deleting it.')
                shas = {row['sha256']} | {
                    r['sha256'] for r in db.execute('SELECT DISTINCT sha256 FROM file_revisions WHERE file_id=?', (file_id,))
                }
                db.execute('DELETE FROM drive_files WHERE id=?', (file_id,))
                db.execute("DELETE FROM placements WHERE kind='file' AND target_id=?", (file_id,))
                if self._has_opens(db):
                    db.execute("DELETE FROM item_opens WHERE kind='file' AND target_id=?", (file_id,))
                self._index_file(db, file_id, None, None, None)
                for sha in shas:
                    still_used = (
                        db.execute('SELECT 1 FROM drive_files WHERE sha256=? LIMIT 1', (sha,)).fetchone()
                        or db.execute('SELECT 1 FROM file_revisions WHERE sha256=? LIMIT 1', (sha,)).fetchone()
                    )
                    if not still_used:
                        removed_shas.append(sha)
            return {'fileId': file_id, 'deleted': True, 'filesRemoved': self._prune_unused(removed_shas)}

    def context_file_revision(self, file_id: str, version: Any) -> dict:
        with self._read() as db:
            row = self._file_row(db, file_id)
            if row['trashed_at'] is not None:
                raise Problem('unavailable', 'Unavailable.')
            num = self._parse_version(version, row['head_version'])
            rev = db.execute('SELECT * FROM file_revisions WHERE file_id=? AND version=?', (file_id, num)).fetchone()
            if not rev:
                raise Problem('missing_revision', 'This version is unavailable.')
            text = rev['content_text'] if rev['content_text'] is not None else (row['extracted_text'] if num == row['head_version'] else '')
            return {
                'fileId': file_id,
                'version': rev['version'],
                'title': rev['title'],
                'filename': row['filename'],
                'text': text,
                'digest': rev['sha256'],
                'bytes': len(text.encode('utf-8')),
            }

    def search_files(self, query: str, limit: int = 100) -> dict[str, str]:
        """Return {file_id: excerpt} for active files matching `query`."""
        terms = [t for t in re.split(r'\s+', (query or '').strip()) if t][:12]
        if not terms:
            return {}
        with self._read() as db:
            if db is None:
                return {}
            hits: dict[str, str] = {}
            if self.fts:
                alnum = [t for t in terms if any(ch.isalnum() for ch in t)]
                if alnum:
                    parts = ['"' + w.replace('"', '""') + '"' for w in alnum]
                    if len(alnum[-1]) >= 2:
                        parts[-1] += '*'
                    match = ' '.join(parts)
                    rows = db.execute(
                        '''SELECT f.id, snippet(file_fts, 3, '', '', ' … ', 18) AS excerpt
                           FROM file_fts JOIN drive_files f ON f.id=file_fts.file_id
                           WHERE file_fts MATCH ? AND f.trashed_at IS NULL
                           ORDER BY f.updated_at DESC, f.id LIMIT ?''',
                        (match, limit),
                    ).fetchall()
                    for r in rows:
                        hits[r['id']] = (r['excerpt'] or '')[:240]
            # Also match filename/title substrings (handles extensions, symbols, or no-FTS fallback).
            like_clauses = ' AND '.join(
                f"(f.title LIKE :t{i} ESCAPE '\\' OR f.filename LIKE :t{i} ESCAPE '\\'"
                + ('' if self.fts else f" OR f.extracted_text LIKE :t{i} ESCAPE '\\'")
                + ')'
                for i in range(len(terms))
            )
            params: dict[str, Any] = {'limit': limit}
            for i, t in enumerate(terms):
                params[f't{i}'] = '%' + t.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
            rows = db.execute(
                f'SELECT f.id, f.extracted_text FROM drive_files f WHERE f.trashed_at IS NULL AND {like_clauses} '
                'ORDER BY f.updated_at DESC, f.id LIMIT :limit',
                params,
            ).fetchall()
            for r in rows:
                hits.setdefault(r['id'], (r['extracted_text'] or '')[:240])
            return hits
