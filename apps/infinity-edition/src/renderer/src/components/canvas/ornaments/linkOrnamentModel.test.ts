// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * linkOrnamentModel.test.ts — what a typed address may become.
 *
 * The traps this pins: a bare host must get a scheme (or the field reads as
 * broken for the way people write a site down) WITHOUT that convenience ever
 * dressing a `javascript:` or a `file:` as one; a derived colour must be the
 * SAME colour on every run, forever, or nobody learns it; and a monogram must be
 * absent rather than a placeholder character standing in for an initial.
 */
import { describe, it, expect } from 'vitest';
import {
  normalizeLinkUrl, normalizeLinkLabel, normalizeLinkTarget,
  linkHost, defaultLinkLabel, linkMonogram, linkAccent, LINK_LABEL_MAX,
  normalizeLinkView, normalizeCadenceMs, normalizeStamp, linkTiming,
  isLinkIconFile, LINK_VIEWS,
} from './linkOrnamentModel';

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

describe('normalizeLinkUrl — host:port without a scheme', () => {
  // 🪤 Verifier pass, 2026-09-25: `localhost:3000` was read as the scheme
  // `localhost:` and refused. A colon followed by digits is a port.
  it('a local dev server gets http, the way the address bar does it', () => {
    expect(normalizeLinkUrl('localhost:3000')).toBe('http://localhost:3000/');
    expect(normalizeLinkUrl('localhost:5173/docs?x=1')).toBe('http://localhost:5173/docs?x=1');
    expect(normalizeLinkUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeLinkUrl('app.localhost:3000')).toBe('http://app.localhost:3000/');
    expect(normalizeLinkUrl('localhost')).toBe('http://localhost/');
  });

  it('a numeric host:port keeps https, like a bare host (unchanged)', () => {
    expect(normalizeLinkUrl('192.168.1.10:8080')).toBe('https://192.168.1.10:8080/');
  });

  it('a named non-local host:port still needs its scheme — "word:digits" is not trusted to be a port', () => {
    // Widening this to every name turned `javascript:1` into an https address.
    expect(normalizeLinkUrl('example.com:8443')).toBeNull();
    expect(normalizeLinkUrl('https://example.com:8443')).toBe('https://example.com:8443/');
  });

  it('a real scheme is still a scheme, and still judged', () => {
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkUrl('javascript:1')).toBeNull();
    expect(normalizeLinkUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    expect(normalizeLinkUrl('https://localhost:3000/')).toBe('https://localhost:3000/');
  });
});

describe('normalizeLinkUrl', () => {
  it('assumes the web for a host typed without a scheme', () => {
    expect(normalizeLinkUrl('reddit.com')).toBe('https://reddit.com/');
    expect(normalizeLinkUrl('dev.to/t/showdev')).toBe('https://dev.to/t/showdev');
    expect(normalizeLinkUrl('  linkedin.com/feed  ')).toBe('https://linkedin.com/feed');
  });

  it('keeps a scheme that was typed', () => {
    expect(normalizeLinkUrl('http://localhost:3000/docs')).toBe('http://localhost:3000/docs');
    expect(normalizeLinkUrl('https://console.aws.amazon.com/')).toBe('https://console.aws.amazon.com/');
    expect(normalizeLinkUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
  });

  it('🚨 refuses every protocol the OS must never be handed', () => {
    // The scheme-adding convenience must not turn these into https:// URLs —
    // each one HAS a scheme, so it is judged, not repaired.
    expect(normalizeLinkUrl('file:///C:/Windows/System32/calc.exe')).toBeNull();
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(normalizeLinkUrl('vscode://file/etc/passwd')).toBeNull();
  });

  it('refuses a scheme with nothing behind it, and other non-addresses', () => {
    expect(normalizeLinkUrl('https://')).toBeNull();
    expect(normalizeLinkUrl('mailto:')).toBeNull();
    expect(normalizeLinkUrl('mailto:   ')).toBeNull();
    expect(normalizeLinkUrl('')).toBeNull();
    expect(normalizeLinkUrl('   ')).toBeNull();
    expect(normalizeLinkUrl(null)).toBeNull();
    expect(normalizeLinkUrl(42)).toBeNull();
    expect(normalizeLinkUrl(`https://a.com/${'x'.repeat(2100)}`)).toBeNull();
  });
});

describe('linkHost / defaultLinkLabel', () => {
  it('drops www., because nobody reads it', () => {
    expect(linkHost('https://www.reddit.com/r/selfhosted')).toBe('reddit.com');
    expect(linkHost('https://news.ycombinator.com/')).toBe('news.ycombinator.com');
  });

  it('answers the address for a mailto:', () => {
    expect(linkHost('mailto:hi@example.com')).toBe('hi@example.com');
  });

  it('🎭 answers empty for something it cannot read, never a guess', () => {
    expect(linkHost('not a url')).toBe('');
    expect(defaultLinkLabel('not a url')).toBe('');
  });

  it('seeds the label with the host, trimmed to what we store', () => {
    expect(defaultLinkLabel('https://dev.to/')).toBe('dev.to');
    expect(defaultLinkLabel(`https://${'a'.repeat(60)}.com/`).length).toBe(LINK_LABEL_MAX);
  });
});

describe('normalizeLinkLabel', () => {
  it('trims, caps, and keeps an empty label empty', () => {
    expect(normalizeLinkLabel('  AWS console  ')).toBe('AWS console');
    expect(normalizeLinkLabel('')).toBe('');
    expect(normalizeLinkLabel(undefined)).toBe('');
    expect(normalizeLinkLabel('z'.repeat(80)).length).toBe(LINK_LABEL_MAX);
  });
});

describe('linkMonogram', () => {
  it('is the first letter or digit, so punctuation is skipped', () => {
    expect(linkMonogram('AWS console', 'https://aws.amazon.com/')).toBe('A');
    expect(linkMonogram('(dev.to)', 'https://dev.to/')).toBe('D');
    expect(linkMonogram('→ Reddit', 'https://reddit.com/')).toBe('R');
    expect(linkMonogram('3sixty', 'https://x.com/')).toBe('3');
  });

  it('falls back to the host when there is no label', () => {
    expect(linkMonogram('', 'https://linkedin.com/feed')).toBe('L');
  });

  it('🎭 is ABSENT when there is no letter to draw — never a placeholder', () => {
    // A '?' or a '•' would be read as the site's own initial.
    expect(linkMonogram('', 'not a url')).toBeNull();
    expect(linkMonogram('★★★', 'not a url')).toBeNull();
  });
});

describe('linkAccent', () => {
  it('uses the colour people already read as the site', () => {
    expect(linkAccent('https://www.reddit.com/r/x')).toBe('#ff4500');
    expect(linkAccent('https://linkedin.com/in/x')).toBe('#0a66c2');
  });

  it('reaches a known host through a subdomain', () => {
    expect(linkAccent('https://console.aws.amazon.com/ec2')).toBe('#ff9900');
    expect(linkAccent('https://old.reddit.com/r/x')).toBe('#ff4500');
  });

  it('🚨 derives a STABLE colour — the same host, every call, whatever the path', () => {
    // 🪤 Written first as "call it twice, expect the same answer", which a
    // Math.random() implementation PASSES one time in eight — the mutant that
    // survived the first pass. Across many hosts a random one has no chance.
    const hosts = [
      'some-internal-tool.corp', 'aaa.example', 'bbb.example', 'ccc.example',
      'ddd.example', 'mnemosyne-os.io', 'grafana.local', 'jira.corp.net',
      'e.example', 'f.example', 'g.example', 'h.example',
    ];
    for (const host of hosts) {
      const first = linkAccent(`https://${host}/`);
      expect(first).toMatch(/^#[0-9a-f]{6}$/);
      expect(linkAccent(`https://${host}/deep/page?q=1`)).toBe(first);
      expect(linkAccent(`https://www.${host}/`)).toBe(first);
    }
  });

  it('🚨 pins the actual mapping — changing it recolours every board that exists', () => {
    // Golden values, on purpose. The promise is "the same site is the same
    // colour forever", so touching the hash or the palette has to be a decision
    // someone makes on screen, not a refactor that slips through green.
    expect(linkAccent('https://some-internal-tool.corp/')).toBe('#e4572e');
    expect(linkAccent('https://mnemosyne-os.io/')).toBe('#3b82f6');
    expect(linkAccent('https://bbb.example/')).toBe('#e05299');
  });

  it('spreads across the palette rather than answering one colour for everything', () => {
    const seen = new Set(
      ['aaa', 'bbb', 'ddd', 'grafana.local', 'jira.corp.net']
        .map(h => linkAccent(`https://${h}/`)),
    );
    expect(seen.size).toBeGreaterThan(2);
  });

  it('answers a colour even for an unreadable address', () => {
    expect(linkAccent('not a url')).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('normalizeLinkTarget', () => {
  it('🚨 only an explicit "capture" is capture — anything unknown is the OS browser', () => {
    // The OS browser is where the human is signed in. Defaulting an unreadable
    // stored value to the isolated browser would silently sign them out.
    expect(normalizeLinkTarget('capture')).toBe('capture');
    expect(normalizeLinkTarget('os')).toBe('os');
    expect(normalizeLinkTarget(undefined)).toBe('os');
    expect(normalizeLinkTarget('CAPTURE')).toBe('os');
    expect(normalizeLinkTarget(true)).toBe('os');
  });
});

describe('normalizeLinkView', () => {
  it('🚨 anything unknown is "chip" — the shape every older shortcut already had', () => {
    // A stored file written before the three views existed carries no `view`.
    // Defaulting it to anything else would silently redraw someone's board.
    expect(normalizeLinkView(undefined)).toBe('chip');
    expect(normalizeLinkView(null)).toBe('chip');
    expect(normalizeLinkView('ICON')).toBe('chip');
    expect(normalizeLinkView(3)).toBe('chip');
  });

  it('keeps the two it knows', () => {
    expect(normalizeLinkView('icon')).toBe('icon');
    expect(normalizeLinkView('details')).toBe('details');
  });

  it('LINK_VIEWS lists exactly what the menu may offer', () => {
    expect([...LINK_VIEWS]).toEqual(['icon', 'chip', 'details']);
    for (const v of LINK_VIEWS) expect(normalizeLinkView(v)).toBe(v);
  });
});

describe('normalizeCadenceMs', () => {
  it('keeps a real interval', () => {
    expect(normalizeCadenceMs(HOUR)).toBe(HOUR);
    expect(normalizeCadenceMs(24 * HOUR)).toBe(24 * HOUR);
  });

  it('🎭 zero and negative are NOT cadences — refused, never clamped', () => {
    // A "come back in 0 ms" would render as permanently due, which is a claim
    // nobody made.
    expect(normalizeCadenceMs(0)).toBeNull();
    expect(normalizeCadenceMs(-HOUR)).toBeNull();
  });

  it('refuses a non-number, a NaN, and anything past a year', () => {
    expect(normalizeCadenceMs('24h')).toBeNull();
    expect(normalizeCadenceMs(NaN)).toBeNull();
    expect(normalizeCadenceMs(Infinity)).toBeNull();
    expect(normalizeCadenceMs(400 * 24 * HOUR)).toBeNull();
  });
});

describe('normalizeStamp', () => {
  it('keeps a real instant and refuses everything that is not one', () => {
    expect(normalizeStamp(NOW)).toBe(NOW);
    expect(normalizeStamp(0)).toBeNull();
    expect(normalizeStamp(-1)).toBeNull();
    expect(normalizeStamp('yesterday')).toBeNull();
    expect(normalizeStamp(NaN)).toBeNull();
  });
});

describe('linkTiming', () => {
  it('🎭 never clicked is null, never a zero delay', () => {
    const t = linkTiming({ lastClickAt: null, cadenceMs: null }, NOW);
    expect(t.sinceMs).toBeNull();
    expect(t.due).toBeNull();
    expect(t.remainingMs).toBeNull();
  });

  it('measures the time since the last click', () => {
    const t = linkTiming({ lastClickAt: NOW - 3 * HOUR, cadenceMs: null }, NOW);
    expect(t.sinceMs).toBe(3 * HOUR);
    // No cadence declared = nothing to be due for, and no slot to fill.
    expect(t.due).toBeNull();
  });

  it('🚨 a stamp in the FUTURE is an unknown, not a negative delay', () => {
    // A clock that moved backwards (timezone change, a machine resyncing, a
    // hand-edited store). "Clicked -2 h ago" is worse than saying nothing.
    const t = linkTiming({ lastClickAt: NOW + 2 * HOUR, cadenceMs: null }, NOW);
    expect(t.sinceMs).toBeNull();
  });

  it('counts down to a declared cadence', () => {
    const t = linkTiming({ lastClickAt: NOW - 3 * HOUR, cadenceMs: 12 * HOUR }, NOW);
    expect(t.due).toBe(false);
    expect(t.remainingMs).toBe(9 * HOUR);
  });

  it('is due once the interval has passed, and stops counting there', () => {
    const t = linkTiming({ lastClickAt: NOW - 30 * HOUR, cadenceMs: 24 * HOUR }, NOW);
    expect(t.due).toBe(true);
    // A countdown past zero is not a countdown.
    expect(t.remainingMs).toBeNull();
  });

  it('is due exactly ON the boundary', () => {
    const t = linkTiming({ lastClickAt: NOW - 24 * HOUR, cadenceMs: 24 * HOUR }, NOW);
    expect(t.due).toBe(true);
  });

  it('🚨 never clicked + a cadence = DUE, not "due in 24 h"', () => {
    // Nothing has been done, so the whole interval is owed. Reporting a wait
    // would be the chip inventing a click that never happened.
    const t = linkTiming({ lastClickAt: null, cadenceMs: 24 * HOUR }, NOW);
    expect(t.due).toBe(true);
    expect(t.sinceMs).toBeNull();
    expect(t.remainingMs).toBeNull();
  });

  it('a future stamp WITH a cadence is due too — it cannot be counted from', () => {
    const t = linkTiming({ lastClickAt: NOW + HOUR, cadenceMs: 24 * HOUR }, NOW);
    expect(t.due).toBe(true);
    expect(t.remainingMs).toBeNull();
  });

  it('a stored cadence that is not one is treated as no cadence', () => {
    const t = linkTiming({ lastClickAt: NOW - HOUR, cadenceMs: 0 }, NOW);
    expect(t.due).toBeNull();
  });
});

describe('isLinkIconFile', () => {
  it('accepts what the canvas image reader can actually draw', () => {
    for (const name of ['a.png', 'B.JPG', 'c.jpeg', 'd.webp', 'e.gif', 'f.svg', 'g.avif', 'h.apng', 'i.bmp']) {
      expect(isLinkIconFile(name)).toBe(true);
    }
  });

  it('refuses what it cannot', () => {
    for (const name of ['a.psd', 'b.pdf', 'c.txt', 'd.mp4', 'no-extension', '', 'png']) {
      expect(isLinkIconFile(name)).toBe(false);
    }
    expect(isLinkIconFile(null)).toBe(false);
    expect(isLinkIconFile(42)).toBe(false);
  });
});
