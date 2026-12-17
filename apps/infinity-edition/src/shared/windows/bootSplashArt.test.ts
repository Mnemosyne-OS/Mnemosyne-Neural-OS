// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * bootSplashArt.test — the boot splash names the release that is starting.
 *
 * Both splashes read one table. The failure that matters is silent: a version
 * bump with no line here still boots fine, just without its name, and nobody
 * notices until a screenshot. So the CURRENT package.json version must have a
 * line, the same way docs/whats-new must have notes for it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_SPLASHES, artSvg, bookshelfSvg, handSvg, plainVersion, splashArt, splashBaseline, splashVersion } from './bootSplashArt';

const pkgVersion = (): string =>
  JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')).version;

describe('the boot splash release line', () => {
  it('has a line for the version package.json is about to ship', () => {
    // Red here at a version bump means: add the release name (and its art,
    // if it has one) to RELEASE_SPLASHES in bootSplashArt.ts.
    expect(RELEASE_SPLASHES[plainVersion(pkgVersion())]?.name).toBeTruthy();
  });

  it('shows the number people read on the release page, suffix dropped', () => {
    expect(plainVersion('1.7.0-infinity')).toBe('1.7.0');
    expect(splashBaseline('1.7.0-infinity')).toBe('v1.7.0 · The Hands');
  });

  it('never invents a name for a release that has none', () => {
    expect(splashBaseline('0.0.1')).toBe('v0.0.1');
    expect(splashArt('0.0.1')).toBeNull();
  });
});

describe('the hands', () => {
  const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

  it('draws the 21 landmarks of a tracked hand, five of them fingertips', () => {
    const svg = handSvg('right', 46);
    expect(count(svg, /<circle /g)).toBe(21);
    expect(count(svg, /class="tip"/g)).toBe(5);
  });

  it('moves every joint and every bone, not just some of them', () => {
    // 21 joints × (cx, cy) + 6 bone chains, all looping.
    const svg = handSvg('right', 46);
    expect(count(svg, /<animate /g)).toBe(21 * 2 + 6);
    expect(count(svg, /repeatCount="indefinite"/g)).toBe(21 * 2 + 6);
  });

  it('mirrors the left hand so both palms face the sign, and offsets its rhythm', () => {
    const left = handSvg('left', 46);
    const right = handSvg('right', 46);
    expect(left).toContain('scale(-1,1)');
    expect(right).not.toContain('scale(-1,1)');
    expect(left).toContain('begin="0s"');
    expect(right).toContain('begin="-2s"');
  });

  it('never draws a point at NaN', () => {
    expect(handSvg('left', 46)).not.toMatch(/NaN|undefined/);
  });
});

describe('the library (1.8.0)', () => {
  const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

  it('is the art of 1.8.0, and the art dispatcher draws it', () => {
    expect(splashArt('1.8.0-infinity')).toBe('library');
    expect(splashBaseline('1.8.0-infinity')).toBe('v1.8.0 · The Library');
    expect(artSvg('library', 'right', 46)).toBe(bookshelfSvg('right', 46));
    expect(artSvg('hands', 'right', 46)).toBe(handSvg('right', 46));
  });

  it('draws four spines on a shelf, one of them moving out and back with a glowing label', () => {
    const svg = bookshelfSvg('right', 46);
    expect(count(svg, /<path /g)).toBe(4 + 1);
    expect(count(svg, /animateTransform/g)).toBe(1);
    expect(count(svg, /class="tip"/g)).toBe(1);
    expect(count(svg, /repeatCount="indefinite"/g)).toBe(2);
  });

  it('mirrors the left shelf and offsets its rhythm, like the hands', () => {
    expect(bookshelfSvg('left', 46)).toContain('scale(-1,1)');
    expect(bookshelfSvg('right', 46)).not.toContain('scale(-1,1)');
    expect(bookshelfSvg('left', 46)).toContain('begin="0s"');
    expect(bookshelfSvg('right', 46)).toContain('begin="-2s"');
  });

  it('never draws a point at NaN', () => {
    expect(bookshelfSvg('left', 46)).not.toMatch(/NaN|undefined/);
  });
});

describe('splashVersion', () => {
  it('an installed app shows its own version, always', () => {
    expect(splashVersion('1.7.0-infinity', false)).toBe('1.7.0-infinity');
  });

  it('a dev run previews the newest release in the table when it is ahead', () => {
    const previewed = splashVersion('1.0.0-infinity', true);
    expect(previewed).not.toBe('1.0.0-infinity');
    expect(RELEASE_SPLASHES[previewed]).toBeDefined();
  });

  it('a dev run already at or past the newest line keeps its own version', () => {
    // The newest line of the table, whatever release it is: a fixed number goes stale at each bump.
    const newest = Object.keys(RELEASE_SPLASHES).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1)!;
    expect(splashVersion(newest, true)).toBe(newest);
    expect(splashVersion('9.0.0', true)).toBe('9.0.0');
  });
});
