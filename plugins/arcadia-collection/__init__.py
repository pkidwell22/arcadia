"""Adds the collection to Artifacts once (seed.py), and the skill that fetches the rest of the paintings."""
import logging
import threading
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
log = logging.getLogger(__name__)


def _seed():
    try:
        from hermes_constants import get_hermes_home

        from . import seed
        for name, what in seed.seed(Path(get_hermes_home())).items():
            log.info('collection: %s %s', name, what)
    except Exception as problem:        # Hermes starts all the same; it is tried again the next time
        log.warning('collection: not added yet (%s)', problem)


def register(ctx):
    skill = HERE / 'skills/painting-library/SKILL.md'
    about = yaml.safe_load(skill.read_text(encoding='utf-8').split('---', 2)[1])
    ctx.register_skill(about['name'], skill, about['description'], about)
    threading.Thread(target=_seed, name='arcadia-collection', daemon=True).start()
