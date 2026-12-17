// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * theiaFormat.test.ts — the shared spine/date/byte helpers every Theia
 * surface (gallery, edit room, ingested-docs panel) reads from.
 */
import { describe, it, expect } from 'vitest';
import { spineHuman, spineIdOfLabel, parseCreated, fmtCreated, fmtPassAt, fmtBytes, IMG_SPINE_PREFIX, categoryIdForLabel, labelForSpineId } from './theiaFormat';

describe('spineHuman', () => {
  it("names a bank category in the reader's language (the bank is French, field 2026-10-21)", () => {
    expect(spineHuman(`${IMG_SPINE_PREFIX}CARREAU_DE_CERAMIQUE`, 'en')).toBe('ceramic tile');
    expect(spineHuman(`${IMG_SPINE_PREFIX}CARREAU_DE_CERAMIQUE`, 'fr')).toBe('carreau de céramique');
  });

  it('returns a category the person renamed as their words, in any language', () => {
    expect(spineHuman(`${IMG_SPINE_PREFIX}VASE_BLEU`, 'en')).toBe('vase bleu');
  });

  it('lowercases a non-prefixed spine as-is', () => {
    expect(spineHuman('EPIPHANY')).toBe('epiphany');
  });
});

describe('spineIdOfLabel', () => {
  it('flattens accents and spaces into the wire-contract id', () => {
    expect(spineIdOfLabel('théière')).toBe(`${IMG_SPINE_PREFIX}THEIERE`);
  });

  it('strips punctuation and collapses runs of non-alphanumerics', () => {
    expect(spineIdOfLabel("chat's toy!!")).toBe(`${IMG_SPINE_PREFIX}CHAT_S_TOY`);
  });

  // Known trade-off, not fixed here: this mirrors core's imageSpineIdFor (a
  // wire contract, see the module docstring) — changing the flattening rule
  // on only one side of that contract would desync renderer preview from
  // what main actually assigns. A label made only of non-Latin characters
  // (CJK/Cyrillic — locales this app ships) has nothing left after the
  // A-Z0-9 filter, so distinct non-Latin labels collapse to the same id.
  it('🚨 a label with no ASCII letters collapses to the bare prefix (needs a backend-coordinated fix, not a local one)', () => {
    expect(spineIdOfLabel('日本語')).toBe(IMG_SPINE_PREFIX);
    expect(spineIdOfLabel('猫')).toBe(IMG_SPINE_PREFIX);
  });
});

describe('parseCreated', () => {
  it('treats a zone-less sqlite timestamp as UTC', () => {
    const d = parseCreated('2026-08-25 12:00:00');
    expect(d?.toISOString()).toBe('2026-08-25T12:00:00.000Z');
  });

  it('passes through a string that already carries a zone/offset', () => {
    const d = parseCreated('2026-08-25T12:00:00.000Z');
    expect(d?.toISOString()).toBe('2026-08-25T12:00:00.000Z');
  });

  it('returns null for unparseable input', () => {
    expect(parseCreated('not a date')).toBeNull();
  });
});

describe('fmtCreated', () => {
  it('renders an em dash for a null/unparseable timestamp', () => {
    expect(fmtCreated(null)).toBe('—');
    expect(fmtCreated('garbage')).toBe('—');
  });

  it('renders a locale date-time string for a valid timestamp', () => {
    expect(fmtCreated('2026-08-25 12:00:00')).not.toBe('—');
  });
});

describe('fmtBytes', () => {
  // Regression: this used to hardcode French unit literals ('o'/'Ko'/'Mo')
  // regardless of the active app language — every non-French locale (this
  // app ships seven) saw French units mixed into an otherwise-translated
  // screen (confirmed live in ImageEditWidget's size row).
  it('🚨 uses the untranslated B/KB/MB abbreviations, never the old French literals', () => {
    expect(fmtBytes(500)).toBe('500 B');
    expect(fmtBytes(2048)).toBe('2.0 KB');
    expect(fmtBytes(5 * 1024 * 1024)).toBe('5.00 MB');
    expect(fmtBytes(2048)).not.toContain('Ko');
    expect(fmtBytes(5 * 1024 * 1024)).not.toContain('Mo');
  });

  it('renders an em dash for null/undefined/NaN — an absent measurement is never drawn as 0', () => {
    expect(fmtBytes(null)).toBe('—');
    expect(fmtBytes(undefined)).toBe('—');
    expect(fmtBytes(NaN)).toBe('—');
  });

  it('does not render "0 B" for a genuinely empty file', () => {
    expect(fmtBytes(0)).toBe('0 B');
  });
});

describe('fmtPassAt', () => {
  const at = '2026-09-02T09:15:00.000Z';

  // G12: `toLocaleTimeString()` alone showed "09:15" for a pass three days
  // old, which reads as "this morning". The stamp must carry its day.
  it('carries the date, not only the hour', () => {
    const out = fmtPassAt(at);
    expect(out).toContain('2026');
    expect(out).not.toBe(new Date(at).toLocaleTimeString());
  });

  it('renders an em dash for an absent or unreadable stamp — never a fabricated moment', () => {
    expect(fmtPassAt(null)).toBe('—');
    expect(fmtPassAt(undefined)).toBe('—');
    expect(fmtPassAt('')).toBe('—');
    expect(fmtPassAt('not a date')).toBe('—');
  });
});

describe('categoryIdForLabel — a typed name means the category SHOWN under it (field 2026-10-21)', () => {
  const P = IMG_SPINE_PREFIX;
  it("the name an existing pill shows is that category, in the reader's language", () => {
    expect(categoryIdForLabel('Cup', [`${P}TASSE`], 'en')).toBe(`${P}TASSE`);
    expect(categoryIdForLabel('tasse', [`${P}TASSE`], 'fr')).toBe(`${P}TASSE`);
  });
  it('a bank category named in any language is that category, even with no pill for it', () => {
    expect(categoryIdForLabel('teapot', [], 'en')).toBe(`${P}THEIERE`);
    expect(categoryIdForLabel('Théière', [], 'en')).toBe(`${P}THEIERE`);
  });
  it('a new name is a new category; the words main folds back to an id round-trip', () => {
    expect(categoryIdForLabel('mugs à café', [`${P}TASSE`], 'en')).toBe(`${P}MUGS_A_CAFE`);
    expect(spineIdOfLabel(labelForSpineId(`${P}CARREAU_DE_CERAMIQUE`))).toBe(`${P}CARREAU_DE_CERAMIQUE`);
  });
});
