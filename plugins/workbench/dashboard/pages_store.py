"""Spaces and Pages: a small profile-local store.

One SQLite file per profile. Every durable change is a command with an operation ID: the receipt is
written in the same transaction as the change, so a retry returns the first result and a retry with
different input is refused. Reads never write. Canvas artifacts are not stored here; a Page revision
can hold a reference to one exact Canvas revision, checked through the Canvas owner when it is added.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterable, Optional

SCHEMA = 1
MAX_MARKDOWN = 256 * 1024
MAX_REFS = 128
MAX_TITLE = 100
MAX_DESCRIPTION = 500
MAX_ANCESTORS = 8
DEFAULT_LIMIT, MAX_LIMIT = 30, 100
GAP = 1024
ALLOWED_CHILDREN = {None: {'space', 'page'}, 'space': {'folder', 'page'}, 'folder': {'folder', 'page'}, 'page': {'page'}}
_ID = re.compile(r'(sp|fd|pg)_[0-9a-f]{32}', re.ASCII)
_OP = re.compile(r'[A-Za-z0-9_-]{8,64}', re.ASCII)
_REF = re.compile(r'ref_[0-9a-f]{12,32}', re.ASCII)
_CANVAS = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*', re.ASCII)
_UNSAFE = re.compile(r'[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]')
PREFIX = {'space': 'sp', 'folder': 'fd', 'page': 'pg'}


class Problem(Exception):
    def __init__(self, code: str, message: str, **extra: Any):
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra

    def body(self) -> dict:
        return {'code': self.code, 'safeMessage': self.message, **self.extra}


def _digest(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()


def _text_digest(title: str, markdown: str, refs: list) -> str:
    return _digest({'t': title, 'm': markdown, 'r': refs})


def _title(value: Any) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > MAX_TITLE or _UNSAFE.search(value):
        raise Problem('invalid_input', f'Give it a plain title of up to {MAX_TITLE} characters.')
    return value.strip()


def _markdown(value: Any) -> str:
    if not isinstance(value, str) or '\x00' in value:
        raise Problem('invalid_input', 'The page text is not valid.')
    value = value.replace('\r\n', '\n').replace('\r', '\n')
    if len(value.encode('utf-8')) > MAX_MARKDOWN:
        raise Problem('size_limit', 'This page is larger than 256 KiB.', limit=MAX_MARKDOWN)
    return value


def _refs(value: Any) -> list:
    if value is None:
        return []
    if not isinstance(value, (list, tuple)) or len(value) > MAX_REFS:
        raise Problem('size_limit' if isinstance(value, (list, tuple)) else 'invalid_input', f'A page can hold up to {MAX_REFS} document links.', limit=MAX_REFS)
    out, seen = [], set()
    for row in value:
        ref_id, canvas_id, revision = (row or {}).get('refId'), (row or {}).get('canvasId'), (row or {}).get('revisionId')
        match = re.fullmatch(r'canvas:v([1-9][0-9]{0,3})', revision) if isinstance(revision, str) else None
        alias = (row or {}).get('displayAlias')
        if (not isinstance(ref_id, str) or not _REF.fullmatch(ref_id) or ref_id in seen or not isinstance(canvas_id, str)
                or len(canvas_id) > 64 or not _CANVAS.fullmatch(canvas_id) or not match
                or (alias is not None and (not isinstance(alias, str) or len(alias) > MAX_TITLE or _UNSAFE.search(alias)))):
            raise Problem('invalid_input', 'A document link is not valid.')
        seen.add(ref_id)
        out.append({'refId': ref_id, 'canvasId': canvas_id, 'revisionId': revision, **({'displayAlias': alias.strip()} if alias and alias.strip() else {})})
    return sorted(out, key=lambda r: r['refId'])


_REVISION = re.compile(r'rev_[0-9a-f]{32}', re.ASCII)
_SHA256 = re.compile(r'[0-9a-f]{64}', re.ASCII)
MAX_INSTRUCTION = 500
PROPOSAL_SOURCES = ('llm.oneshot',)
_PROPOSAL_KEYS = ('kind', 'changeId', 'baseRevisionId', 'selectionDigest', 'candidateDigest', 'instruction', 'source')


def _provenance(value: Any, expected_head: Any) -> Optional[dict]:
    """Why a revision was written, when it came from an applied proposal. Only these keys, of these types.
    The instruction is the user's own words, clamped to 500 characters; nothing else is free text."""
    if value is None:
        return None
    bad = Problem('invalid_input', 'The change record is not valid.')
    if not isinstance(value, dict) or set(value) - set(_PROPOSAL_KEYS) or set(_PROPOSAL_KEYS) - set(value):
        raise bad
    kind, change, base, selection, candidate, instruction, source = (value[k] for k in _PROPOSAL_KEYS)
    if (kind != 'proposal' or not isinstance(change, str) or not _OP.fullmatch(change)
            or not isinstance(base, str) or not _REVISION.fullmatch(base)
            or not isinstance(selection, str) or not _SHA256.fullmatch(selection)
            or not isinstance(candidate, str) or not _SHA256.fullmatch(candidate)
            or not isinstance(instruction, str) or not instruction.strip() or '\x00' in instruction
            or not isinstance(source, str) or source not in PROPOSAL_SOURCES):
        raise bad
    if base != expected_head:
        # A proposal is applied to exactly the version it was made on, never to whatever is current.
        raise bad
    return {'kind': 'proposal', 'changeId': change, 'baseRevisionId': base, 'selectionDigest': selection,
            'candidateDigest': candidate, 'instruction': instruction.strip()[:MAX_INSTRUCTION], 'source': source}


_SESSION = re.compile(r'[A-Za-z0-9_-]{1,120}', re.ASCII)
_MESSAGE_KEY = re.compile(r'[A-Za-z0-9_.:-]{1,160}', re.ASCII)


def _chat_provenance(value: Any) -> Optional[dict]:
    """Where a Page created from chat came from: one completed response of one stored session. Only these
    keys, of these types; `messageKey` is optional. It records a source and grants nothing."""
    if value is None:
        return None
    bad = Problem('invalid_input', 'The source record is not valid.')
    if not isinstance(value, dict) or set(value) - {'kind', 'storedSessionId', 'messageKey'} or not {'kind', 'storedSessionId'} <= set(value):
        raise bad
    session, key = value['storedSessionId'], value.get('messageKey')
    if (value['kind'] != 'chat-response' or not isinstance(session, str) or not _SESSION.fullmatch(session)
            or ('messageKey' in value and (not isinstance(key, str) or not _MESSAGE_KEY.fullmatch(key)))):
        raise bad
    return {'kind': 'chat-response', 'storedSessionId': session, **({'messageKey': key} if 'messageKey' in value else {})}


def new_ref_id() -> str:
    return 'ref_' + uuid.uuid4().hex[:16]


EXPORT_TABLES = ('nodes', 'page_revisions', 'page_refs', 'drafts', 'trash_events', 'view_state', 'store_meta')


def _connect_read_only(path: Path):
    """A connection for export and backup that never creates the file and refuses every write statement.
    Not `mode=ro`: a read-only connection cannot clean up a WAL store's -wal and -shm files when it closes,
    and would leave them behind beside a store it only read."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(str(path))
    db = sqlite3.connect(f'{path.resolve().as_uri()}?mode=rw', uri=True, timeout=5)
    db.execute('PRAGMA query_only=ON')
    return db


def export_rows(db) -> dict:
    """Every row of the store's own tables, column for column, whatever schema wrote them. Used for the
    read-only recovery path, so it does not assume this code's schema: a newer store exports as it is."""
    out = {}
    names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for table in EXPORT_TABLES:
        if table not in names:
            continue
        cursor = db.execute(f'SELECT * FROM "{table}" ORDER BY rowid')
        columns = [c[0] for c in cursor.description]
        out[table] = [{k: ({'base64': base64.b64encode(v).decode('ascii')} if isinstance(v, bytes) else v) for k, v in zip(columns, row)} for row in cursor]
    return out


def export_file(path: Path, clock: Callable[[], float] = time.time) -> dict:
    """The whole store as plain data, read through a read-only connection."""
    db = _connect_read_only(path)
    try:
        version = db.execute('PRAGMA user_version').fetchone()[0]
        return {'format': 'hermes-workbench-pages-export', 'formatVersion': 1, 'storeSchema': version, 'codeSchema': SCHEMA,
                'exportedAt': clock(), 'tables': export_rows(db)}
    finally:
        db.close()


def backup_file(source: Path, destination: Path) -> Path:
    """A consistent copy through SQLite's backup API (a live WAL file is never copied by hand). The
    destination must not exist: a backup never overwrites anything."""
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
    # One statement at a time: executescript would commit the open transaction first.
    statements = '''
    CREATE TABLE nodes(
      id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('space','folder','page')),
      parent_id TEXT REFERENCES nodes(id), title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      sort_key INTEGER NOT NULL, created_at REAL NOT NULL, modified_at REAL NOT NULL,
      head_revision_id TEXT, version INTEGER NOT NULL DEFAULT 1,
      CHECK(kind != 'space' OR parent_id IS NULL), CHECK((kind = 'page') = (head_revision_id IS NOT NULL)));
    CREATE INDEX nodes_parent ON nodes(parent_id, sort_key, id);
    CREATE INDEX nodes_modified ON nodes(modified_at, id);
    CREATE TABLE page_revisions(
      page_id TEXT NOT NULL REFERENCES nodes(id), revision_id TEXT NOT NULL, sequence INTEGER NOT NULL,
      previous_revision_id TEXT, restored_from_id TEXT, title TEXT NOT NULL, markdown TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'markdown-v1', digest TEXT NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL,
      created_at REAL NOT NULL, provenance TEXT,
      PRIMARY KEY(page_id, revision_id), UNIQUE(page_id, sequence));
    CREATE TABLE page_refs(
      page_id TEXT NOT NULL, revision_id TEXT NOT NULL, ref_id TEXT NOT NULL, canvas_id TEXT NOT NULL,
      canvas_revision INTEGER NOT NULL, display_alias TEXT,
      PRIMARY KEY(page_id, revision_id, ref_id),
      FOREIGN KEY(page_id, revision_id) REFERENCES page_revisions(page_id, revision_id));
    CREATE TABLE drafts(
      page_id TEXT NOT NULL REFERENCES nodes(id), slot TEXT NOT NULL, base_revision_id TEXT NOT NULL,
      generation INTEGER NOT NULL, title TEXT NOT NULL, markdown TEXT NOT NULL, refs TEXT NOT NULL,
      digest TEXT NOT NULL, updated_at REAL NOT NULL, PRIMARY KEY(page_id, slot));
    CREATE TABLE trash_events(
      event_id TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES nodes(id), original_parent_id TEXT,
      original_sort_key INTEGER NOT NULL, trashed_at REAL NOT NULL, restored_at REAL);
    CREATE UNIQUE INDEX trash_active ON trash_events(node_id) WHERE restored_at IS NULL;
    CREATE TABLE view_state(node_id TEXT PRIMARY KEY REFERENCES nodes(id), pinned INTEGER NOT NULL DEFAULT 0,
      pin_order INTEGER, last_opened_at REAL);
    CREATE TABLE operation_receipts(operation_id TEXT PRIMARY KEY, request_digest TEXT NOT NULL,
      command TEXT NOT NULL, result TEXT NOT NULL, committed_at REAL NOT NULL);
    CREATE TABLE store_meta(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT INTO store_meta VALUES ('tree_epoch', 1);
    '''
    for statement in statements.split(';'):
        if statement.strip():
            db.execute(statement)
    try:
        db.execute("CREATE VIRTUAL TABLE page_fts USING fts5(page_id UNINDEXED, title, body, tokenize='unicode61')")
    except sqlite3.OperationalError:
        pass  # No FTS5 in this interpreter: search falls back to titles and says so.


# Schema steps: MIGRATIONS[n] takes a store at schema n-1 to schema n, inside one transaction. A later
# schema adds a step here and bumps SCHEMA; the store is backed up (backup API) before any step runs on
# an existing file, and an older backend that meets the newer file only reads it.
MIGRATIONS: dict = {1: _schema_v1}


class PagesStore:
    """`canvas_resolver(canvas_id, revision_number) -> bool` answers whether the Canvas owner can read
    that exact revision for this store's owner. Without one, new artifact links are refused.

    `writable` is False, and `read_only_reason` says why (stable codes), when this code must not write:
    `schema_newer` (a newer backend wrote the file), `integrity` (the file failed its check) or
    `unreadable` (not a store this code can open). Reads, export and backup still work where they can."""

    def __init__(self, path: Path, canvas_resolver: Optional[Callable[[str, int], bool]] = None, clock: Callable[[], float] = time.time):
        self.path, self.canvas_resolver, self.clock = Path(path), canvas_resolver, clock
        self.fts = True
        self.writable, self.readable, self.read_only_reason = True, True, None
        self.store_version, self.journal, self.backups = None, None, []
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        try:
            with self._connect() as db:
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version > SCHEMA:
                    # A newer app wrote this file. Reading is safe; writing through an older schema is not.
                    self.writable, self.read_only_reason = False, 'schema_newer'
                elif version < SCHEMA:
                    try:
                        self._migrate(db, version)
                        version = SCHEMA
                    except Exception:
                        if version == 0:
                            raise sqlite3.DatabaseError('not a store')
                        # The step rolled back: the file is still the older schema, readable as it was.
                        self.writable, self.read_only_reason = False, 'migration_failed'
                elif db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    self.writable, self.read_only_reason = False, 'integrity'
                self.store_version = version
                self.fts = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='page_fts'").fetchone())
                self.journal = db.execute('PRAGMA journal_mode').fetchone()[0]
        except sqlite3.DatabaseError:
            # Not a database this code can read (or a step failed and rolled back). Nothing is written to it.
            self.writable, self.readable, self.read_only_reason = False, False, self.read_only_reason or 'unreadable'

    # --- connection and schema ------------------------------------------------
    @contextmanager
    def _connect(self):
        db = sqlite3.connect(str(self.path), timeout=5, isolation_level=None)
        try:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA busy_timeout=5000')
            yield db
        finally:
            db.close()

    READ_ONLY_TEXT = {'schema_newer': 'These Pages were saved by a newer version of Hermes. They can be read and exported here, not changed.',
                      'integrity': "The Pages store didn't pass its integrity check. It can be read and exported, not changed.",
                      'unreadable': "The Pages store can't be opened by this version of Hermes. Nothing was changed.",
                      'migration_failed': "The Pages store couldn't be upgraded, so it was left as it was. It can be read and exported, not changed."}

    def _refuse_write(self):
        raise Problem('read_only', self.READ_ONLY_TEXT.get(self.read_only_reason, 'Changes are off for this store.'), reason=self.read_only_reason)

    @contextmanager
    def _write(self):
        if not self.writable:
            self._refuse_write()
        with self._connect() as db:
            try:
                db.execute('BEGIN IMMEDIATE')
            except sqlite3.OperationalError:
                raise Problem('busy', 'The store is busy. Try again.')
            try:
                # Checked under the write lock: another (newer) backend may have migrated the file since it was opened.
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version != SCHEMA:
                    self.writable, self.read_only_reason = False, 'schema_newer' if version > SCHEMA else 'unreadable'
                    self._refuse_write()
                yield db
                db.execute('COMMIT')
            except BaseException:
                db.execute('ROLLBACK')
                raise

    def _migrate(self, db, version):
        if version == 0:
            if db.execute('SELECT COUNT(*) FROM sqlite_master').fetchone()[0]:
                raise sqlite3.DatabaseError('not a store')   # someone else's database: never touched
            # Hermes does not turn WAL on for SQLite builds with the WAL-reset fault (3.7.0 to 3.51.2).
            if sqlite3.sqlite_version_info >= (3, 51, 3):
                try:
                    db.execute('PRAGMA journal_mode=WAL')
                except sqlite3.OperationalError:
                    pass
        else:
            # An existing store: a consistent copy first, beside it, never overwriting an earlier one.
            stamp = time.strftime('%Y%m%dT%H%M%S', time.gmtime(self.clock()))
            target = self.path.with_name(f'{self.path.name}.v{version}-{stamp}.bak')
            n = 1
            while target.exists():
                n += 1
                target = self.path.with_name(f'{self.path.name}.v{version}-{stamp}-{n}.bak')
            self.backups.append(backup_file(self.path, target))
        db.execute('BEGIN IMMEDIATE')
        try:
            current = db.execute('PRAGMA user_version').fetchone()[0]   # another process may have migrated meanwhile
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

    def capabilities(self) -> dict:
        caps = (['pages.read.v1'] if self.readable else []) + (['pages.v1'] if self.writable else [])
        return {'schema': SCHEMA, 'storeSchema': self.store_version, 'capabilities': caps, 'readOnly': not self.writable,
                'readOnlyReason': self.read_only_reason,
                'search': 'full-text' if self.fts else 'titles-only', 'canvasLinks': self.canvas_resolver is not None,
                'limits': {'markdownBytes': MAX_MARKDOWN, 'refs': MAX_REFS, 'title': MAX_TITLE, 'ancestors': MAX_ANCESTORS}}

    def export(self) -> dict:
        """Everything in the store as plain data, for recovery and for a rollback that cannot write."""
        if not self.readable:
            raise Problem('unavailable', self.READ_ONLY_TEXT['unreadable'])
        return export_file(self.path, self.clock)

    # --- small helpers ----------------------------------------------------------
    @staticmethod
    def _op(operation_id: Any) -> str:
        if not isinstance(operation_id, str) or not _OP.fullmatch(operation_id):
            raise Problem('invalid_input', 'A valid operation ID is required.')
        return operation_id

    def _receipt(self, db, operation_id: str, command: str, request: Any) -> Optional[dict]:
        row = db.execute('SELECT request_digest, command, result FROM operation_receipts WHERE operation_id=?', (operation_id,)).fetchone()
        if not row:
            return None
        if row['command'] != command or row['request_digest'] != _digest(request):
            raise Problem('receipt_mismatch', 'This operation ID was already used for a different request.')
        return {**json.loads(row['result']), 'replayed': True}

    def _record(self, db, operation_id: str, command: str, request: Any, result: dict) -> dict:
        db.execute('INSERT INTO operation_receipts VALUES (?,?,?,?,?)', (operation_id, _digest(request), command, json.dumps(result), self.clock()))
        return {**result, 'replayed': False}

    @staticmethod
    def _epoch(db) -> int:
        return db.execute("SELECT value FROM store_meta WHERE key='tree_epoch'").fetchone()[0]

    @staticmethod
    def _bump(db) -> int:
        db.execute("UPDATE store_meta SET value=value+1 WHERE key='tree_epoch'")
        return PagesStore._epoch(db)

    @staticmethod
    def _node(db, node_id: Any, kinds: Optional[Iterable[str]] = None):
        row = db.execute('SELECT * FROM nodes WHERE id=?', (node_id,)).fetchone() if isinstance(node_id, str) and _ID.fullmatch(node_id) else None
        if not row or (kinds and row['kind'] not in kinds):
            raise Problem('unavailable', 'Unavailable.')
        return row

    @staticmethod
    def _ancestors(db, node_id: Optional[str]) -> list:
        """The node and its ancestors, nearest first."""
        return db.execute('''WITH RECURSIVE up(id, parent_id, depth) AS (
              SELECT id, parent_id, 0 FROM nodes WHERE id=?
              UNION ALL SELECT n.id, n.parent_id, up.depth+1 FROM nodes n JOIN up ON n.id=up.parent_id WHERE up.depth < 64)
            SELECT n.* FROM up JOIN nodes n ON n.id=up.id ORDER BY up.depth''', (node_id,)).fetchall() if node_id else []

    @staticmethod
    def _trashed(db, node_id: Optional[str]) -> bool:
        if not node_id:
            return False
        return bool(db.execute('''WITH RECURSIVE up(id, parent_id, depth) AS (
              SELECT id, parent_id, 0 FROM nodes WHERE id=?
              UNION ALL SELECT n.id, n.parent_id, up.depth+1 FROM nodes n JOIN up ON n.id=up.parent_id WHERE up.depth < 64)
            SELECT 1 FROM up JOIN trash_events t ON t.node_id=up.id AND t.restored_at IS NULL LIMIT 1''', (node_id,)).fetchone())

    @staticmethod
    def _subtree(db, node_id: str) -> list:
        return db.execute('''WITH RECURSIVE down(id, depth) AS (
              SELECT ?, 0 UNION ALL SELECT n.id, down.depth+1 FROM nodes n JOIN down ON n.parent_id=down.id WHERE down.depth < 64)
            SELECT n.id, n.kind, down.depth FROM down JOIN nodes n ON n.id=down.id ORDER BY down.depth, n.id''', (node_id,)).fetchall()

    def _check_place(self, db, kind: str, parent_id: Optional[str], height: int = 0, moving: Optional[str] = None):
        parent = self._node(db, parent_id) if parent_id else None
        if kind not in ALLOWED_CHILDREN[parent['kind'] if parent else None]:
            raise Problem('invalid_input', 'That cannot be placed there.')
        chain = self._ancestors(db, parent_id)
        if moving and any(row['id'] == moving for row in chain):
            raise Problem('invalid_input', 'An item cannot be moved into itself.')
        if self._trashed(db, parent_id):
            raise Problem('invalid_input', 'That destination is in the Trash.')
        if len(chain) + height > MAX_ANCESTORS:
            raise Problem('invalid_input', f'That would nest more than {MAX_ANCESTORS} levels deep.')
        return parent

    @staticmethod
    def _siblings(db, parent_id: Optional[str], skip: Optional[str] = None) -> list:
        rows = db.execute('''SELECT id FROM nodes WHERE parent_id IS ? AND id IS NOT ?
            AND NOT EXISTS (SELECT 1 FROM trash_events t WHERE t.node_id=nodes.id AND t.restored_at IS NULL)
            ORDER BY sort_key, id''', (parent_id, skip)).fetchall()
        return [row['id'] for row in rows]

    def _rank(self, db, node_id: str, parent_id: Optional[str], after_id: Optional[str] = None, at_end: bool = True):
        order = self._siblings(db, parent_id, skip=node_id)
        if after_id is not None:
            if after_id not in order:
                raise Problem('stale_tree', 'The list changed. Check the destination and try again.', treeEpoch=self._epoch(db))
            order.insert(order.index(after_id) + 1, node_id)
        elif at_end:
            order.append(node_id)
        else:
            order.insert(0, node_id)
        for index, sibling in enumerate(order):
            db.execute('UPDATE nodes SET sort_key=? WHERE id=? AND sort_key IS NOT ?', ((index + 1) * GAP, sibling, (index + 1) * GAP))

    def _index(self, db, page_id: str, title: Optional[str], markdown: Optional[str]):
        if not self.fts:
            return
        db.execute('DELETE FROM page_fts WHERE page_id=?', (page_id,))
        if title is not None:
            db.execute('INSERT INTO page_fts(page_id, title, body) VALUES (?,?,?)', (page_id, title, markdown or ''))

    def _append_revision(self, db, page_id: str, title: str, markdown: str, refs: list, reason: str, previous: Optional[str], restored_from: Optional[str] = None, provenance: Optional[dict] = None) -> str:
        revision_id = 'rev_' + uuid.uuid4().hex
        sequence = db.execute('SELECT COALESCE(MAX(sequence),0)+1 FROM page_revisions WHERE page_id=?', (page_id,)).fetchone()[0]
        now = self.clock()
        db.execute('INSERT INTO page_revisions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', (page_id, revision_id, sequence, previous, restored_from,
                   title, markdown, 'markdown-v1', _text_digest(title, markdown, refs), reason, 'user', now, json.dumps(provenance) if provenance else None))
        for ref in refs:
            db.execute('INSERT INTO page_refs VALUES (?,?,?,?,?,?)', (page_id, revision_id, ref['refId'], ref['canvasId'], int(ref['revisionId'].split('v')[-1]), ref.get('displayAlias')))
        db.execute('UPDATE nodes SET head_revision_id=?, title=?, modified_at=?, version=version+1 WHERE id=?', (revision_id, title, now, page_id))
        self._index(db, page_id, title, markdown)
        return revision_id

    @staticmethod
    def _revision_refs(db, page_id: str, revision_id: str) -> list:
        rows = db.execute('SELECT ref_id, canvas_id, canvas_revision, display_alias FROM page_refs WHERE page_id=? AND revision_id=? ORDER BY ref_id', (page_id, revision_id)).fetchall()
        return [{'refId': r['ref_id'], 'canvasId': r['canvas_id'], 'revisionId': f"canvas:v{r['canvas_revision']}", **({'displayAlias': r['display_alias']} if r['display_alias'] else {})} for r in rows]

    def _check_new_refs(self, db, page_id: Optional[str], head: Optional[str], refs: list):
        known = {(r['refId'], r['canvasId'], r['revisionId']) for r in (self._revision_refs(db, page_id, head) if page_id and head else [])}
        for ref in refs:
            if (ref['refId'], ref['canvasId'], ref['revisionId']) in known:
                continue  # Carried over from the head: its target may have gone since, and the page still saves.
            number = int(ref['revisionId'].split('v')[-1])
            ok = False
            try:
                ok = bool(self.canvas_resolver and self.canvas_resolver(ref['canvasId'], number))
            except Exception:
                ok = False
            if not ok:
                raise Problem('missing_revision', 'That document version is unavailable, so it was not linked.')

    def _view(self, db, row, with_body: bool = False) -> dict:
        chain = self._ancestors(db, row['id'])
        view = {'id': row['id'], 'kind': row['kind'], 'parentId': row['parent_id'], 'title': row['title'], 'createdAt': row['created_at'],
                'modifiedAt': row['modified_at'], 'version': row['version'], 'trashed': self._trashed(db, row['id']),
                'breadcrumb': [{'id': r['id'], 'kind': r['kind'], 'title': r['title']} for r in reversed(chain[1:])],
                'childCount': db.execute('''SELECT COUNT(*) FROM nodes c WHERE c.parent_id=? AND NOT EXISTS
                    (SELECT 1 FROM trash_events t WHERE t.node_id=c.id AND t.restored_at IS NULL)''', (row['id'],)).fetchone()[0]}
        state = db.execute('SELECT pinned, last_opened_at FROM view_state WHERE node_id=?', (row['id'],)).fetchone()
        view['pinned'], view['lastOpenedAt'] = bool(state and state['pinned']), state['last_opened_at'] if state else None
        if row['kind'] == 'space':
            view['description'] = row['description']
        if row['kind'] == 'page':
            view['head'] = row['head_revision_id']
            if with_body:
                view['revision'] = self._revision(db, row['id'], row['head_revision_id'])
        return view

    def _revision(self, db, page_id: str, revision_id: str, body: bool = True) -> dict:
        row = db.execute('SELECT * FROM page_revisions WHERE page_id=? AND revision_id=?', (page_id, revision_id)).fetchone() if isinstance(revision_id, str) else None
        if not row:
            raise Problem('missing_revision', 'This version is unavailable.')
        out = {'pageId': page_id, 'revisionId': row['revision_id'], 'sequence': row['sequence'], 'previous': row['previous_revision_id'],
               'restoredFrom': row['restored_from_id'], 'title': row['title'], 'reason': row['reason'], 'actor': row['actor'],
               'createdAt': row['created_at'], 'digest': row['digest'], 'bytes': len(row['markdown'].encode('utf-8')),
               'provenance': json.loads(row['provenance']) if row['provenance'] else None}
        if body:
            out.update(markdown=row['markdown'], refs=self._revision_refs(db, page_id, revision_id))
        return out

    # --- commands ---------------------------------------------------------------
    def create(self, operation_id: str, kind: str, title: str, parent_id: Optional[str] = None, description: str = '', markdown: str = '', refs: Any = None, provenance: Optional[dict] = None) -> dict:
        operation_id = self._op(operation_id)
        if kind not in PREFIX:
            raise Problem('invalid_input', 'Unknown kind.')
        title = _title(title)
        markdown, refs = _markdown(markdown) if kind == 'page' else '', _refs(refs) if kind == 'page' else []
        if not isinstance(description, str) or len(description) > MAX_DESCRIPTION or _UNSAFE.search(description.replace('\n', ' ')):
            raise Problem('invalid_input', 'The description is not valid.')
        request = {'kind': kind, 'title': title, 'parent': parent_id, 'description': description, 'markdown': markdown, 'refs': refs}
        provenance = _chat_provenance(provenance)
        if provenance is not None and kind != 'page':
            raise Problem('invalid_input', 'Only a Page records where it came from.')
        if provenance is not None:
            # Part of the request digest, so the same operation ID with another source is a mismatch.
            request['provenance'] = provenance
        with self._write() as db:
            done = self._receipt(db, operation_id, 'create', request)
            if done:
                return done
            self._check_place(db, kind, parent_id)
            if kind == 'page':
                self._check_new_refs(db, None, None, refs)
            node_id, now = f'{PREFIX[kind]}_{uuid.uuid4().hex}', self.clock()
            db.execute('INSERT INTO nodes(id, kind, parent_id, title, description, sort_key, created_at, modified_at, head_revision_id) VALUES (?,?,?,?,?,?,?,?,?)',
                       (node_id, kind, parent_id, title, description.strip() if kind == 'space' else '', 0, now, now, 'pending' if kind == 'page' else None))
            self._rank(db, node_id, parent_id)
            head = self._append_revision(db, node_id, title, markdown, refs, 'create', None, provenance=provenance) if kind == 'page' else None
            return self._record(db, operation_id, 'create', request, {'operationId': operation_id, 'nodeId': node_id, 'head': head, 'treeEpoch': self._bump(db)})

    def rename(self, operation_id: str, node_id: str, title: str, description: Optional[str] = None) -> dict:
        operation_id, title = self._op(operation_id), _title(title)
        request = {'node': node_id, 'title': title, 'description': description}
        with self._write() as db:
            done = self._receipt(db, operation_id, 'rename', request)
            if done:
                return done
            node = self._node(db, node_id, ('space', 'folder'))  # A Page's title changes with its text, as a revision.
            if description is not None and (node['kind'] != 'space' or not isinstance(description, str) or len(description) > MAX_DESCRIPTION):
                raise Problem('invalid_input', 'The description is not valid.')
            db.execute('UPDATE nodes SET title=?, description=COALESCE(?, description), modified_at=?, version=version+1 WHERE id=?', (title, description, self.clock(), node_id))
            return self._record(db, operation_id, 'rename', request, {'operationId': operation_id, 'nodeId': node_id, 'treeEpoch': self._bump(db)})

    def move(self, operation_id: str, node_id: str, parent_id: Optional[str], after_id: Optional[str] = None, expected_tree_epoch: Optional[int] = None) -> dict:
        operation_id = self._op(operation_id)
        request = {'node': node_id, 'parent': parent_id, 'after': after_id, 'epoch': expected_tree_epoch}
        with self._write() as db:
            done = self._receipt(db, operation_id, 'move', request)
            if done:
                return done
            node = self._node(db, node_id)
            if self._trashed(db, node_id):
                raise Problem('invalid_input', 'Restore it from the Trash first.')
            if expected_tree_epoch is not None and expected_tree_epoch != self._epoch(db):
                raise Problem('stale_tree', 'The tree changed. Check the destination and try again.', treeEpoch=self._epoch(db))
            height = max(row['depth'] for row in self._subtree(db, node_id)) + 1
            self._check_place(db, node['kind'], parent_id, height=height, moving=node_id)
            db.execute('UPDATE nodes SET parent_id=? WHERE id=?', (parent_id, node_id))
            self._rank(db, node_id, parent_id, after_id, at_end=after_id is None)
            self._rank_close(db, node['parent_id']) if node['parent_id'] != parent_id else None
            return self._record(db, operation_id, 'move', request, {'operationId': operation_id, 'nodeId': node_id, 'treeEpoch': self._bump(db)})

    def _rank_close(self, db, parent_id: Optional[str]):
        for index, sibling in enumerate(self._siblings(db, parent_id)):
            db.execute('UPDATE nodes SET sort_key=? WHERE id=? AND sort_key IS NOT ?', ((index + 1) * GAP, sibling, (index + 1) * GAP))

    def _trash_token(self, db, node_id: str) -> tuple:
        rows = self._subtree(db, node_id)
        counts = {'page': 0, 'folder': 0, 'space': 0}
        for row in rows:
            counts[row['kind']] += 1
        epoch = self._epoch(db)
        return _digest({'node': node_id, 'ids': [row['id'] for row in rows], 'epoch': epoch}), counts, epoch

    def trash_preview(self, node_id: str) -> dict:
        with self._connect() as db:
            node = self._node(db, node_id)
            if self._trashed(db, node_id):
                raise Problem('unavailable', 'Unavailable.')
            token, counts, epoch = self._trash_token(db, node_id)
            return {'nodeId': node_id, 'title': node['title'], 'kind': node['kind'], 'counts': counts, 'treeEpoch': epoch, 'token': token}

    def trash(self, operation_id: str, node_id: str, token: str) -> dict:
        operation_id = self._op(operation_id)
        request = {'node': node_id, 'token': token}
        with self._write() as db:
            done = self._receipt(db, operation_id, 'trash', request)
            if done:
                return done
            node = self._node(db, node_id)
            if self._trashed(db, node_id):
                raise Problem('unavailable', 'Unavailable.')
            current, counts, epoch = self._trash_token(db, node_id)
            if token != current:
                raise Problem('stale_tree', 'The contents changed. Review what will move to the Trash.', treeEpoch=epoch,
                              preview={'nodeId': node_id, 'title': node['title'], 'kind': node['kind'], 'counts': counts, 'treeEpoch': epoch, 'token': current})
            event = 'te_' + uuid.uuid4().hex
            db.execute('INSERT INTO trash_events VALUES (?,?,?,?,?,NULL)', (event, node_id, node['parent_id'], node['sort_key'], self.clock()))
            for row in self._subtree(db, node_id):
                if row['kind'] == 'page':
                    self._index(db, row['id'], None, None)
            db.execute('UPDATE view_state SET pinned=0 WHERE node_id IN (SELECT id FROM nodes WHERE id=?)', (node_id,))
            return self._record(db, operation_id, 'trash', request, {'operationId': operation_id, 'nodeId': node_id, 'eventId': event, 'counts': counts, 'treeEpoch': self._bump(db)})

    def restore_node(self, operation_id: str, node_id: str, destination_id: Optional[str] = None, to_root: bool = False) -> dict:
        operation_id = self._op(operation_id)
        request = {'node': node_id, 'destination': destination_id, 'root': bool(to_root)}
        with self._write() as db:
            done = self._receipt(db, operation_id, 'restore_node', request)
            if done:
                return done
            node = self._node(db, node_id)
            event = db.execute('SELECT * FROM trash_events WHERE node_id=? AND restored_at IS NULL', (node_id,)).fetchone()
            if not event:
                raise Problem('invalid_input', 'That item is not in the Trash on its own. Restore the item that was moved there.')
            chosen = destination_id is not None or to_root
            target = destination_id if chosen else node['parent_id']
            height = max(row['depth'] for row in self._subtree(db, node_id)) + 1
            try:
                self._check_place(db, node['kind'], target, height=height, moving=node_id)
            except Problem as problem:
                if chosen:
                    raise
                # Its old place is gone or still in the Trash. Nothing moves until the user picks a place.
                raise Problem('needs_destination', 'Choose where to restore this.', reason=problem.message)
            db.execute('UPDATE trash_events SET restored_at=? WHERE event_id=?', (self.clock(), event['event_id']))
            db.execute('UPDATE nodes SET parent_id=? WHERE id=?', (target, node_id))
            self._rank(db, node_id, target)
            for row in self._subtree(db, node_id):
                if row['kind'] == 'page' and not self._trashed(db, row['id']):
                    page = db.execute('SELECT r.title, r.markdown FROM nodes n JOIN page_revisions r ON r.page_id=n.id AND r.revision_id=n.head_revision_id WHERE n.id=?', (row['id'],)).fetchone()
                    self._index(db, row['id'], page['title'], page['markdown'])
            return self._record(db, operation_id, 'restore_node', request, {'operationId': operation_id, 'nodeId': node_id, 'parentId': target, 'treeEpoch': self._bump(db)})

    # --- drafts and page revisions ------------------------------------------------
    def open_draft(self, page_id: str) -> dict:
        """Issue a draft slot for one editor. The slot is the store's, so another window cannot claim it."""
        with self._write() as db:
            node = self._node(db, page_id, ('page',))
            slot = 'ds_' + uuid.uuid4().hex
            head = self._revision(db, page_id, node['head_revision_id'])
            db.execute('INSERT INTO drafts VALUES (?,?,?,?,?,?,?,?,?)', (page_id, slot, node['head_revision_id'], 0, head['title'], head['markdown'], json.dumps(head['refs']), head['digest'], self.clock()))
            return {'pageId': page_id, 'slot': slot, 'base': node['head_revision_id'], 'generation': 0}

    def put_draft(self, page_id: str, slot: str, generation: int, title: str, markdown: str, refs: Any = None) -> dict:
        if type(generation) is not int or generation < 1:
            raise Problem('invalid_input', 'A draft needs a generation.')
        title, markdown, refs = _title(title) if isinstance(title, str) and title.strip() else 'Untitled', _markdown(markdown), _refs(refs)
        digest = _text_digest(title, markdown, refs)
        with self._write() as db:
            self._node(db, page_id, ('page',))
            row = db.execute('SELECT generation, digest FROM drafts WHERE page_id=? AND slot=?', (page_id, slot)).fetchone()
            if not row:
                raise Problem('unavailable', 'This draft is no longer open.')
            if generation < row['generation'] or (generation == row['generation'] and digest != row['digest']):
                return {'pageId': page_id, 'slot': slot, 'acknowledged': row['generation'], 'accepted': False}
            if generation > row['generation']:
                db.execute('UPDATE drafts SET generation=?, title=?, markdown=?, refs=?, digest=?, updated_at=? WHERE page_id=? AND slot=?',
                           (generation, title, markdown, json.dumps(refs), digest, self.clock(), page_id, slot))
            return {'pageId': page_id, 'slot': slot, 'acknowledged': generation, 'accepted': True}

    def drafts(self, page_id: str) -> list:
        """Drafts that differ from what they were based on: what can be recovered after a crash."""
        with self._connect() as db:
            node = self._node(db, page_id, ('page',))
            rows = db.execute('SELECT * FROM drafts WHERE page_id=? AND generation > 0 ORDER BY updated_at DESC', (page_id,)).fetchall()
            return [{'pageId': page_id, 'slot': r['slot'], 'base': r['base_revision_id'], 'generation': r['generation'], 'title': r['title'], 'markdown': r['markdown'],
                     'refs': json.loads(r['refs']), 'updatedAt': r['updated_at'], 'behind': r['base_revision_id'] != node['head_revision_id']} for r in rows]

    def discard_draft(self, page_id: str, slot: str) -> dict:
        with self._write() as db:
            db.execute('DELETE FROM drafts WHERE page_id=? AND slot=?', (page_id, slot))
            return {'pageId': page_id, 'slot': slot, 'discarded': True}

    def commit_page(self, operation_id: str, page_id: str, expected_head: str, title: str, markdown: str, refs: Any = None, draft_slot: Optional[str] = None, draft_generation: Optional[int] = None, provenance: Any = None) -> dict:
        operation_id, title, markdown, refs = self._op(operation_id), _title(title), _markdown(markdown), _refs(refs)
        provenance = _provenance(provenance, expected_head)
        request = {'page': page_id, 'head': expected_head, 'title': title, 'markdown': markdown, 'refs': refs, 'slot': draft_slot, 'generation': draft_generation}
        if provenance is not None:
            # Part of what the operation ID promises: a retry with another change record is a different request.
            # Absent for ordinary saves, so their digests (and receipts already written) are exactly as before.
            request['provenance'] = provenance
        with self._write() as db:
            done = self._receipt(db, operation_id, 'commit', request)
            if done:
                return done
            node = self._node(db, page_id, ('page',))
            if self._trashed(db, page_id):
                raise Problem('unavailable', 'Unavailable.')
            if expected_head != node['head_revision_id']:
                # The draft stays exactly as it is. Nothing here touches it.
                raise Problem('stale_base', 'A newer version was saved. Your draft is still here.', currentHead=node['head_revision_id'])
            head = self._revision(db, page_id, node['head_revision_id'])
            unchanged = head['digest'] == _text_digest(title, markdown, refs)
            new_head = node['head_revision_id']
            if not unchanged:
                self._check_new_refs(db, page_id, node['head_revision_id'], refs)
                new_head = self._append_revision(db, page_id, title, markdown, refs, 'proposal' if provenance else 'edit', node['head_revision_id'], provenance=provenance)
            if draft_slot:
                row = db.execute('SELECT generation FROM drafts WHERE page_id=? AND slot=?', (page_id, draft_slot)).fetchone()
                if row and (draft_generation is None or row['generation'] <= draft_generation):
                    # The editor goes on from the new head. Later keystrokes already sent stay in the slot.
                    db.execute('UPDATE drafts SET base_revision_id=?, generation=0, title=?, markdown=?, refs=?, digest=? WHERE page_id=? AND slot=?',
                               (new_head, title, markdown, json.dumps(refs), _text_digest(title, markdown, refs), page_id, draft_slot))
                elif row:
                    db.execute('UPDATE drafts SET base_revision_id=? WHERE page_id=? AND slot=?', (new_head, page_id, draft_slot))
            return self._record(db, operation_id, 'commit', request, {'operationId': operation_id, 'nodeId': page_id, 'head': new_head, 'unchanged': unchanged, 'treeEpoch': self._epoch(db)})

    def restore_revision(self, operation_id: str, page_id: str, revision_id: str, expected_head: str) -> dict:
        operation_id = self._op(operation_id)
        request = {'page': page_id, 'revision': revision_id, 'head': expected_head}
        with self._write() as db:
            done = self._receipt(db, operation_id, 'restore_revision', request)
            if done:
                return done
            node = self._node(db, page_id, ('page',))
            if expected_head != node['head_revision_id']:
                raise Problem('stale_base', 'A newer version was saved. Check it before restoring.', currentHead=node['head_revision_id'])
            old = self._revision(db, page_id, revision_id)
            # Always a new revision, even for identical text: restoring is an event of its own.
            new_head = self._append_revision(db, page_id, old['title'], old['markdown'], old['refs'], 'restore', node['head_revision_id'], restored_from=revision_id)
            return self._record(db, operation_id, 'restore_revision', request, {'operationId': operation_id, 'nodeId': page_id, 'head': new_head, 'restoredFrom': revision_id, 'treeEpoch': self._epoch(db)})

    def set_pinned(self, node_id: str, pinned: bool) -> dict:
        with self._write() as db:
            self._node(db, node_id)
            db.execute('INSERT INTO view_state(node_id, pinned, pin_order) VALUES (?,?,(SELECT COALESCE(MAX(pin_order),0)+1 FROM view_state)) ON CONFLICT(node_id) DO UPDATE SET pinned=excluded.pinned', (node_id, 1 if pinned else 0))
            return {'nodeId': node_id, 'pinned': bool(pinned)}

    def record_open(self, node_id: str) -> dict:
        """Called once a page has resolved and shown. Hovering or a search preview never calls this."""
        with self._write() as db:
            self._node(db, node_id)
            now = self.clock()
            db.execute('INSERT INTO view_state(node_id, last_opened_at) VALUES (?,?) ON CONFLICT(node_id) DO UPDATE SET last_opened_at=excluded.last_opened_at', (node_id, now))
            return {'nodeId': node_id, 'lastOpenedAt': now}

    # --- reads (none of these write) ----------------------------------------------
    def receipt(self, operation_id: str) -> dict:
        with self._connect() as db:
            row = db.execute('SELECT command, result, committed_at FROM operation_receipts WHERE operation_id=?', (operation_id if isinstance(operation_id, str) else '',)).fetchone()
            if not row:
                raise Problem('unavailable', 'Unavailable.')
            return {**json.loads(row['result']), 'command': row['command'], 'committedAt': row['committed_at']}

    def node(self, node_id: str, with_body: bool = True) -> dict:
        with self._connect() as db:
            return self._view(db, self._node(db, node_id), with_body=with_body)

    def revisions(self, page_id: str) -> dict:
        with self._connect() as db:
            node = self._node(db, page_id, ('page',))
            rows = db.execute('SELECT revision_id FROM page_revisions WHERE page_id=? ORDER BY sequence DESC', (page_id,)).fetchall()
            return {'pageId': page_id, 'head': node['head_revision_id'], 'revisions': [self._revision(db, page_id, r['revision_id'], body=False) for r in rows]}

    def revision(self, page_id: str, revision_id: str) -> dict:
        with self._connect() as db:
            node = self._node(db, page_id, ('page',))
            return {**self._revision(db, page_id, revision_id), 'current': node['head_revision_id'] == revision_id, 'head': node['head_revision_id']}

    def context_revision(self, page_id: str, revision_id: str) -> dict:
        """The text of one exact revision, for a question or a chat message that names it. Stricter than
        `revision`: a Page that is in the Trash (or under a trashed parent) is unavailable here, so a
        queued link or a pending question about work that was removed sends nothing. No refs, no history."""
        with self._connect() as db:
            node = self._node(db, page_id, ('page',))
            if self._trashed(db, node['id']):
                raise Problem('unavailable', 'Unavailable.')
            row = self._revision(db, page_id, revision_id)
            return {'pageId': page_id, 'revisionId': row['revisionId'], 'sequence': row['sequence'], 'title': row['title'],
                    'markdown': row['markdown'], 'digest': row['digest'], 'bytes': row['bytes']}

    @staticmethod
    def _limit(limit: Any) -> int:
        return max(1, min(MAX_LIMIT, limit)) if type(limit) is int else DEFAULT_LIMIT

    @staticmethod
    def _cursor(cursor: Optional[str], scope: str, epoch: int) -> Optional[list]:
        if not cursor:
            return None
        try:
            row = json.loads(base64.urlsafe_b64decode(cursor.encode('ascii')))
            assert isinstance(row, dict) and row['s'] == scope and isinstance(row['k'], list)
        except Exception:
            raise Problem('invalid_input', 'That list position is not valid.')
        if row.get('e') != epoch:
            # The tree changed under the list. Start again; never mix two snapshots.
            raise Problem('stale_tree', 'The list changed. Loading it again.', treeEpoch=epoch)
        return row['k']

    @staticmethod
    def _next(rows: list, limit: int, scope: str, epoch: int, key: Callable) -> Optional[str]:
        if len(rows) <= limit:
            return None
        return base64.urlsafe_b64encode(json.dumps({'s': scope, 'e': epoch, 'k': key(rows[limit - 1])}).encode()).decode('ascii')

    def children(self, parent_id: Optional[str] = None, cursor: Optional[str] = None, limit: Any = None, kinds: Optional[Iterable[str]] = None) -> dict:
        limit = self._limit(limit)
        with self._connect() as db:
            if parent_id is not None:
                self._node(db, parent_id)
                if self._trashed(db, parent_id):
                    raise Problem('unavailable', 'Unavailable.')
            epoch = self._epoch(db)
            scope = _digest(['children', parent_id, sorted(kinds or [])])
            after = self._cursor(cursor, scope, epoch) or [-1, '']
            wanted = [k for k in (kinds or PREFIX) if k in PREFIX]
            rows = db.execute(f'''SELECT * FROM nodes WHERE parent_id IS ? AND kind IN ({','.join('?' * len(wanted))}) AND (sort_key, id) > (?, ?)
                AND NOT EXISTS (SELECT 1 FROM trash_events t WHERE t.node_id=nodes.id AND t.restored_at IS NULL)
                ORDER BY sort_key, id LIMIT ?''', (parent_id, *wanted, after[0], after[1], limit + 1)).fetchall()
            more = self._next(rows, limit, scope, epoch, lambda r: [r['sort_key'], r['id']])
            return {'parentId': parent_id, 'items': [self._view(db, r) for r in rows[:limit]], 'nextCursor': more, 'scopeComplete': more is None, 'treeEpoch': epoch}

    _LIVE = '''WITH RECURSIVE dead(id) AS (
          SELECT node_id FROM trash_events WHERE restored_at IS NULL
          UNION SELECT n.id FROM nodes n JOIN dead ON n.parent_id=dead.id),
        scope(id) AS (SELECT :scope UNION SELECT n.id FROM nodes n JOIN scope ON n.parent_id=scope.id)'''

    def pages(self, order: str = 'edited', space_id: Optional[str] = None, cursor: Optional[str] = None, limit: Any = None) -> dict:
        """Pages by when they were edited or opened. Two separate lists: the two dates are not comparable."""
        limit = self._limit(limit)
        if order not in ('edited', 'opened'):
            raise Problem('invalid_input', 'Unknown order.')
        with self._connect() as db:
            if space_id is not None:
                self._node(db, space_id)
            epoch = self._epoch(db)
            scope = _digest(['pages', order, space_id])
            after = self._cursor(cursor, scope, epoch)
            column = 'n.modified_at' if order == 'edited' else 'v.last_opened_at'
            rows = db.execute(self._LIVE + f'''
                SELECT n.*, {column} AS stamp FROM nodes n LEFT JOIN view_state v ON v.node_id=n.id
                WHERE n.kind='page' AND n.id NOT IN (SELECT id FROM dead) AND {column} IS NOT NULL
                  AND (:scope IS NULL OR n.id IN (SELECT id FROM scope))
                  AND (:stamp IS NULL OR ({column}, n.id) < (:stamp, :id))
                ORDER BY {column} DESC, n.id DESC LIMIT :limit''',
                {'scope': space_id, 'stamp': after[0] if after else None, 'id': after[1] if after else None, 'limit': limit + 1}).fetchall()
            more = self._next(rows, limit, scope, epoch, lambda r: [r['stamp'], r['id']])
            return {'order': order, 'items': [self._view(db, r) for r in rows[:limit]], 'nextCursor': more, 'scopeComplete': more is None, 'treeEpoch': epoch}

    def search(self, query: str, space_id: Optional[str] = None, cursor: Optional[str] = None, limit: Any = None) -> dict:
        limit = self._limit(limit)
        terms = [t for t in re.split(r'\s+', query.strip()) if t][:12] if isinstance(query, str) else []
        if not terms or len(query) > 200:
            raise Problem('invalid_input', 'Type something to search for.')
        with self._connect() as db:
            if space_id is not None:
                self._node(db, space_id)
            epoch = self._epoch(db)
            scope = _digest(['search', terms, space_id, self.fts])
            after = self._cursor(cursor, scope, epoch)
            params = {'scope': space_id, 'stamp': after[0] if after else None, 'id': after[1] if after else None, 'limit': limit + 1}
            if self.fts:
                # The user's text is matched literally: each word is a quoted phrase, never FTS syntax.
                params['match'] = ' '.join('"' + t.replace('"', '""') + '"' for t in terms)
                rows = db.execute(self._LIVE + '''
                    SELECT n.*, snippet(page_fts, 2, '', '', ' … ', 18) AS excerpt FROM page_fts JOIN nodes n ON n.id=page_fts.page_id
                    WHERE page_fts MATCH :match AND n.kind='page' AND n.id NOT IN (SELECT id FROM dead)
                      AND (:scope IS NULL OR n.id IN (SELECT id FROM scope))
                      AND (:stamp IS NULL OR (n.modified_at, n.id) < (:stamp, :id))
                    ORDER BY n.modified_at DESC, n.id DESC LIMIT :limit''', params).fetchall()
            else:
                like = ' AND '.join(f"n.title LIKE :t{i} ESCAPE '\\'" for i in range(len(terms)))
                params.update({f't{i}': '%' + t.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%' for i, t in enumerate(terms)})
                rows = db.execute(self._LIVE + f'''
                    SELECT n.*, '' AS excerpt FROM nodes n WHERE n.kind='page' AND {like} AND n.id NOT IN (SELECT id FROM dead)
                      AND (:scope IS NULL OR n.id IN (SELECT id FROM scope))
                      AND (:stamp IS NULL OR (n.modified_at, n.id) < (:stamp, :id))
                    ORDER BY n.modified_at DESC, n.id DESC LIMIT :limit''', params).fetchall()
            more = self._next(rows, limit, scope, epoch, lambda r: [r['modified_at'], r['id']])
            return {'query': query, 'searched': 'titles and text' if self.fts else 'titles only',
                    'items': [{**self._view(db, r), 'excerpt': (r['excerpt'] or '')[:240]} for r in rows[:limit]],
                    'nextCursor': more, 'scopeComplete': more is None, 'treeEpoch': epoch}

    def pinned(self) -> list:
        with self._connect() as db:
            rows = db.execute(self._LIVE.replace(':scope', 'NULL') + '''SELECT n.* FROM nodes n JOIN view_state v ON v.node_id=n.id
                WHERE v.pinned=1 AND n.id NOT IN (SELECT id FROM dead) ORDER BY v.pin_order, n.id LIMIT 64''').fetchall()
            return [self._view(db, r) for r in rows]

    def trash_list(self) -> list:
        with self._connect() as db:
            rows = db.execute('SELECT n.*, t.trashed_at, t.original_parent_id FROM trash_events t JOIN nodes n ON n.id=t.node_id WHERE t.restored_at IS NULL ORDER BY t.trashed_at DESC LIMIT 200').fetchall()
            return [{**self._view(db, r), 'trashedAt': r['trashed_at'], 'originalParentId': r['original_parent_id'],
                     'parentAvailable': r['original_parent_id'] is None or not self._trashed(db, r['original_parent_id'])} for r in rows]

    def references_to(self, canvas_id: str) -> list:
        """Pages whose current version links to this artifact."""
        with self._connect() as db:
            rows = db.execute('''SELECT n.id, n.title, r.canvas_revision FROM page_refs r JOIN nodes n ON n.id=r.page_id AND n.head_revision_id=r.revision_id
                WHERE r.canvas_id=? ORDER BY n.modified_at DESC LIMIT 50''', (canvas_id,)).fetchall()
            return [{'pageId': r['id'], 'title': r['title'], 'revisionId': f"canvas:v{r['canvas_revision']}"} for r in rows if not self._trashed(db, r['id'])]


if __name__ == '__main__':
    # Recovery without the app or the gateway:
    #   python pages_store.py backup <pages.sqlite3> <new file>   consistent copy (SQLite backup API)
    #   python pages_store.py export <pages.sqlite3>              every row as JSON on stdout
    # Both open the store read-only; neither creates, migrates or changes it.
    import sys
    if len(sys.argv) == 4 and sys.argv[1] == 'backup':
        print(backup_file(Path(sys.argv[2]), Path(sys.argv[3])))
    elif len(sys.argv) == 3 and sys.argv[1] == 'export':
        json.dump(export_file(Path(sys.argv[2])), sys.stdout, ensure_ascii=False, indent=1)
        sys.stdout.write('\n')
    else:
        sys.exit('usage: pages_store.py backup <store> <destination> | export <store>')
