// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mbtiLens.test.ts — the cognitive lens, and what it does to retrieval.
 *
 * The retrieval mapping is a reasoned heuristic, not a measured result. That is exactly
 * why it is pinned: a heuristic nobody can inspect drifts into sixteen arbitrary numbers,
 * and a lens that silently changed how memory is searched would be one more invisible
 * lever. What these tests fix is the SHAPE of the reasoning — which axis dominates, that
 * the ladder is monotonic, and that no archetype can produce a degenerate search.
 */
import { describe, it, expect } from 'vitest';
import { MBTI_TYPES, divergence, lensRetrieval, buildLensBlock, lensTone, isMbtiLens, legacyChatLens, lensOf, LEGACY_LENS_KEY } from './mbtiLens';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';

describe('divergence — closure dominates abstraction', () => {
  it('puts a converging Sensing type at the floor and an exploring Intuitive at the ceiling', () => {
    expect(divergence('ISTJ')).toBe(0);
    expect(divergence('ENFP')).toBe(1);
  });

  it('separates INTJ from ENFP although both are Intuitive — J/P is what parts them', () => {
    expect(divergence('INTJ')).toBeLessThan(divergence('ENFP'));
    expect(divergence('INTJ')).toBeLessThan(0.5);
  });

  it('weighs Perceiving above Intuition, since closure is the axis being modelled', () => {
    // A concrete type that keeps its options open explores more than an abstract type
    // that closes them.
    expect(divergence('ESTP')).toBeGreaterThan(divergence('INTJ'));
  });

  it('stays inside 0..1 for all sixteen', () => {
    for (const type of MBTI_TYPES) {
      expect(divergence(type), type).toBeGreaterThanOrEqual(0);
      expect(divergence(type), type).toBeLessThanOrEqual(1);
    }
  });
});

describe('lensRetrieval', () => {
  it('trades precision for diversity as divergence rises', () => {
    expect(lensRetrieval('ISTJ').lambda).toBeGreaterThan(lensRetrieval('ENFP').lambda);
  });

  it('never reaches an absolute — both extremes break retrieval in opposite ways', () => {
    for (const type of MBTI_TYPES) {
      const { lambda } = lensRetrieval(type);
      expect(lambda, type).toBeGreaterThan(0);
      expect(lambda, type).toBeLessThan(1);
    }
  });

  it('walks the same focus ladder the thinking modes use, in order', () => {
    expect(lensRetrieval('ISTJ').strategy).toBe('topk');        // converge
    expect(lensRetrieval('INTJ').strategy).toBe('mmr');         // balance
    expect(lensRetrieval('ENFP').strategy).toBe('phyllotaxis'); // explore
  });

  it('is monotonic: more divergence never yields a higher lambda', () => {
    const sorted = [...MBTI_TYPES].sort((a, b) => divergence(a) - divergence(b));
    const lambdas = sorted.map(type => ({ type, lambda: lensRetrieval(type).lambda }));
    lambdas.reduce((previous, current) => {
      expect(current.lambda, current.type).toBeLessThanOrEqual(previous.lambda);
      return current;
    });
  });
});

describe('buildLensBlock', () => {
  it('is nothing at all when no lens is active', () => {
    expect(buildLensBlock('off')).toBe('');
  });

  it('phrases the lens as a stance, not an identity — the Soul owns identity', () => {
    const block = buildLensBlock('INTJ');
    expect(block).toMatch(/Right now you think as an INTJ/);
    expect(block).toMatch(/a stance, not an identity/i);
  });

  it('carries the archetype tone', () => {
    expect(buildLensBlock('ENFP')).toContain(lensTone('ENFP'));
  });

  it('is subordinated to the answering rules, exactly like the persona block', () => {
    // A lens that could grant itself knowledge would reopen the door the persona block
    // was written to close.
    const block = buildLensBlock('ENTP');
    expect(block).toMatch(/no knowledge and no sources/i);
    expect(block).toMatch(/never overrides the rules/i);
  });

  it('gives all sixteen a distinct tone', () => {
    expect(new Set(MBTI_TYPES.map(lensTone)).size).toBe(16);
  });
});

describe('tone lines speak the prompt language', () => {
  // Style bench 2026-08-03 (LongMemEval slice, 61 English questions): with the tone line
  // in French, lens arms answered in French for up to 33/61 questions despite the strict
  // LANGUAGE RULE, while the English-worded blocks stayed at 61/61 English. The language
  // a tone line is written in IS an instruction, whatever the rules around it say.
  it('keeps every tone line in plain ASCII — an accent is French creeping back in', () => {
    for (const type of MBTI_TYPES) {
      expect(lensTone(type), type).toMatch(/^[\x20-\x7E]+$/);
    }
  });

  it('keeps French function words out of the tone lines', () => {
    const FRENCH = /\b(le|la|les|des|du|et|avec|pour|sans|peu|aux|dans|avant|tout)\b/i;
    for (const type of MBTI_TYPES) {
      expect(lensTone(type), type).not.toMatch(FRENCH);
    }
  });

  it('says out loud that the description language never dictates the reply language', () => {
    expect(buildLensBlock('INFJ')).toMatch(/never\s+dictates your reply language/);
  });

  it('shows English users the exact line the prompt uses', () => {
    const tones = (en as Record<string, any>).chat.lensTone;
    for (const type of MBTI_TYPES) {
      expect(tones[type], type).toBe(lensTone(type));
    }
  });

  it('gives every locale its own tooltip line for all sixteen — the UI never reads TONE', () => {
    for (const [name, locale] of [['fr', fr], ['es', es]] as const) {
      for (const type of MBTI_TYPES) {
        expect((locale as Record<string, any>).chat.lensTone?.[type], `${name}.${type}`).toBeTruthy();
      }
    }
  });
});

// Doc 181 §13.7: the lens belongs to the avatar; the chat's one of before is read, never written.
describe('a lens per avatar', () => {
  it('a stored lens is one of the sixteen or off, nothing else', () => {
    expect(isMbtiLens('INTJ')).toBe(true);
    expect(isMbtiLens('off')).toBe(true);
    expect(isMbtiLens('intj')).toBe(false);
    expect(isMbtiLens(null)).toBe(false);
  });

  it('an avatar never given a lens speaks with the chat’s lens of before, one given keeps its own', () => {
    localStorage.clear();
    expect(lensOf({})).toBe('off');
    localStorage.setItem(LEGACY_LENS_KEY, 'ENFP');
    expect(legacyChatLens()).toBe('ENFP');
    expect(lensOf({})).toBe('ENFP');
    expect(lensOf({ lens: 'ISTJ' })).toBe('ISTJ');
    // Off chosen is a choice: it does not fall back to the old lens.
    expect(lensOf({ lens: 'off' })).toBe('off');
    localStorage.setItem(LEGACY_LENS_KEY, 'garbage');
    expect(legacyChatLens()).toBe('off');
    localStorage.clear();
  });
});
