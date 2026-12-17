// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * linkOrnamentModel — the pure half of a link ornament: what a typed address
 * becomes, what the chip is called, and what colour it wears.
 *
 * NO IMPORT, on purpose (same rule as selfHostedUrl / gestureSettingsModel):
 * the renderer bundles this, and a module that exports both a component and a
 * value is the pair React Fast Refresh refuses.
 *
 * 🚨 The protocol filter here is a USABILITY filter, not the gate. The
 * authority is `main/ipc/urlGuard.ts`, which is what actually stands between a
 * string and `shell.openExternal` (and so between a string and the OS launching
 * `file:` or a custom protocol handler). This one exists so the human is told
 * "that is not a web address" while they are still typing, instead of pressing
 * a button that silently does nothing. Both lists are the same three protocols;
 * if they ever diverge, the one in main wins and this one only mis-warns.
 */

/** Protocols a link chip may carry — mirrors main's allowlist (see above). */
const ALLOWED_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

/** Longest address we store. Far past anything typed; stops a paste of a file. */
const URL_MAX = 2048;

/** Longest label we store, and what the chip is asked to draw. */
export const LINK_LABEL_MAX = 40;

/**
 * What the human typed → what we store, or null when it is not an address.
 *
 * A bare `reddit.com` gets `https://` — that is the whole point of a shortcut
 * bar, and refusing it would make the field feel broken for the way people
 * actually write a site down. Everything else is read, never repaired: a
 * `javascript:` or a `file:` is refused, not stripped into something else.
 */
export function normalizeLinkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text || text.length > URL_MAX) return null;
  // A scheme is "letters, then a colon". Anything else is a host the human
  // typed without one, so we assume the web — but we never assume a scheme we
  // would then have to allow: `javascript:alert(1)` HAS a scheme and is caught
  // by the protocol check below, not turned into `https://javascript:...`.
  //
  // 🪤 Except a LOCAL "host:port": `localhost:3000` also starts with letters and
  // a colon, and was refused as the scheme `localhost:` (verifier pass,
  // 2026-09-25). Only for this machine's names: widened to any "word:digits",
  // `javascript:1` became `https://javascript:1/`, the exact repair the line
  // above refuses to make. A local host gets http://, like a browser's address
  // bar does: a dev server almost never speaks TLS.
  const localPort = isLocalHost(text) && /^[a-z0-9.-]+:\d{1,5}(?:[/?#]|$)/i.test(text);
  const hasScheme = !localPort && /^[a-z][a-z0-9+.-]*:/i.test(text);
  const withScheme = hasScheme ? text : `${isLocalHost(text) ? 'http' : 'https'}://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
  // A scheme with nothing behind it (`https://`) parses, and opening it lands
  // the browser nowhere. mailto: has no host, so it is judged on its path.
  if (parsed.protocol === 'mailto:') {
    return parsed.pathname.trim() ? parsed.href : null;
  }
  return parsed.hostname ? parsed.href : null;
}

/** The typed address names this machine: `localhost`, `*.localhost`, `127.x.x.x`. */
function isLocalHost(text: string): boolean {
  const host = (text.split(/[:/?#]/, 1)[0] ?? '').toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** The host a stored link points at, without `www.` — '' when unreadable. */
export function linkHost(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'mailto:') return parsed.pathname.trim();
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    // Only reachable for a hand-edited store: every path into it normalizes.
    return '';
  }
}

/**
 * What to pre-fill the label with. The host, because that is the part a person
 * recognizes, and it is theirs to overwrite in the dialog — we are seeding a
 * field, not naming the thing for them.
 *
 * '' when the address cannot be read: the chip then draws its glyph rather than
 * a made-up name (a label is the one thing on a shortcut that must not be
 * invented — an invented one is a button whose destination you cannot predict).
 */
export function defaultLinkLabel(url: string): string {
  return linkHost(url).slice(0, LINK_LABEL_MAX);
}

/** Trim a typed label to what we store. Empty stays empty — see linkMonogram. */
export function normalizeLinkLabel(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, LINK_LABEL_MAX) : '';
}

/**
 * The single letter drawn on the chip's badge, or null when there is no letter
 * to draw — the chip then shows a link glyph. 🎭 null, never a '?' or a '•':
 * a placeholder character reads as the site's own initial.
 *
 * The first LETTER OR DIGIT, so a label written "→ AWS" or "(dev.to)" still
 * gives "A" and "D" instead of a bracket.
 */
export function linkMonogram(label: string, url: string): string | null {
  const source = label || linkHost(url);
  const match = /[a-z0-9]/i.exec(source);
  return match ? match[0].toUpperCase() : null;
}

/**
 * Hosts with a colour people already read as the site itself. Recognition from
 * across the board arrives before the label does (doc 59 §6.7), so this is the
 * chip's fastest signal at a small zoom.
 *
 * Deliberately short: a table that tries to cover the web goes stale and starts
 * lying about which site a colour means. Anything absent gets a stable derived
 * colour below, which is not worse — just not familiar.
 */
const BRAND_COLORS: Record<string, string> = {
  'reddit.com': '#ff4500',
  'linkedin.com': '#0a66c2',
  'github.com': '#8b949e',
  'gitlab.com': '#fc6d26',
  'dev.to': '#a1a1aa',
  'amazon.com': '#ff9900',
  'aws.amazon.com': '#ff9900',
  'x.com': '#71767b',
  'twitter.com': '#1d9bf0',
  'youtube.com': '#ff0033',
  'medium.com': '#8b949e',
  'news.ycombinator.com': '#ff6600',
  'stackoverflow.com': '#f48225',
  'npmjs.com': '#cb3837',
  'discord.com': '#5865f2',
  'notion.so': '#9b9b9b',
  'figma.com': '#a259ff',
  'producthunt.com': '#da552f',
};

/** Fallback palette — picked for legibility on both the light and dark plane. */
const DERIVED_COLORS = [
  '#e4572e', '#f5a524', '#4caf50', '#3b82f6',
  '#a855f7', '#e05299', '#0ea5a4', '#8b7cf6',
] as const;

/**
 * A colour DERIVED from a key: djb2 over it, small, stable, and it never has to
 * agree with anything else — only with ITSELF across runs. The link chips use
 * it for a site with no brand colour; the topic studio uses it for a topic still
 * wearing the taxonomy's default grey (doc 161 §15). Lives here and not in a
 * lib module because this file is in the boot graph and takes no import.
 */
export function derivedColor(key: string): string {
  if (!key) return DERIVED_COLORS[0];
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  return DERIVED_COLORS[Math.abs(hash) % DERIVED_COLORS.length] ?? DERIVED_COLORS[0];
}

/**
 * The chip's accent. A brand colour when we know it, otherwise a colour DERIVED
 * from the host — derived and not random, so the same site is the same colour
 * on every desktop, on every machine, and after a restart. A colour that moves
 * is a colour nobody learns.
 */
export function linkAccent(url: string): string {
  const host = linkHost(url).toLowerCase();
  if (!host) return DERIVED_COLORS[0];
  // Exact host first, then a subdomain of a known one (`old.reddit.com`).
  const exact = BRAND_COLORS[host];
  if (exact) return exact;
  const parent = Object.keys(BRAND_COLORS).find(b => host.endsWith(`.${b}`));
  // The key came out of the table, so the lookup cannot miss; the fallback is
  // there because a non-null assertion is not allowed to stand in for that.
  if (parent) return BRAND_COLORS[parent] ?? DERIVED_COLORS[0];
  return derivedColor(host);
}

/**
 * Where a link chip opens. 'os' is the browser the human is already signed into
 * (which is the point for Reddit, LinkedIn, an AWS console); 'capture' is the
 * in-app browser, whose partition is ISOLATED — it can put the page into memory
 * and it is signed into nothing.
 */
export type LinkTarget = 'os' | 'capture';

export function normalizeLinkTarget(v: unknown): LinkTarget {
  return v === 'capture' ? 'capture' : 'os';
}

/**
 * Files the canvas image reader can actually turn into a badge.
 *
 * 🚨 A USABILITY mirror of main's `STICKER_EXTENSIONS` (lib/stickerFolder.ts),
 * which stays the authority — exactly like the protocol list above. It exists so
 * a dropped .psd is refused with a sentence while the human is still holding the
 * mouse, instead of being stored and then failing to read on every render.
 */
export const LINK_ICON_EXTENSIONS: readonly string[] = [
  '.png', '.webp', '.gif', '.svg', '.jpg', '.jpeg', '.apng', '.avif', '.bmp',
];

export function isLinkIconFile(name: unknown): boolean {
  if (typeof name !== 'string') return false;
  const lower = name.toLowerCase();
  return LINK_ICON_EXTENSIONS.some(ext => lower.endsWith(ext));
}

/**
 * How much of itself a chip shows.
 *
 *  - 'icon'    — the badge alone. A row of these is a launcher bar.
 *  - 'chip'    — badge + name. The default, and what every existing shortcut is.
 *  - 'details' — badge + name + what we have MEASURED about it: when it was last
 *                clicked, and where that sits against a declared cadence.
 *
 * `details` is a frame, not a fixed list: it prints the facts it has and skips
 * the ones it does not, so a fact added later needs no new mode.
 */
export type LinkView = 'icon' | 'chip' | 'details';

/** The order the chip's menu offers them in: least to most on screen. */
export const LINK_VIEWS: readonly LinkView[] = ['icon', 'chip', 'details'];

/** 🚨 Unknown is 'chip', the shape every shortcut written before this existed
 *  already had — a stored file from an older build must not change on screen. */
export function normalizeLinkView(v: unknown): LinkView {
  return v === 'icon' || v === 'details' ? v : 'chip';
}

/** The longest cadence we will store: past a year it stops being a routine. */
const CADENCE_MAX_MS = 365 * 24 * 60 * 60_000;

/** What the dialog offers. Hours, because that is the unit of a posting rhythm. */
export const CADENCE_PRESETS_H = [1, 4, 12, 24, 48, 168] as const;

/**
 * A declared cadence, in ms — or null for "no cadence", which is the default and
 * the only thing an absent value may mean.
 *
 * 🎭 Zero and negative are NOT cadences: a "come back in 0 ms" would render as
 * permanently due, which is a claim nobody made. They are refused, not clamped.
 */
export function normalizeCadenceMs(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v <= 0 || v > CADENCE_MAX_MS) return null;
  return Math.round(v);
}

/** A stored instant, or null. Same rule: only a real, positive finite number. */
export function normalizeStamp(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  return Math.round(v);
}

export interface LinkTiming {
  /**
   * How long since the last click, or null — 🎭 null for "never clicked" AND for
   * a stamp in the future. A clock that moved backwards (a timezone change, a
   * machine that resynced, a hand-edited store) gives us no measurement, and
   * "clicked in -2 h" is worse than saying nothing.
   */
  sinceMs: number | null;
  /** Whether the declared cadence has come round. null = no cadence declared. */
  due: boolean | null;
  /** Time left before it does. null when there is no cadence, or when it is
   *  already due — a countdown past zero is not a countdown. */
  remainingMs: number | null;
}

/**
 * Everything the details line needs, computed from stored facts only.
 *
 * ⚖️ It REPORTS, it never refuses: the cadence is a reminder for a routine (post
 * here every day), not a lock. A shortcut that declined to open would read as
 * broken, and the one thing a shortcut must always do is open.
 *
 * 🚨 Never clicked + a cadence = DUE. Nothing has been done, so the whole
 * interval is owed — reporting "due in 24 h" for something never started would
 * be the chip inventing a click.
 */
export function linkTiming(
  item: { lastClickAt: number | null; cadenceMs: number | null },
  now: number,
): LinkTiming {
  const stamp = normalizeStamp(item.lastClickAt);
  const cadence = normalizeCadenceMs(item.cadenceMs);
  const sinceMs = stamp !== null && now >= stamp ? now - stamp : null;

  if (cadence === null) return { sinceMs, due: null, remainingMs: null };
  // No usable measurement of the last click — including a future stamp — means
  // the interval cannot be counted from anywhere. Owed, and say so.
  if (sinceMs === null) return { sinceMs, due: true, remainingMs: null };
  const remaining = cadence - sinceMs;
  return remaining <= 0
    ? { sinceMs, due: true, remainingMs: null }
    : { sinceMs, due: false, remainingMs: remaining };
}
