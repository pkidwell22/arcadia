"""What Hermes keeps for a project beyond its name and folders: instructions, attached artifacts and notes.

One SQLite file under the default profile's Hermes home. Nothing is ever written into a project's own folder,
so a shared repository never receives personal instructions or notes. The names and folders stay with Hermes
(hermes_cli.projects_db).
"""
from __future__ import annotations

import contextlib
import sqlite3
import time
import uuid
from pathlib import Path

INSTRUCTIONS_MAX = 2400
NOTE_MAX = 500
NOTES_MAX = 400
CONTEXT_MAX = 20
HOME = 'home'   # the chats that belong to no project: they run in the user's home folder
KINDS = ('file', 'page', 'canvas')
SCHEMA = '''
CREATE TABLE IF NOT EXISTS instructions(project_id TEXT PRIMARY KEY, text TEXT NOT NULL, version INTEGER NOT NULL, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS context(project_id TEXT NOT NULL, kind TEXT NOT NULL, target_id TEXT NOT NULL, title TEXT NOT NULL, added_at REAL NOT NULL,
  PRIMARY KEY(project_id, kind, target_id));
CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS notes_project ON notes(project_id, updated_at);
'''


class Home:
    """Stands where a project does, for the page and the prompt. It has no folders, and its memory is Hermes' general memory."""
    id, name, description, primary_path, folders = HOME, 'Home', '', None, ()


class Problem(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def one_line(text, limit: int) -> str:
    return ' '.join(str(text or '').split())[:limit]


class Store:
    def __init__(self, home: Path):
        self.path = Path(home) / 'pm-projects' / 'projects.sqlite3'

    @contextlib.contextmanager
    def _open(self, write: bool = False):
        if not write and not self.path.exists():
            yield None
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=8, isolation_level=None)
        try:
            db.row_factory = sqlite3.Row
            db.executescript(SCHEMA)
            if write:
                db.execute('BEGIN IMMEDIATE')
            try:
                yield db
            except BaseException:
                if write:
                    db.execute('ROLLBACK')
                raise
            if write:
                db.execute('COMMIT')
        finally:
            db.close()

    def _rows(self, sql: str, args=()) -> list[dict]:
        with self._open() as db:
            return [dict(r) for r in db.execute(sql, args)] if db else []

    # Instructions. `version` is what the editor read; a save over a newer one is refused, never merged.
    def instructions(self, pid: str) -> dict:
        row = self._rows('SELECT text, version, updated_at FROM instructions WHERE project_id=?', (pid,))
        return row[0] if row else {'text': '', 'version': 0, 'updated_at': None}

    def set_instructions(self, pid: str, text, version) -> dict:
        text = str(text or '').strip()
        if len(text) > INSTRUCTIONS_MAX:
            raise Problem('too_long', f'Instructions can be up to {INSTRUCTIONS_MAX:,} characters. This is {len(text):,}.')
        with self._open(True) as db:
            row = db.execute('SELECT version FROM instructions WHERE project_id=?', (pid,)).fetchone()
            now = row['version'] if row else 0
            if version != now:
                raise Problem('changed', 'These instructions were changed somewhere else. Reload to see the newer version.', 409)
            db.execute('INSERT INTO instructions VALUES(?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET text=excluded.text, version=excluded.version, updated_at=excluded.updated_at',
                       (pid, text, now + 1, time.time()))
        return self.instructions(pid)

    # artifacts.
    def context(self, pid: str) -> list[dict]:
        return self._rows('SELECT kind, target_id AS id, title, added_at FROM context WHERE project_id=? ORDER BY added_at', (pid,))

    def attach(self, pid: str, kind, target, title) -> list[dict]:
        if kind not in KINDS or not str(target or '').strip():
            raise Problem('invalid_input', 'That artifact cannot be attached.')
        with self._open(True) as db:
            if db.execute('SELECT count(*) FROM context WHERE project_id=?', (pid,)).fetchone()[0] >= CONTEXT_MAX:
                raise Problem('full', f'A project can have up to {CONTEXT_MAX} artifacts.')
            db.execute('INSERT INTO context VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET title=excluded.title', (pid, kind, str(target), one_line(title, 120) or 'Untitled', time.time()))
        return self.context(pid)

    def detach(self, pid: str, kind, target) -> list[dict]:
        with self._open(True) as db:
            db.execute('DELETE FROM context WHERE project_id=? AND kind=? AND target_id=?', (pid, kind, target))
        return self.context(pid)

    # Notes, newest first.
    def notes(self, pid: str) -> list[dict]:
        return self._rows('SELECT id, text, source, created_at, updated_at FROM notes WHERE project_id=? ORDER BY updated_at DESC, id', (pid,))

    @staticmethod
    def _note(text) -> str:
        text = str(text or '').strip()
        if not text:
            raise Problem('empty', 'A note needs some text.')
        if len(text) > NOTE_MAX:
            raise Problem('too_long', f'A note can be up to {NOTE_MAX} characters. This is {len(text)}.')
        return text

    def add_note(self, pid: str, text, source: str) -> dict:
        text, now, nid = self._note(text), time.time(), 'n_' + uuid.uuid4().hex[:8]
        with self._open(True) as db:
            same = db.execute('SELECT id FROM notes WHERE project_id=? AND lower(text)=lower(?)', (pid, text)).fetchone()
            if same:
                return next(n for n in [dict(r) for r in db.execute('SELECT * FROM notes WHERE id=?', (same['id'],))])
            if db.execute('SELECT count(*) FROM notes WHERE project_id=?', (pid,)).fetchone()[0] >= NOTES_MAX:
                raise Problem('full', f'This project has {NOTES_MAX} notes. Remove some before adding more.')
            db.execute('INSERT INTO notes VALUES(?,?,?,?,?,?)', (nid, pid, text, source, now, now))
        return {'id': nid, 'text': text, 'source': source, 'created_at': now, 'updated_at': now}

    def edit_note(self, pid: str, nid, text) -> dict:
        text = self._note(text)
        with self._open(True) as db:
            if not db.execute('UPDATE notes SET text=?, updated_at=? WHERE id=? AND project_id=?', (text, time.time(), nid, pid)).rowcount:
                raise Problem('missing', 'That note is no longer there.', 404)
        return next(n for n in self.notes(pid) if n['id'] == nid)

    def remove_note(self, pid: str, nid) -> None:
        with self._open(True) as db:
            if not db.execute('DELETE FROM notes WHERE id=? AND project_id=?', (nid, pid)).rowcount:
                raise Problem('missing', 'That note is no longer there.', 404)
