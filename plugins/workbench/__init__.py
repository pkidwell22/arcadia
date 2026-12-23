"""The skills in skills/ are what this plugin adds to Hermes itself; the rest is in desktop/ and dashboard/."""
from pathlib import Path

import yaml


def register(ctx):
    for skill in sorted((Path(__file__).resolve().parent / 'skills').glob('*/SKILL.md')):
        about = yaml.safe_load(skill.read_text(encoding='utf-8').split('---', 2)[1])
        ctx.register_skill(about['name'], skill, about['description'], about)   # the folder keeps its name, the skill may change its own
