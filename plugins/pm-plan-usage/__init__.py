"""Plan usage: what is left on each signed-in provider, for the chat's model picker (desktop/plugin.js draws it)."""
try:
    from .usage import read
except ImportError:  # loaded by path in the tests
    from usage import read


def register(ctx):
    ctx.register_rpc('read', lambda params, **_: read())
