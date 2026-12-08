"""Mnemosyne OS egress audit kit (see AGENT-AUDIT.md): a mitmproxy addon that
records the SHAPE of every request the app sends, never its values.

Per request it writes one JSON line: time, method, host, path (query parameter
names only), request and response sizes, status, content type, header NAMES,
the key names of a JSON body (two levels deep, with array lengths) and the
SHA-256 of the request body, which egress-compare.mjs checks against the hash
the app wrote in its journal. Values never reach the file: a licence token, a
key or a prompt stays in memory only.
The path is kept as sent, so it can carry an account name (a feed, a user page):
read the file before sharing it.
Run it without -w so no raw flow file is written either:
  mitmdump -q --listen-host 127.0.0.1 --listen-port 8080 -s mitm_names_only.py --set out=<file>
"""
import hashlib
import json
import time
from urllib.parse import parse_qsl, urlsplit

from mitmproxy import ctx, http


def shape(value, depth=0):
    """Key names and array lengths of a JSON value, never the scalars."""
    if isinstance(value, dict):
        if depth >= 2:
            return {'{}': len(value)}
        return {k: shape(v, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [f'len={len(value)}'] + ([shape(value[0], depth + 1)] if value and depth < 2 else [])
    return type(value).__name__


class NamesOnly:
    def load(self, loader):
        loader.add_option('out', str, 'mitm-names.jsonl', 'Where the JSON lines go.')

    def response(self, flow: http.HTTPFlow) -> None:
        req, resp = flow.request, flow.response
        parts = urlsplit(req.path)
        body_shape = None
        if req.raw_content and 'json' in req.headers.get('content-type', ''):
            try:
                body_shape = shape(json.loads(req.get_text(strict=False) or 'null'))
            except ValueError as err:
                body_shape = f'unparsed json: {type(err).__name__}'
        line = {
            't': time.strftime('%H:%M:%S', time.localtime(req.timestamp_start)),
            # Epoch seconds: egress-compare.mjs pairs each request with its journal line by time.
            'ts': round(req.timestamp_start, 3),
            'method': req.method,
            'host': req.pretty_host,
            'port': req.port,
            'path': parts.path,
            'query_names': sorted({k for k, _ in parse_qsl(parts.query, keep_blank_values=True)}),
            'req_bytes': len(req.raw_content or b''),
            'body_sha256': hashlib.sha256(req.raw_content).hexdigest() if req.raw_content else None,
            'resp_bytes': len(resp.raw_content or b'') if resp else None,
            'status': resp.status_code if resp else None,
            'req_type': req.headers.get('content-type', ''),
            'resp_type': resp.headers.get('content-type', '') if resp else '',
            'header_names': sorted({k.lower() for k in req.headers.keys()}),
            'body_shape': body_shape,
        }
        self._write(line)

    def tls_failed_client(self, data) -> None:
        # The app refused mitmproxy's certificate: that client does not read the
        # CA we handed it (NODE_EXTRA_CA_CERTS), which is itself a measurement.
        sni = data.context.client.sni
        self._write({'t': time.strftime('%H:%M:%S'), 'ts': round(time.time(), 3), 'tls_refused_by_client': sni,
                     'error': str(data.conn.error)[:160]})

    def _write(self, line):
        with open(ctx.options.out, 'a', encoding='utf-8') as f:
            f.write(json.dumps(line, ensure_ascii=False) + '\n')


addons = [NamesOnly()]
