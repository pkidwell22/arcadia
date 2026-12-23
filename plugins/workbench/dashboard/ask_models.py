"""Ask with a chosen model (CONTRACT.md section 9): the models this profile can answer with, and one question sent
to one of them.

The plugin backend runs inside the gateway's process, so it uses the agent's own code: the model list is the
inventory the app's chat model picker shows (`hermes_cli.inventory.build_model_options_payload`, explicit providers
only), and the call is `agent.auxiliary_client.call_llm` with that provider and model, no tools. Every import of agent
code happens inside a function, so a gateway without it still loads this module; then nothing is offered. The client
names a provider and a model from the list and nothing else: no endpoint, no key. No question, answer, model name or
error text is logged here; the router logs its one line of codes and sizes.
"""
from __future__ import annotations

import logging
from typing import Any, Callable, Optional

CAP = 'ask.models.v1'
MAX_INSTRUCTIONS = 256 * 1024       # bytes (UTF-8); today's Ask sends under 2 KiB
MAX_INPUT = 256 * 1024              # bytes; today's Ask sends at most about 40 KiB
MIN_TOKENS, MAX_TOKENS, DEFAULT_TOKENS = 16, 8192, 1024
TIMEOUT = 120.0                     # seconds for one answer
MAX_NAME = 200
# Not single models: the mixture-of-agents facade runs several models per call.
_SKIP = {'moa'}

log = logging.getLogger('hermes.workbench')


class Problem(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message

    def body(self) -> dict:
        return {'code': self.code, 'safeMessage': self.message}


def _agent() -> Optional[dict]:
    """The agent functions this module needs, or None when this process does not have them."""
    try:
        from agent.auxiliary_client import call_llm, extract_content_or_reasoning
        from hermes_cli.inventory import build_model_options_payload, load_picker_context
    except Exception:
        return None
    return {'call': call_llm, 'extract': extract_content_or_reasoning,
            'payload': lambda: build_model_options_payload(load_picker_context(), explicit_only=True)}


_ready: Optional[bool] = None


def available() -> bool:
    """Whether the agent code imports here (asked once per process; it cannot appear later without a restart)."""
    global _ready
    if _ready is None:
        _ready = _agent() is not None
    return _ready


def _name(value: Any) -> str:
    text = value.strip() if isinstance(value, str) else ''
    return text if 0 < len(text) <= MAX_NAME and text.isprintable() else ''


def _model_id(entry: Any) -> str:
    if isinstance(entry, dict):
        entry = entry.get('id') or entry.get('name')
    return _name(entry)


def options(payload: Optional[Callable[[], dict]] = None) -> dict:
    """{models: [{provider, providerName, model}], default: {provider, model} | None}. Providers that are configured
    and signed in only, in the picker's order; the profile's current model is the default (and listed under its
    provider when the catalogue leaves it out). Any failure is an empty list."""
    empty = {'models': [], 'default': None}
    if payload is None:
        agent = _agent()
        if agent is None:
            return empty
        payload = agent['payload']
    try:
        out = payload()
    except Exception:
        log.debug('workbench ask: model list unavailable', exc_info=False)
        return empty
    rows = out.get('providers') if isinstance(out, dict) else None
    if not isinstance(rows, list):
        return empty
    current_provider = _name(out.get('provider')).lower()
    current_model = _name(out.get('model'))
    models, seen, default = [], set(), None
    for row in rows:
        if not isinstance(row, dict) or row.get('authenticated') is False:
            continue
        slug = _name(row.get('slug'))
        if not slug or slug.lower() in _SKIP:
            continue
        label = _name(row.get('name')) or slug
        ids = [_model_id(entry) for entry in (row.get('models') if isinstance(row.get('models'), list) else [])]
        aliases = {slug.lower(), *(str(a).strip().lower() for a in row.get('aliases') or [] if isinstance(a, str))}
        mine = bool(current_model) and (bool(row.get('is_current')) or current_provider in aliases)
        if mine and default is None:
            if current_model not in ids:
                ids.insert(0, current_model)
            default = {'provider': slug, 'model': current_model}
        for model in ids:
            if model and (slug, model) not in seen:
                seen.add((slug, model))
                models.append({'provider': slug, 'providerName': label, 'model': model})
    return {'models': models, 'default': default}


def _text(body: dict, key: str, limit: int, required: bool) -> str:
    value = body.get(key, '')
    if value is None:
        value = ''
    if not isinstance(value, str) or '\x00' in value:
        raise Problem('invalid_input', 'The question was not in a form that can be sent.')
    if len(value.encode('utf-8', 'surrogatepass')) > limit:
        raise Problem('size_limit', f'The question with its text is larger than {limit // 1024} KiB, so nothing was sent.')
    if required and not value.strip():
        raise Problem('invalid_input', 'There is no question to send.')
    return value


def _tokens(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return DEFAULT_TOKENS
    return max(MIN_TOKENS, min(MAX_TOKENS, int(value)))


def _strip_fence(text: str) -> str:
    if not text.startswith('```'):
        return text
    lines = text.splitlines()
    if len(lines) >= 2 and lines[-1].strip() == '```':
        return '\n'.join(lines[1:-1]).strip()
    return text


def ask(body: Any, agent: Optional[dict] = None, listed: Optional[dict] = None) -> dict:
    """One question to one listed model. -> {text, provider, model}: the provider and model that answered (the
    agent's route, which may be a configured fallback), else the ones asked for."""
    if not isinstance(body, dict):
        raise Problem('invalid_input', 'The question was not in a form that can be sent.')
    allowed = {'instructions', 'input', 'max_tokens', 'provider', 'model'}
    if set(body) - allowed:
        raise Problem('invalid_input', 'The question carried something that cannot be sent.')
    instructions = _text(body, 'instructions', MAX_INSTRUCTIONS, False)
    question = _text(body, 'input', MAX_INPUT, True)
    provider, model = _name(body.get('provider')), _name(body.get('model'))
    agent = agent if agent is not None else _agent()
    if agent is None:
        raise Problem('unavailable', "Choosing a model isn't available on this connection.")
    if not provider or not model:
        raise Problem('invalid_input', 'Choose a model to send the question to.')
    listed = listed if listed is not None else options(agent['payload'])
    if not any(row['provider'] == provider and row['model'] == model for row in listed['models']):
        raise Problem('unknown_model', 'That model is not one this profile can use now. Choose another.')
    messages = ([{'role': 'system', 'content': instructions}] if instructions.strip() else []) + [{'role': 'user', 'content': question}]
    route: dict = {}
    try:
        response = agent['call'](None, provider=provider, model=model, messages=messages, max_tokens=_tokens(body.get('max_tokens')),
                                 temperature=0.3, timeout=TIMEOUT, route_info=route)
    except Exception as error:
        raise Problem('model_failed', _failure(error)) from None
    text = _strip_fence((agent['extract'](response) or '').strip())
    if not text:
        raise Problem('model_failed', 'The model returned no answer.')
    answered = _name(route.get('model'))
    return {'text': text, 'provider': _name(route.get('provider')) or provider,
            'model': answered if answered and answered != 'default' else model}


def _failure(error: BaseException) -> str:
    """A plain sentence for a failed call, from its kind only: the agent's error text can carry an endpoint or worse."""
    kind = type(error).__name__.lower()
    if 'timeout' in kind or 'timedout' in kind:
        return 'The request timed out.'
    if 'auth' in kind or 'permission' in kind:
        return "The provider didn't accept this profile's sign-in for that model."
    if 'ratelimit' in kind:
        return 'The provider is limiting requests right now. Try again later.'
    if 'connection' in kind or 'network' in kind:
        return 'The model could not be reached.'
    if 'notfound' in kind:
        return "The provider doesn't know that model."
    return 'The model returned an error.'
