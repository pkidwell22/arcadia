"""Radio and podcasts: what the desktop half (desktop/plugin.js) needs of this computer, so that no chat has to be open for it:
a feed downloaded (feeds.py), and a word to the player of whole songs, where there is one (songs.py)."""
try:
    from .feeds import fetch
    from .songs import ask
except ImportError:  # loaded by path in the tests
    from feeds import fetch
    from songs import ask


def register(ctx):
    ctx.register_rpc('fetch', lambda params, **_: fetch(params))
    ctx.register_rpc('song', lambda params, **_: ask(params))
