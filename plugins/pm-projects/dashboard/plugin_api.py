"""The project page's routes, mounted at /api/plugins/pm-projects/. Default profile only."""
from __future__ import annotations

import importlib.util
import json
import logging
import re
import sys
from pathlib import Path

from fastapi import APIRouter, Body, HTTPException

ROOT = Path(__file__).resolve().parent.parent
log = logging.getLogger(__name__)
router = APIRouter()


def _load(name: str):
    """A fresh copy each time this file is loaded: Hermes loads it again when the plugin is updated, and only drops its own modules."""
    key = f'pm_projects_{name}'
    spec = importlib.util.spec_from_file_location(key, ROOT / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[key] = module
    spec.loader.exec_module(module)
    return module


st, dr = _load('store'), _load('drive')
Problem = st.Problem
# The files Hermes itself reads from a folder, in its own order: the first one found is the one it uses.
FOLDER_FILES = ('.hermes.md', 'HERMES.md', 'AGENTS.override.md', 'AGENTS.md', 'agents.md', 'CLAUDE.md', '.cursorrules')


def _home() -> Path:
    from hermes_constants import get_hermes_home
    return Path(get_hermes_home())


def _default(home: Path) -> bool:
    from hermes_constants import profile_name_for_home
    return profile_name_for_home(home) == 'default'


def _projects_dir() -> Path:
    return Path.home() / 'Projects'


def _call(run):
    """Run one request; a Problem is an answer the page can show, anything else is logged and stays private."""
    try:
        home = _home()
        if not _default(home):
            raise Problem('unsupported_profile', 'Projects are kept by the default profile.', 403)
        from hermes_cli import projects_db as pdb
        return run(home, pdb)
    except Problem as p:
        raise HTTPException(p.status, {'code': p.code, 'safeMessage': p.message})
    except HTTPException:
        raise
    except Exception:
        log.exception('pm-projects request failed')
        raise HTTPException(500, {'code': 'failed', 'safeMessage': 'That did not work. Nothing was changed.'})


def _project(pdb, pid: str):
    if pid == st.HOME:
        return st.Home
    with pdb.connect_closing() as conn:
        found = pdb.get_project(conn, pid)
    if found is None or found.archived or 'default' not in found.agents:
        raise Problem('missing', 'This project is no longer in Hermes.', 404)
    return found


def _real(pdb, pid: str):
    if pid == st.HOME:
        raise Problem('home', 'Home has no folders or notes of its own.')
    return _project(pdb, pid)


def _under(path, folders) -> bool:
    if not path:
        return False
    try:
        at = Path(path).expanduser().resolve()
        return any(at == Path(f.path).resolve() or Path(f.path).resolve() in at.parents for f in folders)
    except OSError:
        return False


def _cron(**args) -> dict:
    from tools.cronjob_tools import cronjob
    out = json.loads(cronjob(**args))
    if out.get('error') or out.get('success') is False:
        raise Problem('job', str(out.get('error') or 'Hermes did not accept that job.'))
    return out


def _jobs(project) -> list[dict]:
    mine = (lambda j: not j.get('workdir')) if project is st.Home else (lambda j: _under(j.get('workdir'), project.folders))
    return [{k: j.get(k) for k in ('job_id', 'name', 'schedule', 'next_run_at', 'enabled', 'state', 'prompt_preview')}
            for j in _cron(action='list', include_disabled=True).get('jobs', []) if mine(j)]


def _own_job(project, job_id: str) -> None:
    if job_id not in {j['job_id'] for j in _jobs(project)}:
        raise Problem('missing', 'That job is not one of this project\'s.', 404)


def _general(home) -> list[dict]:
    """Hermes' own memory, to read: what it keeps about the user, then what it keeps for itself."""
    out = []
    for title, name in (('About you', 'USER.md'), ('What Hermes keeps in mind', 'MEMORY.md')):
        try:
            rows = [r.strip() for r in (home / 'memories' / name).read_text(encoding='utf-8').split('\n§\n')]
        except OSError:
            rows = []
        out.append({'title': title, 'entries': [r for r in rows if r]})
    return out


def _payload(home, project) -> dict:
    store = st.Store(home)
    main = project.primary_path or (project.folders[0].path if project.folders else None)
    seen = next((n for n in FOLDER_FILES if main and (Path(main) / n).is_file()), None)
    try:
        jobs, jobs_error = _jobs(project), None
    except Exception:
        log.warning('pm-projects: jobs unreadable', exc_info=True)
        jobs, jobs_error = [], 'Scheduled jobs could not be read.'
    return {'project': {'id': project.id, 'name': project.name, 'description': project.description or '', 'path': main,
                        'folders': [{'path': f.path, 'main': bool(f.is_primary), 'exists': Path(f.path).is_dir()} for f in project.folders]},
            'instructions': store.instructions(project.id), 'folderFile': seen, 'files': store.context(project.id), 'notes': store.notes(project.id),
            **({'general': _general(home)} if project is st.Home else {}), 'jobs': jobs, 'jobsError': jobs_error, 'limits': {'instructions': st.INSTRUCTIONS_MAX, 'note': st.NOTE_MAX}}


@router.get('/projects')
def projects():
    def run(home, pdb):
        with pdb.connect_closing() as conn:
            rows = pdb.list_projects(conn)
        return {'projects': [{'id': p.id, 'name': p.name, 'description': p.description or '', 'path': p.primary_path} for p in rows if 'default' in p.agents]}
    return _call(run)


@router.post('/projects')
def create(body: dict = Body(...)):
    """A project from a name alone: without a folder of its own it gets a new one in ~/Projects."""
    def run(home, pdb):
        name = st.one_line(body.get('name'), 80)
        if not name:
            raise Problem('empty', 'A project needs a name.')
        folder, made = body.get('folder'), None
        if folder:
            path = Path(str(folder)).expanduser()
            if not path.is_absolute() or not path.is_dir():
                raise Problem('no_folder', 'That folder could not be found.')
            if path.resolve() == Path.home().resolve():
                return {'id': st.HOME}   # the home folder is Home already; a second one would take its chats
        else:
            slug = re.sub(r'[\\/:\x00-\x1f]+', ' ', name).strip(' .') or 'Project'
            path = _projects_dir() / slug
            for n in range(2, 100):
                if not path.exists():
                    break
                path = _projects_dir() / f'{slug} {n}'
            path.mkdir(parents=True)
            made = path
        try:
            with pdb.connect_closing() as conn:
                pid = pdb.create_project(conn, name=name, folders=[str(path)], description=st.one_line(body.get('description'), 300) or None)
        except ValueError as exc:
            if made:
                made.rmdir()   # only ever the empty folder made above
            raise Problem('invalid_input', str(exc)[:1].upper() + str(exc)[1:] + '.')
        return {'id': pid}
    return _call(run)


@router.post('/adopt')
def adopt(body: dict = Body(...)):
    """A folder the sidebar lists by itself (Hermes found a repository there) becomes a project of its own, once."""
    def run(home, pdb):
        path = Path(str(body.get('path') or ''))
        if not path.is_absolute() or not path.is_dir() or path.resolve() in (Path.home().resolve(), Path('/')):
            raise Problem('no_folder', 'That folder could not be found.')
        with pdb.connect_closing() as conn:
            known = pdb.find_by_primary_path(conn, str(path))
            return {'id': known.id if known else pdb.create_project(conn, name=st.one_line(path.name, 80), folders=[str(path)])}
    return _call(run)


@router.get('/projects/{pid}')
def project(pid: str):
    return _call(lambda home, pdb: _payload(home, _project(pdb, pid)))


@router.put('/projects/{pid}/about')
def about(pid: str, body: dict = Body(...)):
    def run(home, pdb):
        _real(pdb, pid)
        with pdb.connect_closing() as conn:
            pdb.update_project(conn, pid, description=st.one_line(body.get('description'), 300))
        return _payload(home, _project(pdb, pid))
    return _call(run)


@router.put('/projects/{pid}/instructions')
def instructions(pid: str, body: dict = Body(...)):
    return _call(lambda home, pdb: st.Store(home).set_instructions(_project(pdb, pid).id, body.get('text'), body.get('version')))


@router.post('/projects/{pid}/folders')
def add_folder(pid: str, body: dict = Body(...)):
    def run(home, pdb):
        _real(pdb, pid)
        path = Path(str(body.get('path') or '')).expanduser()
        if not path.is_absolute() or not path.is_dir():
            raise Problem('no_folder', 'That folder could not be found.')
        if path.resolve() in (Path.home().resolve(), Path('/')):
            raise Problem('too_wide', 'That folder holds everything. Pick one inside it.')
        with pdb.connect_closing() as conn:
            pdb.add_folder(conn, pid, str(path))
        return _payload(home, _project(pdb, pid))
    return _call(run)


@router.post('/projects/{pid}/folders/remove')
def remove_folder(pid: str, body: dict = Body(...)):
    """Takes the folder off the project. The folder itself is not touched."""
    def run(home, pdb):
        found = _real(pdb, pid)
        if any(f.path == body.get('path') and f.is_primary for f in found.folders):
            raise Problem('main', 'The main folder stays with the project.')
        with pdb.connect_closing() as conn:
            pdb.remove_folder(conn, pid, str(body.get('path') or ''))
        return _payload(home, _project(pdb, pid))
    return _call(run)


@router.get('/drive')
def drive_items():
    return _call(lambda home, pdb: {'items': dr.items(home)})


@router.post('/projects/{pid}/files')
def attach(pid: str, body: dict = Body(...)):
    return _call(lambda home, pdb: {'files': st.Store(home).attach(_project(pdb, pid).id, body.get('kind'), body.get('id'), body.get('title'))})


@router.post('/projects/{pid}/files/remove')
def detach(pid: str, body: dict = Body(...)):
    return _call(lambda home, pdb: {'files': st.Store(home).detach(_project(pdb, pid).id, body.get('kind'), body.get('id'))})


def _with_notes(home, pid, change):
    store = st.Store(home)
    change(store)
    return {'notes': store.notes(pid)}


@router.post('/projects/{pid}/notes')
def add_note(pid: str, body: dict = Body(...)):
    return _call(lambda home, pdb: _with_notes(home, _real(pdb, pid).id, lambda s: s.add_note(pid, body.get('text'), 'you')))


@router.put('/projects/{pid}/notes/{nid}')
def edit_note(pid: str, nid: str, body: dict = Body(...)):
    return _call(lambda home, pdb: _with_notes(home, _real(pdb, pid).id, lambda s: s.edit_note(pid, nid, body.get('text'))))


@router.delete('/projects/{pid}/notes/{nid}')
def remove_note(pid: str, nid: str):
    return _call(lambda home, pdb: _with_notes(home, _real(pdb, pid).id, lambda s: s.remove_note(pid, nid)))


@router.post('/projects/{pid}/jobs')
def add_job(pid: str, body: dict = Body(...)):
    def run(home, pdb):
        found = _project(pdb, pid)
        prompt, schedule = str(body.get('prompt') or '').strip(), st.one_line(body.get('schedule'), 120)
        if not prompt or not schedule:
            raise Problem('empty', 'A job needs what to do and when.')
        main = found.primary_path or (found.folders[0].path if found.folders else None)
        if found is not st.Home and (not main or not Path(main).is_dir()):
            raise Problem('no_folder', "This project's main folder could not be found.")
        _cron(action='create', name=st.one_line(body.get('name'), 80) or st.one_line(prompt, 48), prompt=prompt, schedule=schedule, workdir=main)
        return {'jobs': _jobs(found)}
    return _call(run)


@router.post('/projects/{pid}/jobs/{job_id}/{action}')
def change_job(pid: str, job_id: str, action: str):
    def run(home, pdb):
        found = _project(pdb, pid)
        if action not in ('pause', 'resume', 'remove'):
            raise Problem('invalid_input', 'Unknown action.')
        _own_job(found, job_id)
        _cron(action=action, job_id=job_id)
        return {'jobs': _jobs(found)}
    return _call(run)
