"""Whole songs: a word from the desktop half to Hermes Music, a small player of its own on this Mac, and its answer.

The player is not part of this plugin. Where it is not installed (`here` is false) the desktop half plays previews.
"""
import json
import re
import socket
import subprocess
import sys
from pathlib import Path

HOME = Path.home() / 'Library/Application Support/Hermes Music'
WORDS = {'look', 'picture', 'open', 'start', 'pause', 'resume', 'seek', 'volume', 'next', 'previous', 'show', 'quit'}
SESSION, SONG, FRAME = re.compile(r'[\w-]{8,64}'), re.compile(r'\d{1,20}'), re.compile(r'[0-o]{96}')
TOLD = ('ready', 'signedIn', 'state', 'song', 'title', 'time', 'duration', 'session', 'problem')


def installed(home):
    return sys.platform == 'darwin' and (home / 'engine/Electron.app').is_dir() and (home / 'app/main.js').is_file()


def say(home, message, seconds=4):
    """One line there, one line back; None when nobody answers."""
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as line:
            line.settimeout(seconds)
            line.connect(str(home / 'player.sock'))
            line.sendall(json.dumps(message).encode() + b'\n')
            got = b''
            while not got.endswith(b'\n') and len(got) < 65536:
                part = line.recv(8192)
                if not part:
                    break
                got += part
        answer = json.loads(got)
        return answer if isinstance(answer, dict) else None
    except (OSError, ValueError):
        return None


def launch(home):
    # Through macOS, so that it is an app of its own and not a part of the gateway; -g: nothing comes to the front.
    subprocess.run(['/usr/bin/open', '-g', '-n', '-a', str(home / 'engine/Electron.app'), '--args', str(home / 'app')],
                   check=True, timeout=10, capture_output=True)


def drawn(frames):
    """How the sound looked in the last moments, a line of 96 columns each; None when it is not that."""
    if not isinstance(frames, dict) or type(frames.get('n')) is not int or not isinstance(frames.get('list'), list):
        return None
    return {'n': frames['n'], 'list': [one for one in frames['list'][-30:] if isinstance(one, str) and FRAME.fullmatch(one)]}


def ask(params, home=None, start=launch):
    home, params = home or HOME, params if isinstance(params, dict) else {}
    word = params.get('do')
    if word not in WORDS:
        raise ValueError('unknown request')
    if not installed(home):
        return {'here': False}
    message = {'do': 'look' if word == 'open' else word}
    if SESSION.fullmatch(str(params.get('session') or '')):
        message['session'] = params['session']
    if word == 'start':
        songs = params.get('songs')
        if not isinstance(songs, list) or not 0 < len(songs) <= 500 or not all(isinstance(one, str) and SONG.fullmatch(one) for one in songs):
            raise ValueError('not a list of songs')
        message['songs'] = songs
    for name in ('at', 'to', 'volume', 'after'):
        value = params.get(name)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value == value:
            message[name] = value
    answer = say(home, message)
    if answer is None:
        if word in ('open', 'show'):
            start(home)
        return {'here': True, 'open': False}
    told = {'here': True, 'open': True, 'ok': bool(answer.get('ok')), **{name: answer.get(name) for name in TOLD}}
    frames = drawn(answer.get('frames'))
    return {**told, 'frames': frames} if frames else told
