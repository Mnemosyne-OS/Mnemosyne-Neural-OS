// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { categoryTokens, decideWhatsNew, formatNotesDate, itemTotal, inlineSegments, leadJoiner } from './whatsNewModel';

const page: WhatsNewPage = {
  version: '1.4.4', locale: 'en', date: '2026-09-02', title: 'T', intro: '',
  sections: [
    { category: 'added', heading: 'Added', items: [{ lead: 'a', text: '' }, { lead: 'b', text: '' }] },
    { category: 'fixed', heading: 'Fixed', items: [{ lead: 'c', text: '' }] },
  ],
};

function status(over: Partial<WhatsNewStatus> = {}): WhatsNewStatus {
  return {
    version: '1.4.4', seenVersion: null, show: true,
    page, pageVersion: '1.4.4', pageLocale: 'en', folder: 'C:/x',
    ...over,
  };
}

describe('decideWhatsNew', () => {
  it('follows main when not forced', () => {
    expect(decideWhatsNew({ status: status({ show: true }), forced: false, dismissedNow: false })).toBe(true);
    expect(decideWhatsNew({ status: status({ show: false }), forced: false, dismissedNow: false })).toBe(false);
  });

  it('forced ignores what the disk remembers, never what the human just did', () => {
    expect(decideWhatsNew({ status: status({ show: false, seenVersion: '1.4.4' }), forced: true, dismissedNow: false })).toBe(true);
    expect(decideWhatsNew({ status: status({ show: true }), forced: true, dismissedNow: true })).toBe(false);
    expect(decideWhatsNew({ status: status({ show: true }), forced: false, dismissedNow: true })).toBe(false);
  });

  it('nothing to show without a page, forced or not', () => {
    expect(decideWhatsNew({ status: status({ page: null, show: false }), forced: true, dismissedNow: false })).toBe(false);
    expect(decideWhatsNew({ status: null, forced: true, dismissedNow: false })).toBe(false);
  });
});

describe('categoryTokens', () => {
  it('uses the house triplets, and a neutral look for notes', () => {
    expect(categoryTokens('added')).toEqual({ bg: 'var(--accent-success-bg)', border: 'var(--accent-success-border)', text: 'var(--accent-success-text)' });
    expect(categoryTokens('changed').text).toBe('var(--accent-info-text)');
    expect(categoryTokens('fixed').text).toBe('var(--accent-warning-text)');
    expect(categoryTokens('removed').text).toBe('var(--accent-error-text)');
    expect(categoryTokens('security').text).toBe('var(--accent-error-text)');
    expect(categoryTokens('notes').bg).toBe('var(--bg-surface)');
  });
});

describe('formatNotesDate / itemTotal', () => {
  it('formats in the UI language and keeps the raw string when unparseable', () => {
    expect(formatNotesDate('2026-09-02', 'en')).toMatch(/September 2, 2026/);
    expect(formatNotesDate('2026-09-02', 'fr')).toMatch(/2 septembre 2026/);
    expect(formatNotesDate('not a date', 'en')).toBe('not a date');
  });

  it('falls back to the raw string when the locale itself is unusable', () => {
    // A parseable date but a language code Intl rejects outright: `toLocaleDateString`
    // throws rather than returning NaN, a different failure shape than "not a date".
    expect(formatNotesDate('2026-09-02', '!!!invalid!!!')).toBe('2026-09-02');
  });

  it('totals the bullets', () => {
    expect(itemTotal(page)).toBe(3);
  });
});

describe('inline marks in a bullet (verifier pass, 2026-09-25)', () => {
  it('draws `code` and **bold**, keeps the text around them', () => {
    expect(inlineSegments('files under `docs/` and **Settings › Gestures** now')).toEqual([
      { kind: 'text', value: 'files under ' },
      { kind: 'code', value: 'docs/' },
      { kind: 'text', value: ' and ' },
      { kind: 'strong', value: 'Settings › Gestures' },
      { kind: 'text', value: ' now' },
    ]);
  });

  it('leaves an unclosed mark as written, never a guess', () => {
    expect(inlineSegments('a `lone tick and **half')).toEqual([{ kind: 'text', value: 'a `lone tick and **half' }]);
  });

  it('reads an https link, and leaves any other scheme as text', () => {
    expect(inlineSegments('replaced by [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) now')).toEqual([
      { kind: 'text', value: 'replaced by ' },
      { kind: 'link', value: 'Qwen3-TTS', href: 'https://github.com/QwenLM/Qwen3-TTS' },
      { kind: 'text', value: ' now' },
    ]);
    expect(inlineSegments('[x](javascript:alert(1))')).toEqual([{ kind: 'text', value: '[x](javascript:alert(1))' }]);
    // An app action (2.4.5): a known id is an action, an unknown one stays literal text.
    expect(inlineSegments('clients. [Become a partner](app:partner-contact)')).toEqual([
      { kind: 'text', value: 'clients. ' },
      { kind: 'action', value: 'Become a partner', action: 'partner-contact' },
    ]);
    expect(inlineSegments('[x](app:wipe-vaults) and **bold**')).toEqual([
      { kind: 'text', value: '[x](app:wipe-vaults) and ' },
      { kind: 'strong', value: 'bold' },
    ]);
    expect(inlineSegments('')).toEqual([]);
  });

  it('no space before punctuation after the lead, a space otherwise', () => {
    // `**Lead**: text` parses as lead + ": text"; a blind space printed « Lead : text ».
    for (const t of [': a', ', b', '. c', '; d']) expect(leadJoiner(t)).toBe('');
    expect(leadJoiner('The rest')).toBe(' ');
  });
});


describe('the brand of a link (2.3.0)', () => {
  it('reads the brand from the host, never from the label', async () => {
    const { linkBrand, firstLinkBrand } = await import('./whatsNewModel');
    expect(linkBrand('https://www.youtube.com/@MNEMOSYNE-OS')).toBe('youtube');
    expect(linkBrand('https://youtu.be/abc')).toBe('youtube');
    expect(linkBrand('https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS')).toBe('github');
    expect(linkBrand('https://notyoutube.com/x')).toBeNull();
    // The GitHub rule is held the same way: a host that only ends with, or only contains, the name is another site.
    expect(linkBrand('https://notgithub.com/a/b')).toBeNull();
    expect(linkBrand('https://github.com.evil.io/a/b')).toBeNull();
    expect(linkBrand('https://gist.github.com/a/b')).toBe('github');
    expect(linkBrand('https://example.com/github.com')).toBeNull();
    expect(firstLinkBrand('see [YouTube](https://example.com) then [x](https://github.com/a/b)')).toBeNull();
    expect(firstLinkBrand('**Follow us.** On [the channel](https://www.youtube.com/@x).')).toBe('youtube');
    expect(firstLinkBrand('no link here')).toBeNull();
  });
});
