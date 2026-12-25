"""Reads Artifacts through the Spaces plugin that owns it (plugins/workbench). Read only: the list for the picker, and
the current text of one attached item. An install without that plugin simply has no artifacts to offer."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

NAME = 'pm_projects_workbench_api'


def _api(home: Path):
    if NAME in sys.modules:
        return sys.modules[NAME]
    path = Path(home) / 'plugins' / 'workbench' / 'dashboard' / 'plugin_api.py'
    if not path.is_file():
        return None
    spec = importlib.util.spec_from_file_location(NAME, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[NAME] = module
    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(NAME, None)
        raise
    return module


def items(home: Path) -> list[dict]:
    api = _api(home)
    if api is None:
        return []
    rows = api._drive_items(None, 'all', 'all', None, 'modified')['items']
    return [{'kind': r['kind'], 'id': r['id'], 'title': r.get('title') or 'Untitled', 'subtype': r.get('subtype') or ''}
            for r in rows if r['kind'] in ('file', 'page', 'canvas')]


def read(home: Path, kind: str, target: str) -> str:
    api = _api(home)
    if api is None:
        raise LookupError('Artifacts is not available here.')
    if kind == 'file':
        return api._drive().context_file_revision(target, 'head').get('text') or ''
    if kind == 'page':
        head = next((r.get('head') for r in api._drive_items(None, 'page', 'all', None, 'modified')['items'] if r['id'] == target), None)
        if head is None:
            raise LookupError('That page is no longer in Artifacts.')
        return api._store().context_revision(target, head).get('markdown') or ''
    return api._canvas().read(target, 'head', with_bytes=True).get('text') or ''
