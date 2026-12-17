// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spineColors.test.ts — Unit tests for the Mnemosyne spine color system
 *
 * Tests cover:
 * - Color resolution with defaults
 * - Spine type normalization (aliases, casing)
 * - Abbreviation generation
 * - Full name resolution
 * - LocalStorage color overrides
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  SPINE_COLORS_DEFAULT,
  SPINE_DEFAULT_COLOR,
  SPINE_ABBR,
  SPINE_FULL_NAME,
  normalizeSpineType,
  spineDisplayName,
  getSpineColor,
  getSpineAbbr,
  getStoredColorOverrides,
  saveColorOverrides,
} from './spineColors';

describe('normalizeSpineType', () => {
  // ⚠️ These pins were REVERSED on purpose (see spineTaxonomyDrift.test.ts).
  // They used to assert the fuzzy `includes()` fold, which merged taxa that the
  // taxonomy keeps apart: GIT / COMMIT / GIT_HISTORY are three ids the retrieval
  // layer weights differently, and DOCUMENT / DOC_WATCH are a real document and
  // the unsorted inbox. Only listed aliases fold now.
  it('keeps the three git taxa distinct, folds only the listed alias', () => {
    expect(normalizeSpineType('GIT')).toBe('GIT');
    expect(normalizeSpineType('COMMIT')).toBe('COMMIT');
    expect(normalizeSpineType('git_history')).toBe('GIT_HISTORY');
    expect(normalizeSpineType('GIT_COMMIT')).toBe('GIT');
  });

  it('folds the DOC spellings onto DOCUMENT, and leaves the inbox alone', () => {
    expect(normalizeSpineType('DOC')).toBe('DOCUMENT');
    expect(normalizeSpineType('MARKDOWN')).toBe('DOCUMENT');
    expect(normalizeSpineType('DOCUMENT')).toBe('DOCUMENT');
    expect(normalizeSpineType('DOC_WATCH')).toBe('DOC_WATCH');
    expect(normalizeSpineType('doc_watch')).toBe('DOC_WATCH');
  });

  it('normalizes BUG variants', () => {
    expect(normalizeSpineType('BUG')).toBe('BUGFIX');
    expect(normalizeSpineType('BUGFIX')).toBe('BUGFIX');
    expect(normalizeSpineType('FIX')).toBe('BUGFIX');
    expect(normalizeSpineType('hotfix')).toBe('BUGFIX');
  });

  it('normalizes ARCHITECTURE variants without swallowing its neighbours', () => {
    expect(normalizeSpineType('ARCHITECTURE')).toBe('ARCHITECTURE');
    expect(normalizeSpineType('ARCH')).toBe('ARCHITECTURE');
    // Was ARCHITECTURE: any id merely CONTAINING "arch" was swallowed, which is
    // how RESEARCH_PAPER ended up rendered as an architecture doc.
    expect(normalizeSpineType('arch_decision')).toBe('ARCH_DECISION');
    expect(normalizeSpineType('RESEARCH_PAPER')).toBe('RESEARCH_PAPER');
  });

  it('normalizes direct matches', () => {
    expect(normalizeSpineType('SESSION')).toBe('SESSION');
    expect(normalizeSpineType('REFACTOR')).toBe('REFACTOR');
    expect(normalizeSpineType('SECURITY')).toBe('SECURITY');
    expect(normalizeSpineType('FEATURE')).toBe('FEATURE');
    expect(normalizeSpineType('RESONANCE')).toBe('RESONANCE');
  });

  it('trims and uppercases input', () => {
    expect(normalizeSpineType('  session  ')).toBe('SESSION');
    expect(normalizeSpineType('Session')).toBe('SESSION');
  });

  it('returns uppercased input for unknown types', () => {
    expect(normalizeSpineType('CUSTOM_TYPE')).toBe('CUSTOM_TYPE');
    expect(normalizeSpineType('unknown')).toBe('UNKNOWN');
  });
});

describe('getSpineColor', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns default color for known types', () => {
    expect(getSpineColor('ARCHITECTURE')).toBe('#00e676');
    expect(getSpineColor('SESSION')).toBe('#40c4ff');
    expect(getSpineColor('BUGFIX')).toBe('#ff6e40');
  });

  it('resolves aliases through normalization', () => {
    expect(getSpineColor('BUG')).toBe('#ff6e40');
    expect(getSpineColor('DOC')).toBe('#ffb300');
    expect(getSpineColor('GIT')).toBe('#00e5ff');
  });

  it('falls back to the parent nature before going grey', () => {
    // A sub-spine with no color of its own must stay in its family's hue.
    // PERSON is seeded; the point is the CHAIN, so probe it via the parent.
    expect(getSpineColor('PERSON')).toBe('#26a69a');       // own
    expect(getSpineColor('COMMITMENT')).toBe('#009688');   // own, no longer git cyan
    expect(getSpineColor('DOC_WATCH')).toBe('#78909c');    // the inbox is slate, not amber
  });

  it('returns SPINE_DEFAULT_COLOR for unknown types', () => {
    expect(getSpineColor('TOTALLY_UNKNOWN')).toBe(SPINE_DEFAULT_COLOR);
  });

  it('respects localStorage overrides', () => {
    saveColorOverrides({ ARCHITECTURE: '#ff0000' });
    expect(getSpineColor('ARCHITECTURE')).toBe('#ff0000');
  });

  it('falls back to default when override is absent', () => {
    saveColorOverrides({ SESSION: '#123456' });
    expect(getSpineColor('ARCHITECTURE')).toBe('#00e676'); // not overridden
    expect(getSpineColor('SESSION')).toBe('#123456'); // overridden
  });
});

describe('getSpineColor — the stored overrides are parsed once, never stale', () => {
  // getSpineColor runs per node per frame of the neural map; re-parsing the
  // stored JSON each call cost 380 ms of a map session (2026-10-06).
  beforeEach(() => { localStorage.clear(); });

  it('does not re-parse an unchanged stored value', () => {
    saveColorOverrides({ GIT: '#123456' });
    getSpineColor('GIT');
    const spy = vi.spyOn(JSON, 'parse');
    for (let i = 0; i < 50; i++) getSpineColor('GIT');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('sees a new override at once, written here or by another window', () => {
    saveColorOverrides({ GIT: '#123456' });
    expect(getSpineColor('GIT')).toBe('#123456');
    saveColorOverrides({ GIT: '#abcdef' });
    expect(getSpineColor('GIT')).toBe('#abcdef');
    localStorage.setItem('mnemo:spine_colors', JSON.stringify({ GIT: '#00ff00' }));
    expect(getSpineColor('GIT')).toBe('#00ff00');
    localStorage.removeItem('mnemo:spine_colors');
    expect(getSpineColor('GIT')).not.toBe('#00ff00');
  });
});

describe('getSpineAbbr', () => {
  it('returns known abbreviations', () => {
    expect(getSpineAbbr('ARCHITECTURE')).toBe('ARC');
    expect(getSpineAbbr('SOURCE_CODE')).toBe('SRC');
    expect(getSpineAbbr('BUGFIX')).toBe('BUG');
    // DOC_WATCH is the inbox and DOCUMENT is a document: same three letters,
    // two natures, so the inbox gets its own.
    expect(getSpineAbbr('DOC_WATCH')).toBe('INB');
    expect(getSpineAbbr('DOCUMENT')).toBe('DOC');
  });

  it('resolves aliases', () => {
    expect(getSpineAbbr('GIT')).toBe('GIT');
    expect(getSpineAbbr('BUG')).toBe('BUG');
    expect(getSpineAbbr('DOC')).toBe('DOC');
  });

  it('generates 3-char abbreviation for unknown types', () => {
    expect(getSpineAbbr('CUSTOM_TYPE')).toBe('CUS');
    expect(getSpineAbbr('xy')).toBe('XY');
  });
});

describe('SPINE_FULL_NAME', () => {
  it('has entries for all SPINE_ABBR keys', () => {
    for (const key of Object.keys(SPINE_ABBR)) {
      expect(SPINE_FULL_NAME).toHaveProperty(key);
    }
  });

  it('has English canonical names for all spine types', () => {
    expect(SPINE_FULL_NAME.ARCHITECTURE).toBe('Architecture');
    expect(SPINE_FULL_NAME.SECURITY).toBe('Security');
    expect(SPINE_FULL_NAME.DOC_WATCH).toBe('Inbox');      // the seed's own label
    expect(SPINE_FULL_NAME.DOCUMENT).toBe('Document');
    expect(SPINE_FULL_NAME.DEPENDENCY).toBe('Dependency');
  });

  it('covers the natures a personal vault meets first', () => {
    // These 6 used to render as their raw SNAKE_CASE id, in every language.
    for (const id of ['IDEA', 'JOURNAL', 'CONVERSATION', 'MEDIA', 'TASK', 'REFERENCE']) {
      expect(SPINE_FULL_NAME[id]).toBeTruthy();
      expect(SPINE_FULL_NAME[id]).not.toBe(id);
    }
  });
});

describe('SPINE_COLORS_DEFAULT', () => {
  it('has a color for all major types', () => {
    const required = [
      'ARCHITECTURE', 'SOURCE_CODE', 'GIT_HISTORY', 'SESSION',
      'BUGFIX', 'REFACTOR', 'SECURITY', 'DOC_WATCH', 'API',
      'DEPENDENCY', 'SOCIAL_NODE', 'FEATURE', 'RESONANCE',
    ];
    for (const type of required) {
      expect(SPINE_COLORS_DEFAULT[type]).toBeDefined();
      expect(SPINE_COLORS_DEFAULT[type]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('spineDisplayName', () => {
  // The Spine Studio lists the LIVE taxonomy, which mixes seeded taxa (locale
  // key) with llm-created sub-spines (no locale key can exist for a name the
  // machine invented at runtime — their own label is the only source).
  const t = (key: string) => (key === 'spine.COMMITMENT' ? 'Engagement' : key);

  it('prefers the locale over the English canonical name', () => {
    expect(spineDisplayName('COMMITMENT', t, 'Commitment')).toBe('Engagement');
  });

  it('falls back to the English canonical name when the locale has none', () => {
    expect(spineDisplayName('DOC_WATCH', t, 'whatever')).toBe('Inbox');
  });

  it('uses the supplied label for a spine the seed does not know', () => {
    expect(spineDisplayName('RESTAURANT_EQUIPMENT', t, 'Restaurant equipment'))
      .toBe('Restaurant equipment');
  });

  it('shows the raw id when there is no label either — never a blank', () => {
    expect(spineDisplayName('RESTAURANT_EQUIPMENT', t)).toBe('RESTAURANT_EQUIPMENT');
    expect(spineDisplayName('RESTAURANT_EQUIPMENT', t, '   ')).toBe('RESTAURANT_EQUIPMENT');
  });
});

describe('getStoredColorOverrides / saveColorOverrides', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns empty object when no overrides', () => {
    expect(getStoredColorOverrides()).toEqual({});
  });

  it('round-trips overrides through localStorage', () => {
    saveColorOverrides({ ARCHITECTURE: '#ff0000', SESSION: '#00ff00' });
    const result = getStoredColorOverrides();
    expect(result.ARCHITECTURE).toBe('#ff0000');
    expect(result.SESSION).toBe('#00ff00');
  });
});
