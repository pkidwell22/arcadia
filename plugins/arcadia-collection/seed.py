"""Puts the collection in Artifacts, each thing once.

What was added is written down in `<home>/arcadia-collection.json`. A thing that is named there is never added again, so what
someone deletes stays away and what they change stays theirs, also after an update. A site or a book that is there already is
left as it is.
"""
from __future__ import annotations

import importlib.util
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONTENT = HERE / 'content'
SITES = ('paintings', 'weather', 'arcade')
# Some editions carry their whole title page in the title.
TITLES = {'alice': 'Alice in Wonderland', 'frankenstein': 'Frankenstein', 'moby-dick': 'Moby-Dick', 'the-odyssey': 'The Odyssey', 'walden': 'Walden'}


def _load(path: Path, name: str):
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        try:
            spec.loader.exec_module(module)
        except BaseException:
            del sys.modules[name]
            raise
    return sys.modules[name]


def _copy(source: Path, target: Path) -> None:
    """The whole folder or none of it."""
    fresh = target.with_name('.%s.new' % target.name)
    shutil.rmtree(fresh, ignore_errors=True)
    fresh.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    shutil.copytree(source, fresh)
    os.rename(fresh, target)


def _site(home: Path, name: str) -> str:
    if (home / 'sites' / name).exists() or (home / 'sites-work' / name).exists():
        return 'left as it was'
    tools = [*sorted(home.glob('skills/**/meadows-sites/scripts/site.py')), home / 'plugins/workbench/skills/meadows-sites/scripts/site.py']
    tool = _load(next(path for path in tools if path.is_file()), 'arcadia_collection_sites')
    if name == 'paintings' and not (home / 'sites-shared/paintings-v1').exists():
        _copy(CONTENT / 'paintings-v1', home / 'sites-shared/paintings-v1')
    _copy(CONTENT / 'sites' / name, home / 'sites-work' / name)
    try:
        return tool.Sites(home).publish(name, 'Came with Arcadia')['file']
    except BaseException:
        shutil.rmtree(home / 'sites-work' / name, ignore_errors=True)      # ours, made a moment ago
        raise


def _book(home: Path, path: Path) -> str:
    module = _load(home / 'plugins/workbench/dashboard/books_store.py', 'arcadia_collection_books')
    folder = Path(os.environ.get('HERMES_WORKBENCH_BOOKS_DIR', '').strip() or home / 'workbench/books').expanduser()
    store = module.BooksStore(home / 'workbench/books.sqlite3', folder)
    done = store.import_file(path, None, path.name)
    if path.stem in TITLES and not done['duplicate']:
        with store._write() as db:
            db.execute('UPDATE books SET title=? WHERE id=?', (TITLES[path.stem], done['book']['id']))
    return done['book']['id']


def seed(home: Path) -> dict:
    """{thing: what became of it} for what was tried now."""
    home, now = Path(home), {}
    if home.parent.name == 'profiles' or not (home / 'plugins/workbench/dashboard/drive_store.py').is_file():
        return {}       # Artifacts belongs to the default profile; without it there is nowhere to put these yet
    with open(home / '.arcadia-collection.lock', 'w') as lock:
        try:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except ImportError:
            pass
        except OSError:
            return {}   # another Hermes process is at it
        record = home / 'arcadia-collection.json'
        try:
            added = json.loads(record.read_text(encoding='utf-8'))
        except FileNotFoundError:
            added = {}
        jobs = [*((name, _site, name) for name in SITES), *((path.stem, _book, path) for path in sorted((CONTENT / 'books').glob('*.epub')))]
        for name, add, what in jobs:
            if name in added:
                continue
            try:
                added[name] = now[name] = add(home, what)
            except Exception as problem:
                now[name] = 'not added: %s' % problem
                continue
            fresh = record.with_name('.%s.new' % record.name)
            fresh.write_text(json.dumps(added, indent=1), encoding='utf-8')
            os.replace(fresh, record)
    return now


if __name__ == '__main__':
    print(json.dumps(seed(Path(sys.argv[1]).expanduser()), indent=1))
