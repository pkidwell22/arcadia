"""What the jobs page and the chat previews ask, mounted at /api/plugins/pm-extras/.

Everything is asked of Hermes's own routes, in this process, so its rules hold here too: what a job may be, who may run it,
which chat an id means. Nothing is stored. A Hermes that has moved one of those routes answers 501, and the page then
offers Hermes's own.
"""
from __future__ import annotations

import importlib
import logging
import re

from fastapi import APIRouter, Body, HTTPException, Request

log = logging.getLogger(__name__)
router = APIRouter()
ID = re.compile(r'[\w.:@-]{1,200}')
TEXT_MAX, SAID_MAX, SPOKEN = 20_000, 1_600, 6
JOB = ('id', 'name', 'schedule', 'schedule_display', 'enabled', 'state', 'next_run_at', 'last_run_at', 'last_status', 'last_error',
       'last_delivery_error', 'deliver', 'script', 'no_agent', 'model', 'skills', 'workdir')
RUN = ('id', 'title', 'started_at', 'ended_at', 'last_active', 'is_active', 'message_count', 'source', 'status')


def _profile() -> str:
    """The profile this request is for. Without a name the jobs of every profile would be listed as one."""
    from hermes_constants import get_hermes_home, profile_name_for_home
    return profile_name_for_home(get_hermes_home()) or 'default'


async def _ask(module: str, name: str, *args, **kw):
    try:
        route = getattr(importlib.import_module(f'hermes_cli.web_routers.{module}'), name)
    except (ImportError, AttributeError):
        log.warning('pm-extras: this Hermes has no %s.%s', module, name)
        raise HTTPException(501, 'This version of Hermes keeps this somewhere else.') from None
    return await route(*args, **kw)


def _id(value: str) -> str:
    if not ID.fullmatch(value):
        raise HTTPException(404, 'Not found.')
    return value


def _job(row: dict) -> dict:
    return {k: row.get(k) for k in JOB}


def _fields(body: dict) -> dict:
    """Only what the page's own form has; the rest of a job stays as it is."""
    out = {}
    for key, limit in (('name', 200), ('prompt', TEXT_MAX), ('schedule', 200), ('deliver', 300)):
        if key in body:
            value = str(body[key] or '').strip()
            if len(value) > limit:
                raise HTTPException(400, f'That is too long: {len(value):,} characters, up to {limit:,} fit.')
            out[key] = value
    if 'schedule' in out and not out['schedule']:
        raise HTTPException(400, 'Say when it should run.')
    return out


@router.get('/jobs')
async def jobs():
    return {'jobs': [_job(j) for j in await _ask('cron', 'list_cron_jobs', _profile())]}


@router.get('/targets')
async def targets():
    found = await _ask('cron', 'get_cron_delivery_targets', _profile())
    return {'targets': [{'id': t['id'], 'name': t.get('name') or t['id']} for t in found['targets'] if t.get('home_target_set')]}


@router.get('/jobs/{job_id}')
async def job(job_id: str):
    row = await _ask('cron', 'get_cron_job', _id(job_id), _profile())
    try:
        runs = (await _ask('cron', 'list_cron_job_runs', job_id, _profile(), 20))['runs']
    except Exception:  # a job is still worth showing without its past
        log.warning('pm-extras: runs of a job could not be read', exc_info=True)
        runs = None
    return {'job': {**_job(row), 'prompt': row.get('prompt') or ''}, 'runs': None if runs is None else [{k: r.get(k) for k in RUN} for r in runs]}


@router.post('/jobs')
async def create(body: dict = Body(...)):
    fields = _fields(body)
    if not fields.get('prompt') or not fields.get('schedule'):
        raise HTTPException(400, 'A job needs something to do and a time.')
    cron = importlib.import_module('hermes_cli.web_routers.cron')
    made = await _ask('cron', 'create_cron_job', cron.CronJobCreate(**{k: v for k, v in fields.items() if v}), _profile())
    return {'id': made.get('id')}


@router.put('/jobs/{job_id}')
async def update(job_id: str, body: dict = Body(...)):
    cron = importlib.import_module('hermes_cli.web_routers.cron')
    return {'job': _job(await _ask('cron', 'update_cron_job', _id(job_id), cron.CronJobUpdate(updates=_fields(body)), _profile()))}


@router.post('/jobs/{job_id}/{action}')
async def act(job_id: str, action: str, request: Request):
    _id(job_id)
    if action == 'run':
        await _ask('cron', 'trigger_cron_job', job_id, _profile(), request)
    elif action in ('pause', 'resume', 'stop'):
        await _ask('cron', {'pause': 'pause_cron_job', 'resume': 'resume_cron_job', 'stop': 'cancel_cron_job'}[action], job_id, _profile())
    else:
        raise HTTPException(404, 'Not found.')
    return {'ok': True}


@router.delete('/jobs/{job_id}')
async def remove(job_id: str):
    await _ask('cron', 'delete_cron_job', _id(job_id), _profile())
    return {'ok': True}


def _words(content) -> str:
    """The words of a stored message, without its pictures and files."""
    if isinstance(content, list):
        content = '\n'.join(str(p.get('text') or '') for p in content if isinstance(p, dict) and p.get('type') in ('text', 'input_text', 'output_text'))
    return content.strip() if isinstance(content, str) else ''


def said(messages: list[dict]) -> list[dict]:
    """What was said last by the person and the model: no tools, no notices, nothing the chat itself hides."""
    out: list[dict] = []
    for m in reversed(messages):
        if len(out) == SPOKEN:
            break
        if m.get('role') not in ('user', 'assistant') or m.get('display_kind'):
            continue
        text = _words(m.get('content'))
        # Files and pictures sent along stand in the text as references, before the words.
        text = re.sub(r'(?m)^\s*(?:@(?:file|image|folder|url|work):(?:`[^`]*`|\S+)\s*)+', '', text).strip()
        if text:
            out.append({'role': m['role'], 'text': text if len(text) <= SAID_MAX else re.sub(r'\s+\S*$', '', text[:SAID_MAX]) + '…'})
    return out[::-1]


@router.get('/chats/{session_id}')
async def chat(session_id: str):
    _id(session_id)
    row = await _ask('sessions', 'get_session_detail', session_id, _profile())
    page = await _ask('sessions', 'get_session_messages', session_id, profile=_profile(), limit=16, offset=0, order='latest',
                      include_compacted=False, inline_images=False, tool_preview_chars=80, before_cursor=None, request=None)
    return {'title': row.get('title') or row.get('preview') or '', 'model': row.get('model') or '', 'messages': row.get('message_count') or 0,
            'at': row.get('last_active') or row.get('started_at'), 'said': said(page.get('messages') or [])}
