"""Folder sites: the files that belong to one HTML page in Artifacts (CONTRACT.md section 10).

A site's page is an ordinary artifact. The rest of it is a folder, `<home>/sites/<name>/`, whose `site.json` names
that artifact; only that page can read the folder. `links` lend it folders of the Documents data folder, or else of
`<home>/sites-shared/`, read-only, so a large library is used where it is instead of copied. What the page saves is one JSON document per site, kept in
`<home>/sites-state/`, outside the folder, so publishing the site again never touches it.

The draft is the working folder Hermes changes, `<home>/sites-work/<name>/` (skills/meadows-sites/scripts/site.py makes
it). It is compared with what is published and lent read-only, so an open page can follow the work; Hermes knows nothing of it.

Every read goes through docfiles.py: no symbolic link, no parent path, no hard-linked file, no key file.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
from pathlib import Path
from typing import Any, Optional

MANIFEST = 'site.json'
STATE_MAX_BYTES = 512 * 1024
BASE, FETCH = '.base.json', 'refresh.py'
UNPUBLISHED = {'node_modules', 'refresh.json'}
DRAFT_MAX_FILES, DRAFT_MAX_BYTES = 4000, 256 * 1024 * 1024     # a larger folder is not followed
NAME = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*', re.ASCII)
FILE_ID = re.compile(r'fl_[A-Za-z0-9_-]{4,64}', re.ASCII)
TEXT_MIME = {'.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
             '.json': 'application/json', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.svg': 'image/svg+xml'}
DATA_MIME = {'.avif': 'image/avif', '.gif': 'image/gif', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png',
             '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.woff2': 'font/woff2'}


class Sites:
    """`files` is the docfiles module, `problem` the Problem class the API maps to a status."""

    def __init__(self, home: Path, files, problem):
        self.root, self.states, self.shared = Path(home) / 'sites', Path(home) / 'sites-state', Path(home) / 'sites-shared'
        self.work = Path(home) / 'sites-work'
        self.files, self.problem = files, problem
        self._lock = threading.Lock()

    def _manifests(self):
        try:
            names = sorted(entry.name for entry in os.scandir(self.root) if entry.is_dir(follow_symlinks=False))
        except OSError:
            return
        for name in names:
            if len(name) > 64 or not NAME.fullmatch(name):
                continue
            path = self.root / name / MANIFEST
            try:
                if path.is_symlink() or path.stat().st_size > 64 * 1024:
                    continue
                data = json.loads(path.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                continue
            if isinstance(data, dict) and data.get('version') == 1 and isinstance(data.get('file'), str) and FILE_ID.fullmatch(data['file']):
                yield name, data

    def find(self, file_id: str) -> Optional[tuple]:
        """(name, manifest) of the folder that belongs to this artifact, or None. Two folders claiming one page is
        a mistake in publishing: neither is used."""
        hits = [hit for hit in self._manifests() if hit[1]['file'] == file_id]
        return hits[0] if len(hits) == 1 else None

    def _require(self, file_id: str) -> tuple:
        hit = self.find(file_id)
        if hit is None:
            raise self.problem('unavailable', 'This page has no site folder.')
        return hit

    def describe(self, file_id: str) -> dict:
        hit = self.find(file_id)
        return {'site': None if hit is None else {'name': hit[0], 'title': str(hit[1].get('title') or hit[0])[:180]}}

    def _place(self, base: Path, manifest: dict, raw: Any) -> tuple:
        """The folder and the path inside it that `raw` names in `base`, through a link when its first segment is one."""
        parts = self.files.segments(raw)
        if not parts or any(part.startswith('.') for part in parts):
            raise self.problem('unavailable', 'That file is not part of this site.')
        links = manifest.get('links')
        target = links.get(parts[0]) if isinstance(links, dict) else None
        if target is None:
            if len(parts) == 1 and parts[0].lower() == MANIFEST:
                raise self.problem('unavailable', 'That file is not part of this site.')
            return os.path.realpath(base), '/'.join(parts)
        inside = self.files.segments(target) if isinstance(target, str) else []
        folder = self.lent('/'.join(inside)) if inside and len(parts) > 1 else None
        if folder is None:
            raise self.problem('unavailable', 'That file is not available.')
        return folder, '/'.join(parts[1:])

    def lent(self, name: str) -> Optional[str]:
        """A folder that is lent to sites: the Documents data folder's when it has one of this name, else the shared one."""
        for base in (self.files.available_root(), os.path.realpath(self.shared) if self.shared.is_dir() and not self.shared.is_symlink() else None):
            if base is None:
                continue
            folder = self.files.resolve(base, name)
            if folder.stat is not None and os.path.isdir(folder.target):
                return folder.target
        return None

    def painting(self, name: Any) -> dict:
        """A picture, or the list, of the paintings a book can wear (books/covers.mjs), from the shared library."""
        def read(path, how):
            try:
                root = self.lent('paintings-v1')
                out = how(root, path) if root else {}
                return out if out.get('ok') else {}
            except (self.files.Refusal, OSError):
                return {}
        if name == 'index':     # without a library there are none, which is no error
            return {'text': read('covers.json', self.files.op_read_text).get('text')}
        if isinstance(name, str) and len(name) <= 120 and NAME.fullmatch(name):
            url = read(name + '/small.webp', self.files.op_read_data_url).get('url')
            if url:
                return {'url': url}
        raise self.problem('unavailable', 'There is no such painting here.')

    def _working(self, name: str, manifest: dict, head: int) -> Optional[Path]:
        """The working folder, when it was made from what is published now; else None. A site that reads accounts, or is
        kept in a folder of its own, is not followed."""
        folder = self.work / name
        try:
            if 'live' in manifest or manifest.get('source') or folder.is_symlink() or not folder.is_dir():
                return None
            if (folder / 'build.mjs').exists():       # its dist/ is what is published
                return None
            base = json.loads((folder / BASE).read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return None
        if not isinstance(base, dict):
            return None
        made_from = (base.get('file'), base.get('page'), base.get('release', 0))
        return folder if made_from == (manifest['file'], head, manifest.get('release', 0)) else None

    @staticmethod
    def _digests(folder: Path, fetched: bool) -> Optional[dict]:
        """{path: digest} of what would be published of `folder`, or None when it is too large to follow."""
        out, size = {}, 0
        for at, folders, names in os.walk(folder):
            top = Path(at) == folder
            folders[:] = [n for n in folders if n not in UNPUBLISHED and not n.startswith('.') and not (fetched and top and n == 'data')]
            for name in names:
                path = Path(at) / name
                if name.startswith('.') or name in UNPUBLISHED or (top and name == MANIFEST) or path.is_symlink():
                    continue
                size += path.stat().st_size
                if len(out) >= DRAFT_MAX_FILES or size > DRAFT_MAX_BYTES:
                    return None
                out[path.relative_to(folder).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
        return out

    def draft(self, file_id: str, head: int, text: Any) -> dict:
        """{release, stamp}: the published release, and a stamp of the working folder's files when they differ from it, None
        when there is no draft, False when that cannot be told just now (a step is half done). `head` and `text` are the page's
        in Artifacts, where index.html is kept."""
        name, manifest = self._require(file_id)
        out = {'release': manifest.get('release', 0), 'stamp': None}
        folder = self._working(name, manifest, head)
        if folder is None:
            return out
        try:
            if 'live' in json.loads((folder / MANIFEST).read_text(encoding='utf-8')):
                return out
            page, fetched = (folder / 'index.html').read_text(encoding='utf-8'), (folder / FETCH).exists()
            mine, published = self._digests(folder, fetched), self._digests(self.root / name, fetched)
        except (OSError, ValueError, TypeError):      # a file went away or is half written: the next step says more
            return {**out, 'stamp': False}
        if mine is None or published is None:
            return out
        if page != text or {**mine, 'index.html': None} != {**published, 'index.html': None}:
            out['stamp'] = hashlib.sha256(json.dumps(sorted(mine.items())).encode()).hexdigest()[:32]
        return out

    def read(self, file_id: str, raw: Any, draft_of: Optional[int] = None) -> dict:
        """A file of the site; with `draft_of` (the page's version now), one of its working folder."""
        name, manifest = self._require(file_id)
        base = self.root / name if draft_of is None else self._working(name, manifest, draft_of)
        if base is None:
            raise self.problem('unavailable', 'This site has no draft.')
        try:
            root, path = self._place(base, manifest, raw)
            ext = os.path.splitext(path)[1].lower()
            if ext in TEXT_MIME:
                out = self.files.op_read_text(root, path)
                if out.get('ok'):
                    return {'mime': TEXT_MIME[ext], 'text': out['text']}
            elif ext in DATA_MIME:
                out = self.files.op_read_data_url(root, path)
                if out.get('ok'):
                    return {'mime': DATA_MIME[ext], 'data': out['url'].split(',', 1)[1]}
        except (self.files.Refusal, OSError):
            pass
        raise self.problem('unavailable', 'That file is not available.')

    def _state_path(self, name: str) -> Path:
        return self.states / f'{name}.json'

    def _state(self, name: str) -> dict:
        path = self._state_path(name)
        try:
            saved = json.loads(path.read_text(encoding='utf-8'))
        except FileNotFoundError:
            return {'rev': 0, 'data': None}
        except (OSError, ValueError):
            saved = None
        # Never answered as empty: the page would save over what is there.
        if not isinstance(saved, dict) or type(saved.get('rev')) is not int or 'data' not in saved:
            raise self.problem('read_only', "What this site saved couldn't be read, so it was left as it is.")
        return {'rev': saved['rev'], 'data': saved['data']}

    def state(self, file_id: str) -> dict:
        return self._state(self._require(file_id)[0])

    def save(self, file_id: str, base: Any, data: Any) -> dict:
        name, _ = self._require(file_id)
        if type(base) is not int or base < 0:
            raise self.problem('invalid_input', 'The revision this is based on is required.')
        with self._lock:
            now = self._state(name)
            if now['rev'] != base:
                raise self.problem('stale_base', 'This site was changed in another window.', rev=now['rev'])
            body = json.dumps({'rev': base + 1, 'data': data}, ensure_ascii=False, separators=(',', ':')).encode('utf-8', 'replace')
            if len(body) > STATE_MAX_BYTES:
                raise self.problem('size_limit', 'A site can save at most 512 KiB.', limit=STATE_MAX_BYTES)
            self.states.mkdir(mode=0o700, parents=True, exist_ok=True)
            path = self._state_path(name)
            if base:
                self._replace(self.states / f'{name}.prev.json', path.read_bytes())
            self._replace(path, body)
        return {'rev': base + 1}

    def _replace(self, path: Path, body: bytes) -> None:
        fd, temp = tempfile.mkstemp(dir=self.states, prefix='.site-')
        try:
            with os.fdopen(fd, 'wb') as out:
                out.write(body)
                out.flush()
                os.fsync(out.fileno())
            os.replace(temp, path)
        except BaseException:
            if os.path.exists(temp):
                os.unlink(temp)
            raise
