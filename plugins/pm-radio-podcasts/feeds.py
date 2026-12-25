"""One public address, downloaded: a podcast or news feed, an article's page, or Apple's podcast directory.

This is all it can do. No shell and no command from outside: curl is started with a list of arguments, nothing of the
caller's is an option, and it gets no credentials, cookies, proxy or settings file. Only http and https on their standard
ports; the name is looked up here, every address it has must be public, and curl is held to the one that was checked.
Redirects are followed one at a time, each checked again. Nothing is logged or kept.
"""
import base64
import gzip
import ipaddress
import re
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

KEPT = 2_000_000          # what the app takes in
DOWNLOAD = 20_000_000     # what a long podcast feed may weigh before its show notes are left out
REDIRECTS = 4
SECONDS = 26              # the app gives up after 30
ACCEPT = {
    'feed': 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*',
    'news': 'application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml, text/xml, text/html, */*',
    'page': 'text/html, application/xhtml+xml, */*',
    'json': 'application/json',
}
ETAG = re.compile(r'(?:W/)?"[\x21\x23-\x7e]{0,200}"')
HTTP_DATE = re.compile(r'[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT')
HOST = re.compile(r'[a-z0-9]([a-z0-9.-]*[a-z0-9])?')
AT_HOME = re.compile(r'(^|\.)(localhost|local|internal|lan|home|arpa)$')
NOTES = re.compile(rb'<(description|content:encoded|itunes:summary)(?=[\s/>])')


class Refused(Exception):
    """The message is a word the app has a sentence for."""


def public(address: str) -> bool:
    try:
        ip = ipaddress.IPv4Address(address)
    except ValueError:
        return False
    return ip.is_global and not ip.is_multicast and ip not in ipaddress.IPv4Network('192.88.99.0/24')


def checked(url) -> tuple[str, str, int]:
    """The address as curl gets it, its host and its port."""
    if not isinstance(url, str) or len(url) > 2048 or not re.fullmatch(r'[\x21-\x7e]+', url):
        raise Refused('address')
    try:
        parts = urlsplit(url)
        host, port = (parts.hostname or '').lower(), parts.port
    except ValueError:
        raise Refused('address') from None
    if parts.scheme not in ('http', 'https') or '@' in parts.netloc or '\\' in url:
        raise Refused('address')
    usual = 443 if parts.scheme == 'https' else 80
    if port not in (None, 80, 443):
        raise Refused('address')
    if re.fullmatch(r'[\d.]+', host):
        if not public(host):
            raise Refused('private')
    elif not HOST.fullmatch(host) or '.' not in host or AT_HOME.search(host):
        raise Refused('private')
    return parts._replace(fragment='').geturl(), host, port or usual


def resolve(host: str) -> str:
    try:
        found = [row[4][0] for row in socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)]
    except OSError:
        raise Refused('noServer') from None
    if not found:
        raise Refused('noServer')
    if not all(public(ip) for ip in found):
        raise Refused('private')
    return found[0]


def without_notes(body: bytes) -> bytes:
    """Most of a podcast's feed is its show notes, which the app does not use. One pass, whatever the feed holds."""
    out, at, kept = [], 0, 0
    while found := NOTES.search(body, at):
        close = body.find(b'>', found.end())
        if close < 0:
            break
        at = close + 1
        if body[close - 1:close] == b'/':
            continue
        out.append(body[kept:found.start()])
        end = body.find(b'</' + found[1] + b'>', at)
        if end < 0:
            return b''.join(out)
        kept = at = end + len(found[1]) + 3
    out.append(body[kept:])
    return b''.join(out)


def download(url, host, port, ip, folder, seconds, *, accept, most, etag, modified):
    """One request. (status, where it redirects, content type, etag, last modified, body)"""
    curl, file = shutil.which('curl', path='/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin'), Path(folder) / 'body'
    if not curl:
        raise Refused('unreachable')
    file.unlink(missing_ok=True)
    ask = [curl, '--disable', '--globoff', '--silent', '--noproxy', '*', '--proto', '=http,https', '--max-redirs', '0',
           '--connect-timeout', '8', '--max-time', str(max(1, int(seconds))), '--max-filesize', str(most),
           '--resolve', f'{host}:{port}:{ip}', '--user-agent', 'HermesMedia/1.0',
           '--header', f'Accept: {accept}', '--header', 'Accept-Encoding: identity']
    if etag:
        ask += ['--header', f'If-None-Match: {etag}']
    if modified:
        ask += ['--header', f'If-Modified-Since: {modified}']
    ask += ['--output', str(file), '--write-out',
            '%{http_code}\n%{redirect_url}\n%{content_type}\n%header{etag}\n%header{last-modified}', '--url', url]
    try:
        done = subprocess.run(ask, capture_output=True, timeout=seconds + 3, stdin=subprocess.DEVNULL, env={'PATH': '/usr/bin:/bin'}, cwd=folder, check=False)
    except subprocess.TimeoutExpired:
        raise Refused('slow') from None
    if done.returncode:
        raise Refused({63: 'big', 28: 'slow'}.get(done.returncode, 'unreachable'))
    lines = (done.stdout.decode('latin-1').split('\n') + [''] * 5)[:5]
    size = file.stat().st_size if file.exists() else 0
    if size > most:
        raise Refused('big')
    return int(lines[0]), lines[1].strip(), lines[2].strip(), lines[3].strip(), lines[4].strip(), file.read_bytes() if size else b''


def fetch(params: dict, *, resolve=resolve, download=download) -> dict:
    """{url, as, long, etag, modified} -> {status, url, type, body, etag, modified}, or {error} with one word."""
    try:
        accept, long = ACCEPT.get(params.get('as'), ACCEPT['feed']), params.get('long') is True
        etag, modified = params.get('etag'), params.get('modified')
        etag = etag if isinstance(etag, str) and ETAG.fullmatch(etag) else ''
        modified = modified if isinstance(modified, str) and HTTP_DATE.fullmatch(modified) else ''
        until, url = time.monotonic() + SECONDS, params.get('url')
        with tempfile.TemporaryDirectory(prefix='pm-feed-') as folder:
            for _ in range(REDIRECTS + 1):
                url, host, port = checked(url)
                ip = host if re.fullmatch(r'[\d.]+', host) else resolve(host)
                left = until - time.monotonic()
                if left < 1:
                    raise Refused('slow')
                status, to, kind, tag, changed, body = download(
                    url, host, port, ip, folder, min(20, left), accept=accept, most=DOWNLOAD if long else KEPT, etag=etag, modified=modified)
                if status in (301, 302, 303, 307, 308):
                    if not to:
                        raise Refused('redirect')
                    url = urljoin(url, to)
                    continue
                break
            else:
                raise Refused('redirects')
        if status == 200 and not body:
            raise Refused('nothing')
        if long:
            body = without_notes(body)
        return {
            'status': status, 'url': url, 'type': kind[:200],
            'etag': tag if ETAG.fullmatch(tag) else '', 'modified': changed if HTTP_DATE.fullmatch(changed) else '',
            'body': base64.b64encode(gzip.compress(body[:KEPT], 6)).decode() if status == 200 else '',
        }
    except Refused as why:
        return {'error': str(why)}
