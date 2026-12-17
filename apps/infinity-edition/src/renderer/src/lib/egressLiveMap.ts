// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * egressLiveMap — what the live network map derives from one read of the
 * journal (doc 284 §12.4): one point per host the app reached, the colour of
 * what last went there, which hosts got a new request since the previous read,
 * and what left since the internet was cut. Pure: no React, no IPC.
 *
 * It reads only what the journal holds. Loopback is never journaled (it never
 * leaves the machine); the local network is, and gets its own colour.
 *
 * @module lib/egressLiveMap
 */
import type { EgressLine, EgressScreenData } from './egressView';

/** What last went to a host, from the most telling to the quietest. */
export type EgressTone = 'blocked' | 'unexpected' | 'chosen' | 'local' | 'declared';

export const EGRESS_TONES: readonly EgressTone[] = ['declared', 'local', 'chosen', 'unexpected', 'blocked'];

/** How many hosts the map draws; the rest are counted. */
export const LIVE_MAP_MAX_HOSTS = 16;

export interface LiveHost {
  host: string;
  tone: EgressTone;
  /** Requests in the lines read, a folded burst counted for what it stands for. */
  requests: number;
  /** When its newest line started (ISO). */
  lastAt: string;
  /** The key of its newest line: it changes when a new request reaches the host. */
  newestKey: string;
  /** True when a line of this host was not in the previous read. */
  fresh: boolean;
}

export interface LiveMap {
  /** The hosts drawn, in a stable order (by name), at most {@link LIVE_MAP_MAX_HOSTS}. */
  hosts: LiveHost[];
  /** Hosts reached but not drawn. */
  hidden: number;
  /** Requests in the lines read. */
  requests: number;
  /** Every line key of this read: the `seen` of the next one. */
  keys: Set<string>;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const LOCAL_SUFFIXES = ['.local', '.lan', '.home.arpa'];

/**
 * True for an address of the local network: the private IPv4 ranges, link-local
 * IPv4 and IPv6, unique-local IPv6, and the `.local`, `.lan`, `.home.arpa`
 * names. The same list the internet cut lets through (doc 284 §13), tailnet
 * excluded: its peers are reached over the internet.
 */
export function isLocalNetworkHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (LOCAL_SUFFIXES.some((s) => h.endsWith(s))) return true;
  const m = IPV4.exec(h);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (h.includes(':')) return /^fe[89ab]/.test(h) || /^f[cd]/.test(h);
  return false;
}

/**
 * A line's identity across two reads. Lines are dated when the request starts
 * and written when it ends, so the file is not in date order: a new line is
 * told by its key, never by a date later than the last one seen.
 */
export function lineKey(line: EgressLine): string {
  return `${line.at}|${line.via}|${line.host}|${line.path}|${line.ms}`;
}

/** What one line says about where it went. */
export function lineTone(line: EgressLine, chosenHosts: ReadonlySet<string>): EgressTone {
  if (line.blocked) return 'blocked';
  if (isLocalNetworkHost(line.host)) return 'local';
  if (chosenHosts.has(line.host)) return 'chosen';
  if (line.reason === null) return 'unexpected';
  return 'declared';
}

function requestsOf(line: EgressLine): number {
  return line.count && line.count > 1 ? line.count : 1;
}

function newer(a: string, b: string): boolean {
  return Date.parse(a) > Date.parse(b);
}

/**
 * The map of one read. `seen` holds the keys of the previous read, or null on
 * the first: a map that just opened shows nothing as new, every host would
 * light at once.
 */
export function buildLiveMap(
  data: EgressScreenData,
  seen: ReadonlySet<string> | null,
  maxHosts: number = LIVE_MAP_MAX_HOSTS,
): LiveMap {
  const chosen = new Set(data.overview.personChosen.map((h) => h.host));
  const byHost = new Map<string, LiveHost>();
  const keys = new Set<string>();
  let requests = 0;
  for (const line of data.overview.entries) {
    const key = lineKey(line);
    keys.add(key);
    const n = requestsOf(line);
    requests += n;
    const fresh = seen !== null && !seen.has(key);
    const prev = byHost.get(line.host);
    if (!prev) {
      byHost.set(line.host, {
        host: line.host, tone: lineTone(line, chosen), requests: n, lastAt: line.at, newestKey: key, fresh,
      });
      continue;
    }
    prev.requests += n;
    prev.fresh = prev.fresh || fresh;
    if (!newer(prev.lastAt, line.at)) {
      prev.lastAt = line.at;
      prev.newestKey = key;
      prev.tone = lineTone(line, chosen);
    }
  }
  const all = [...byHost.values()].sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt));
  const hosts = all.slice(0, Math.max(0, maxHosts)).sort((a, b) => a.host.localeCompare(b.host));
  return { hosts, hidden: all.length - hosts.length, requests, keys };
}

export interface CutTally {
  /** Requests that left after the cut was switched on (lines read, not refused). */
  left: number;
  /** Requests the cut refused: they never left. */
  refused: number;
  /**
   * False when the lines read may not reach back to the cut: the window
   * starts after it, or the read kept only the most recent lines. The counts
   * are then a floor.
   */
  complete: boolean;
}

/** What the journal says left since the cut went on (`since`, ISO). */
export function cutTally(data: EgressScreenData, since: string): CutTally {
  const from = Date.parse(since);
  const o = data.overview;
  let left = 0;
  let refused = 0;
  for (const line of o.entries) {
    if (Date.parse(line.at) < from) continue;
    if (line.blocked) refused += requestsOf(line);
    else left += requestsOf(line);
  }
  const windowReaches = Date.parse(o.since) <= from;
  const oldest = o.entries[0];
  const linesReach = o.entries.length >= o.total || (oldest !== undefined && Date.parse(oldest.at) <= from);
  return { left, refused, complete: windowReaches && linesReach };
}

/** Where host `i` of `n` sits on an ellipse around (cx, cy), the first at the top. */
export function ringPoint(i: number, n: number, cx: number, cy: number, rx: number, ry: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (n > 0 ? (2 * Math.PI * i) / n : 0);
  return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
}
