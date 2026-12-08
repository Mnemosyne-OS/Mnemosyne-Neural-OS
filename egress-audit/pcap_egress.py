"""Mnemosyne OS egress audit kit (see AGENT-AUDIT.md): read a pktmon pcapng, name every flow (DNS answers,
TLS server name), tag its TLS client (Node or Chromium), and split the flows the
app owns (local ports recorded by capture-tcp.ps1) from the rest of the machine.

Usage: python -I egress-audit/pcap_egress.py <capture dir> [--json <file>]
The directory holds pktmon.pcapng, egress-events.jsonl and egress-local-ips.json.
With --json, the per-server totals are also written to <file>, the form
egress-compare.mjs reads with --pcap.

Formats met on a test machine (2026-12-01): pktmon labels every interface
Ethernet, but Wi-Fi arrives as native 802.11 frames and the VPN adapter as raw IP.
"""
import ipaddress
import json
import os
import struct
import sys
import time
from collections import defaultdict

DIR = sys.argv[1]
JSON_OUT = sys.argv[sys.argv.index('--json') + 1] if '--json' in sys.argv[2:-1] else None
PCAP = os.path.join(DIR, 'pktmon.pcapng')


def blocks(f):
    """Yield (block type, body, byte order) for each pcapng block."""
    endian = '<'
    while True:
        head = f.read(8)
        if len(head) < 8:
            return
        btype, blen = struct.unpack(endian + 'II', head)
        if btype == 0x0A0D0D0A:
            magic = f.read(4)
            endian = '<' if magic == b'\x4d\x3c\x2b\x1a' else '>'
            blen = struct.unpack(endian + 'I', head[4:8])[0]
            body = magic + f.read(blen - 12)
        else:
            body = f.read(blen - 8)
        yield btype, body[:-4], endian


def ip_str(b):
    return '.'.join(str(x) for x in b) if len(b) == 4 else str(ipaddress.IPv6Address(b))


def l3_offset(data, link):
    """Offset of the IP header, or None. Guesses the frame format per packet."""
    if link == 1 and len(data) >= 20 and 0x45 <= data[0] < 0x50 and data[9] in (1, 6, 17):
        return 0  # raw IPv4 (VPN adapter)
    if link == 1 and len(data) >= 40 and data[0] >> 4 == 6 and data[6] in (6, 17, 58):
        return 0  # raw IPv6
    if link == 1 and len(data) >= 34 and data[0] & 0x0C == 0x08:
        off = 24 + (2 if data[0] & 0x80 else 0) + (6 if data[1] & 3 == 3 else 0)  # 802.11 data
        if data[off:off + 3] != b'\xaa\xaa\x03':
            return None
        return off + 8 if struct.unpack('>H', data[off + 6:off + 8])[0] in (0x0800, 0x86DD) else None
    if link == 1 and len(data) >= 14:
        et, off = struct.unpack('>H', data[12:14])[0], 14
        while et in (0x8100, 0x88A8) and len(data) >= off + 4:
            et, off = struct.unpack('>H', data[off + 2:off + 4])[0], off + 4
        return off if et in (0x0800, 0x86DD) else None
    return 0 if link in (101, 12, 228, 229) else None


def parse_l3(data, link):
    off = l3_offset(data, link)
    if off is None or len(data) <= off:
        return None
    if data[off] >> 4 == 4:
        ihl = (data[off] & 15) * 4
        return data[off + 9], ip_str(data[off + 12:off + 16]), ip_str(data[off + 16:off + 20]), \
            data[off + ihl:], struct.unpack('>H', data[off + 2:off + 4])[0]
    if data[off] >> 4 == 6:
        return data[off + 6], ip_str(data[off + 8:off + 24]), ip_str(data[off + 24:off + 40]), \
            data[off + 40:], struct.unpack('>H', data[off + 4:off + 6])[0] + 40
    return None


def dns_name(msg, off, depth=0):
    labels = []
    while off < len(msg) and depth < 20:
        n = msg[off]
        if n == 0:
            return '.'.join(labels), off + 1
        if n & 0xC0 == 0xC0:
            rest, _ = dns_name(msg, ((n & 0x3F) << 8) | msg[off + 1], depth + 1)
            labels.append(rest)
            return '.'.join(labels), off + 2
        labels.append(msg[off + 1:off + 1 + n].decode('ascii', 'replace'))
        off += 1 + n
    return '.'.join(labels), off


def parse_dns(msg, ip_names):
    try:
        qd, an = struct.unpack('>HH', msg[4:8])
        off, qname = 12, ''
        for _ in range(qd):
            qname, off = dns_name(msg, off)
            off += 4
        for _ in range(an):
            _, off = dns_name(msg, off)
            rtype, _, _, rdlen = struct.unpack('>HHIH', msg[off:off + 10])
            off += 10
            if rtype in (1, 28) and qname:
                ip_names[ip_str(msg[off:off + rdlen])].add(qname)
            off += rdlen
    except (struct.error, IndexError, ValueError) as err:  # a 512-byte capture truncates DNS
        ip_names.setdefault('_truncated', set()).add(type(err).__name__)


def client_hello(payload):
    """(server name, client tag) from a TLS ClientHello, or None."""
    try:
        if len(payload) < 43 or payload[0] != 0x16 or payload[5] != 0x01:
            return None
        off = 43
        off += 1 + payload[off]
        cs = struct.unpack('>H', payload[off:off + 2])[0]
        suites = [struct.unpack('>H', payload[off + 2 + i:off + 4 + i])[0] for i in range(0, cs, 2)]
        off += 2 + cs
        off += 1 + payload[off]
        ext_end = off + 2 + struct.unpack('>H', payload[off:off + 2])[0]
        off += 2
        sni = None
        while off + 4 <= min(ext_end, len(payload)):
            et, el = struct.unpack('>HH', payload[off:off + 4])
            if et == 0:
                n = struct.unpack('>H', payload[off + 7:off + 9])[0]
                sni = payload[off + 9:off + 9 + n].decode('ascii', 'replace')
            off += 4 + el
        # Chromium (BoringSSL) sends GREASE suites; Node's OpenSSL sends 18 suites without.
        grease = any(s & 0x0F0F == 0x0A0A for s in suites)
        tag = 'chromium' if grease else ('node' if len(suites) == 18 else f'other({len(suites)})')
        return sni, tag
    except (struct.error, IndexError):
        return None


app_ports = set()
for line in open(os.path.join(DIR, 'egress-events.jsonl'), encoding='utf-8-sig'):
    app_ports.add(int(json.loads(line)['lport']))
app_udp = set()
udp_file = os.path.join(DIR, 'egress-udp.jsonl')
if os.path.exists(udp_file):
    for line in open(udp_file, encoding='utf-8-sig'):
        app_udp.add(int(json.loads(line)['lport']))
local_ips = set(json.load(open(os.path.join(DIR, 'egress-local-ips.json'), encoding='utf-8-sig')))

links, ip_names, flows, total = {}, defaultdict(set), {}, 0
with open(PCAP, 'rb') as f:
    for btype, body, en in blocks(f):
        if btype == 1:
            links[len(links)] = struct.unpack(en + 'H', body[0:2])[0]
            continue
        if btype != 6:
            continue
        iface, th, tl, caplen, _ = struct.unpack(en + 'IIIII', body[:20])
        total += 1
        r = parse_l3(body[20:20 + caplen], links.get(iface, 1))
        if not r:
            continue
        proto, src, dst, l4, length = r
        if proto not in (6, 17) or len(l4) < 8:
            continue
        sport, dport = struct.unpack('>HH', l4[:4])
        if proto == 17 and 53 in (sport, dport):
            parse_dns(l4[8:], ip_names)
        if src in local_ips:
            key, out = (proto, sport, dst, dport), True
        elif dst in local_ips:
            key, out = (proto, dport, src, sport), False
        else:
            continue
        ts = ((th << 32) | tl) / 1e6
        fl = flows.setdefault(key, {'first': ts, 'out': 0, 'in': 0, 'sni': None, 'client': None})
        fl['out' if out else 'in'] += length
        if proto == 6 and out and fl['sni'] is None:
            ch = client_hello(l4[(l4[12] >> 4) * 4:])
            if ch:
                fl['sni'], fl['client'] = ch


def hhmmss(ts):
    return time.strftime('%H:%M:%S', time.localtime(ts))


def owner(proto, lport):
    return 'APP' if (proto == 6 and lport in app_ports) or (proto == 17 and lport in app_udp) else '   '


print(f'packets: {total}, flows: {len(flows)}, app TCP ports: {len(app_ports)}, app UDP ports: {len(app_udp)}')
print('\n== Per TLS server name: connections, owner, client, bytes ==')
agg = {}
for (proto, lport, rip, rport), fl in flows.items():
    if not fl['sni']:
        continue
    a = agg.setdefault(fl['sni'], {'first': fl['first'], 'n': 0, 'app': 0, 'clients': set(), 'out': 0, 'in': 0})
    a['first'] = min(a['first'], fl['first'])
    a['n'] += 1
    a['app'] += owner(proto, lport) == 'APP'
    a['clients'].add(fl['client'])
    a['out'] += fl['out']
    a['in'] += fl['in']
for sni, a in sorted(agg.items(), key=lambda kv: kv[1]['first']):
    print(f"{hhmmss(a['first'])} {sni:42} conns={a['n']:3} app={a['app']:3} "
          f"client={'/'.join(sorted(a['clients']))} out={a['out'] / 1024:.1f}KB in={a['in'] / 1024:.1f}KB")

print('\n== UDP owned by the app ==')
for (proto, lport, rip, rport), fl in sorted(flows.items(), key=lambda kv: kv[1]['first']):
    if proto == 17 and lport in app_udp:
        print(f"{hhmmss(fl['first'])} {rip}:{rport} lport={lport} out={fl['out']} in={fl['in']} "
              f"-> {', '.join(sorted(ip_names.get(rip, []))) or '?'}")

if JSON_OUT:
    servers = [{'sni': sni, 'first': a['first'], 'n': a['n'], 'app': a['app'],
                'clients': sorted(c for c in a['clients'] if c), 'out': a['out'], 'in': a['in']}
               for sni, a in sorted(agg.items(), key=lambda kv: kv[1]['first'])]
    udp = [{'remote': rip, 'port': rport, 'lport': lport, 'first': fl['first'], 'out': fl['out'], 'in': fl['in'],
            'names': sorted(ip_names.get(rip, []))}
           for (proto, lport, rip, rport), fl in flows.items() if proto == 17 and lport in app_udp]
    with open(JSON_OUT, 'w', encoding='utf-8') as out:
        json.dump({'packets': total, 'flows': len(flows), 'servers': servers, 'udp': udp}, out, indent=1)
    print(f'\nwrote {JSON_OUT}')
