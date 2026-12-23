"""What is left on each signed-in provider's plan, read with the logins Hermes already holds.

Hermes reads Codex, Google AI Ultra, OpenRouter and Claude itself. Ollama Cloud and Grok have no reader there; the two here
use the calls CodexBar found (https://github.com/steipete/CodexBar, MIT). A token goes only to the host that issued it, and
neither a token nor a reply is ever logged or returned.

Claude, OpenAI and Gemini do not tell an ordinary API key what is left, so those keys show what Hermes itself recorded spending
on them this month: an estimate from token counts and list prices, read from state.db.
"""
from __future__ import annotations

import logging
import math
import re
import sqlite3
import struct
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import closing
from contextvars import copy_context
from datetime import UTC, datetime
from urllib.parse import urlsplit

log = logging.getLogger(__name__)
KEEP_S, HTTP_S, ALL_S = 60.0, 8.0, 14.0
OLLAMA_URL = 'https://ollama.com/api/balance'
GROK_URL = 'https://cli-chat-proxy.grok.com/v1/billing?format=credits'
GROK_WEB_URL = 'https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig'

_lock = threading.Lock()
_kept: dict[str, tuple[float, dict]] = {}


class Unreadable(Exception):
    """A read that failed; its text is ours and safe to log."""


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        out = float(value)
    except ValueError:
        return None
    return out if math.isfinite(out) else None


def _time(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace('Z', '+00:00'))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def window(label, used, resets_at=None):
    resets_at = _time(resets_at)
    return {'label': label, 'left': round(100 - min(100.0, max(0.0, used)), 1), 'resets_at': resets_at.isoformat() if resets_at else None}


# ── Ollama Cloud ──

def parse_ollama(body):
    """This month's included credit, or the older session and weekly percentages; bought credit is a note beside either."""
    included = body.get('included') if isinstance(body.get('included'), dict) else {}
    windows, notes = [], []
    for key, label in (('session', 'Session'), ('weekly', 'Weekly')):
        part = included.get(key) if isinstance(included.get(key), dict) else {}
        left = _number(part.get('remaining_percent'))
        if left is not None:
            windows.append(window(label, 100 - left, part.get('resets_at')))
    allowance, balance = _number(included.get('allowance_usd')), _number(included.get('balance_usd'))
    if not windows and allowance and allowance > 0 and balance is not None:
        period = included.get('period') if isinstance(included.get('period'), dict) else {}
        windows.append(window('Monthly', (1 - balance / allowance) * 100, period.get('until')))
        notes.append(f'${balance:,.2f} of ${allowance:,.2f} left')
    bought = _number((body.get('purchased') or {}).get('balance_usd')) if isinstance(body.get('purchased'), dict) else None
    if bought:
        notes.append(f'${bought:,.2f} bought credit')
    if not windows and not bought:
        raise Unreadable('no allowance in the reply')
    return {'windows': windows, 'notes': notes, 'money': None if windows else bought}


# ── Grok ──

def _varint(data, at):
    value = shift = 0
    while at < len(data) and shift < 64:
        byte = data[at]
        at += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, at
        shift += 7
    raise Unreadable('a damaged reply')


def _fields(data):
    """One protobuf message as {field number: [values]}; anything malformed is an error, never a guess."""
    out, at = {}, 0
    while at < len(data):
        tag, at = _varint(data, at)
        number, kind = tag >> 3, tag & 7
        if kind == 0:
            value, at = _varint(data, at)
        elif kind in (1, 5, 2):
            size = {1: 8, 5: 4}.get(kind)
            if size is None:
                size, at = _varint(data, at)
            value, at = data[at:at + size], at + size
            if at > len(data):
                raise Unreadable('a damaged reply')
        else:
            raise Unreadable('a damaged reply')
        if not number:
            raise Unreadable('a damaged reply')
        out.setdefault(number, []).append(value)
    return out


def _message(fields, number):
    value = (fields.get(number) or [None])[0]
    return _fields(value) if isinstance(value, bytes) else {}


def parse_grok_web(data, now=None):
    """Percent used from grok.com's billing reply. The field is left out at zero, so an active period without it is 0."""
    if len(data) < 5 or data[0] != 0:
        raise Unreadable('no billing message')
    size = struct.unpack('>I', data[1:5])[0]
    if len(data) < 5 + size:
        raise Unreadable('a damaged reply')
    config = _message(_fields(data[5:5 + size]), 1)
    percent = (config.get(1) or [None])[0]
    if isinstance(percent, bytes) and len(percent) == 4:
        percent = struct.unpack('<f', percent)[0]
        if math.isfinite(percent) and 0 <= percent <= 100:
            return percent
    if percent is not None:
        raise Unreadable('an odd percentage')
    period, now = _message(config, 8), time.time() if now is None else now
    start, end = ((_message(period, n).get(1) or [None])[0] for n in (2, 3))
    if isinstance(start, int) and isinstance(end, int) and start <= now < end:
        return 0.0
    raise Unreadable('no current period')


def parse_grok(body, ask_web):
    config = body.get('config') if isinstance(body.get('config'), dict) else {}
    period = config.get('currentPeriod') if isinstance(config.get('currentPeriod'), dict) else {}
    amount = lambda key: _number(config[key].get('val', 0)) if isinstance(config.get(key), dict) else None
    used, cap = _number(config.get('creditUsagePercent')), amount('onDemandCap')
    if used is None and cap:
        used = (amount('onDemandUsed') or 0) / cap * 100
    if used is None:
        used = ask_web()
    kind = str(period.get('type') or '')
    label = 'Weekly' if kind.endswith('WEEKLY') else 'Monthly' if kind.endswith('MONTHLY') else 'Plan'
    return {'windows': [window(label, used, period.get('end') or config.get('billingPeriodEnd'))], 'notes': [], 'money': None}


# ── Reading ──

def _token(slug, hosts):
    from hermes_cli.runtime_provider import resolve_runtime_provider
    route = resolve_runtime_provider(requested=slug)
    url, token = urlsplit(str(route.get('base_url') or '')), route.get('api_key')
    if url.scheme != 'https' or url.hostname not in hosts:
        raise Unreadable('this login is for another address')
    if not isinstance(token, str) or not token.strip():
        raise Unreadable('no usable login')
    return token.strip(), str(route['base_url'])


def _ask(method, url, token, headers=None, **kw):
    import httpx
    reply = httpx.request(method, url, headers={'Accept': 'application/json', **(headers or {}), 'Authorization': f'Bearer {token}'},
                          timeout=HTTP_S, follow_redirects=False, **kw)
    if reply.status_code != 200:
        raise Unreadable(f'HTTP {reply.status_code}')
    return reply


def _json(reply):
    body = reply.json()
    if not isinstance(body, dict):
        raise Unreadable('not the expected reply')
    return body


def read_ollama():
    token, _ = _token('ollama-cloud', {'ollama.com'})
    return parse_ollama(_json(_ask('GET', OLLAMA_URL, token)))


def read_grok():
    from hermes_cli.auth_xai import xai_grok_proxy_headers_for
    token, base = _token('xai-oauth', {'cli-chat-proxy.grok.com', 'api.x.ai'})
    web = lambda: parse_grok_web(_ask('POST', GROK_WEB_URL, token, {
        'Accept': '*/*', 'Content-Type': 'application/grpc-web+proto', 'x-grpc-web': '1', 'Origin': 'https://grok.com'},
        content=b'\x00\x00\x00\x00\x02\x08\x00').content)
    return parse_grok(_json(_ask('GET', GROK_URL, token, {'x-xai-token-auth': 'xai-grok-cli', **xai_grok_proxy_headers_for(base)})), web)


def from_snapshot(snapshot):
    """Hermes' own snapshot in this plugin's shape. A dollar balance reaches us only as one of its text lines."""
    windows, notes, money = [], [], None
    for w in snapshot.windows:
        used = _number(w.used_percent)
        if used is not None:
            windows.append(window(w.label, used, w.reset_at))
    for line in snapshot.details:
        found = re.fullmatch(r'Credits balance: \$([\d,]+(?:\.\d+)?)', line)
        if found:
            money = float(found[1].replace(',', ''))
        notes.append(line)
    return {'windows': windows, 'notes': notes, 'money': money}


def hermes_reader(slug):
    def reader():
        from agent.account_usage import fetch_account_usage
        failures = []
        snapshot = fetch_account_usage(slug, on_error=failures.append)
        if snapshot is None:
            if failures:
                raise Unreadable(type(failures[0]).__name__)
            return None
        if not snapshot.available:
            # An API key has no plan to report, which is not a failure.
            if slug == 'anthropic' and 'OAuth' in (snapshot.unavailable_reason or ''):
                return None
            raise Unreadable('Hermes could not read it')
        return from_snapshot(snapshot)
    return reader


def login_kinds(slug):
    from hermes_cli.auth import read_credential_pool
    return {entry.get('auth_type') for entry in read_credential_pool().get(slug) or [] if isinstance(entry, dict)}


def spent(slug, name, now=None):
    """This profile's estimated spend on one API key since the first of the month, local time. A subscription login has no such row."""
    from hermes_constants import get_hermes_home
    path = get_hermes_home() / 'state.db'
    if login_kinds(slug) != {'api_key'} or not path.is_file():
        return None
    month = datetime.fromtimestamp(time.time() if now is None else now).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    with closing(sqlite3.connect(f'{path.as_uri()}?mode=ro', uri=True, timeout=2)) as db:
        cost, unpriced = db.execute(
            """SELECT SUM(estimated_cost_usd), SUM(CASE WHEN estimated_cost_usd = 0 AND input_tokens + output_tokens > 0 THEN api_call_count END)
               FROM session_model_usage WHERE billing_provider = ? AND last_seen >= ? AND COALESCE(cost_status, '') != 'included'""",
            (slug, month.timestamp())).fetchone()
    cost = round(cost or 0, 2)
    if cost <= 0:
        return None
    notes = [f"{unpriced} call{' had' if unpriced == 1 else 's had'} no known price and {'is' if unpriced == 1 else 'are'} not counted"] if unpriced else []
    return {'name': name, 'windows': [], 'notes': notes, 'money': None, 'spent': cost}


def key_spend(slug, name):
    return slug, name, lambda: spent(slug, name)


PROVIDERS = (
    ('openai-codex', 'Codex', hermes_reader('openai-codex')),
    ('anthropic', 'Claude', hermes_reader('anthropic')),
    ('google-ai-ultra', 'Google', hermes_reader('google-ai-ultra')),
    ('ollama-cloud', 'Ollama', read_ollama),
    ('xai-oauth', 'Grok', read_grok),
    ('openrouter', 'OpenRouter', hermes_reader('openrouter')),
    key_spend('anthropic', 'Claude API'),
    key_spend('openai-api', 'OpenAI API'),
    key_spend('gemini', 'Gemini API'),
)


def signed_in():
    from hermes_cli.auth import read_credential_pool
    return {slug for slug, entries in read_credential_pool().items() if entries}


def _row(slug, name, reader):
    row = {'id': slug, 'name': name, 'windows': [], 'notes': [], 'money': None, 'spent': None, 'failed': False}
    try:
        found = reader()
    except Exception as exc:  # one provider's trouble never hides the others; only our own words or a class name are logged
        log.info('plan usage: %s could not be read (%s)', slug, exc if isinstance(exc, Unreadable) else type(exc).__name__)
        return {**row, 'failed': True}
    if not found or not (found['windows'] or found['money'] is not None or found.get('spent')):
        return None
    # The window that runs out first is the one that matters.
    return {**row, **found, 'windows': sorted(found['windows'], key=lambda w: w['left'])}


def read(providers=None, now=time.monotonic):
    from hermes_constants import hermes_home_key
    home = hermes_home_key()
    with _lock:
        kept = _kept.get(home)
        if kept and now() - kept[0] < KEEP_S:
            return kept[1]
        have = signed_in()
        wanted = [p for p in (PROVIDERS if providers is None else providers) if p[0] in have]
        pool = ThreadPoolExecutor(max_workers=max(1, len(wanted)), thread_name_prefix='pm-plan-usage')
        try:
            jobs = [(p, pool.submit(copy_context().run, _row, *p)) for p in wanted]
            wait([job for _, job in jobs], timeout=ALL_S)
            rows = [job.result() if job.done() else {'id': p[0], 'name': p[1], 'windows': [], 'notes': [], 'money': None, 'spent': None, 'failed': True}
                    for p, job in jobs]
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        out = {'providers': [r for r in rows if r], 'read_at': datetime.now(UTC).isoformat()}
        _kept[home] = (now(), out)
        return out
