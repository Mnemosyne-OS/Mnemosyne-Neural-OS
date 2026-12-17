// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ingestGapModel.test.ts — the rules the end-of-wave card must not break.
 *
 * The two that matter most are negative: never state a number nobody measured,
 * and never offer a button that cannot change the number next to it.
 */
import { describe, it, expect } from 'vitest';
import {
  gapLines, hasImageGap, shouldShowCard, topExts,
  type GapEngineState,
} from './ingestGapModel';

const ENGINES_OFF: GapEngineState = {
  imagesEnabled: false,
  imageEngineReady: false,
  imageOcrEnabled: false,
  ocrEngineId: 'rapidocr',
  ocrEngineLabel: 'RapidOCR (light)',
  ocrEngineReady: false,
  heavyOcrReady: false,
  heavyOcrId: 'mineru',
};

const report = (over: Partial<IngestGapReport> = {}): IngestGapReport => ({
  observed: true,
  uncoveredImages: 0,
  uncoveredImageExts: {},
  ocrReadFiles: 0,
  pendingEmbeds: 0,
  pendingOcr: 0,
  ...over,
});

describe('gapLines — what nobody measured is never stated', () => {
  it('says nothing at all about a scope no watcher ran over', () => {
    // Every counter is zero AND observed is false. The zeros are the absence of
    // a pass, not a clean folder: reporting them would be the fabricated value.
    const lines = gapLines(report({ observed: false }), ENGINES_OFF);
    expect(lines).toEqual([]);
  });

  it('still says nothing when an unobserved scope carries parked files', () => {
    // Defensive: pending counts come from the registry and could in principle
    // be non-zero with no tally. The card is a WAVE card; without a wave there
    // is no "just now" to attach the sentence to.
    const lines = gapLines(report({ observed: false, pendingEmbeds: 9 }), ENGINES_OFF);
    expect(lines).toEqual([]);
  });

  it('emits no images line when the wave saw no uncovered image', () => {
    expect(gapLines(report(), ENGINES_OFF)).toEqual([]);
  });
});

describe('gapLines — the images line', () => {
  it('counts the images and names the extensions behind them', () => {
    const lines = gapLines(
      report({ uncoveredImages: 15, uncoveredImageExts: { '.jpg': 12, '.png': 3 } }),
      ENGINES_OFF,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: 'images', count: 15, action: 'enableImages' });
    expect(lines[0]?.vars?.exts).toBe('.jpg, .png');
  });

  it('asks for an install when images are already switched on', () => {
    // The gap survives the switch: the engine or its weights are missing, and
    // offering "enable images" would be a control already in the right position.
    const lines = gapLines(
      report({ uncoveredImages: 4, uncoveredImageExts: { '.png': 4 } }),
      { ...ENGINES_OFF, imagesEnabled: true, imageEngineReady: false },
    );
    expect(lines[0]?.action).toBe('installImageEngine');
  });

  it('offers to read the words on the images only when an OCR engine exists', () => {
    const withoutOcr = gapLines(
      report({ uncoveredImages: 4, uncoveredImageExts: { '.png': 4 } }),
      ENGINES_OFF,
    );
    expect(withoutOcr[0]?.also).toBeUndefined();

    const withOcr = gapLines(
      report({ uncoveredImages: 4, uncoveredImageExts: { '.png': 4 } }),
      { ...ENGINES_OFF, ocrEngineReady: true },
    );
    expect(withOcr[0]?.also).toBe('enableImageOcr');
  });

  it('stops offering image OCR once it is on', () => {
    const lines = gapLines(
      report({ uncoveredImages: 4, uncoveredImageExts: { '.png': 4 } }),
      { ...ENGINES_OFF, ocrEngineReady: true, imageOcrEnabled: true },
    );
    expect(lines[0]?.also).toBeUndefined();
  });
});

describe('gapLines — parked files', () => {
  it('sends the human to an install when no OCR engine is on disk', () => {
    // Re-queueing here would park the same documents again and report success.
    const lines = gapLines(report({ pendingOcr: 7 }), ENGINES_OFF);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: 'pendingOcr', count: 7, action: 'installOcrEngine' });
  });

  it('offers the retry once the engine is installed', () => {
    const lines = gapLines(report({ pendingOcr: 7 }), { ...ENGINES_OFF, ocrEngineReady: true });
    expect(lines[0]?.action).toBe('retryPending');
  });

  it('always offers the retry for parked embeds', () => {
    const lines = gapLines(report({ pendingEmbeds: 3 }), ENGINES_OFF);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: 'pendingEmbeds', count: 3, action: 'retryPending' });
  });

  it('orders unreadable files before lower-fidelity reads', () => {
    const lines = gapLines(
      report({
        uncoveredImages: 2, uncoveredImageExts: { '.jpg': 2 },
        pendingOcr: 1, pendingEmbeds: 1, ocrReadFiles: 5,
      }),
      ENGINES_OFF,
    );
    expect(lines.map(l => l.key)).toEqual(['images', 'pendingOcr', 'pendingEmbeds', 'ocrRead']);
  });
});

describe('gapLines — the heavier OCR engine', () => {
  it('mentions it next to the count of documents the light engine read', () => {
    const lines = gapLines(report({ ocrReadFiles: 12 }), ENGINES_OFF);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: 'ocrRead', count: 12, action: 'upgradeOcrEngine' });
    expect(lines[0]?.vars?.engine).toBe('RapidOCR (light)');
  });

  it('goes quiet once the heavy engine is installed', () => {
    const lines = gapLines(report({ ocrReadFiles: 12 }), { ...ENGINES_OFF, heavyOcrReady: true });
    expect(lines).toEqual([]);
  });

  it('goes quiet when the heavy engine is the one that did the reading', () => {
    // Otherwise the card sells MinerU to the person already using MinerU.
    const lines = gapLines(report({ ocrReadFiles: 12 }), { ...ENGINES_OFF, ocrEngineId: 'mineru' });
    expect(lines).toEqual([]);
  });

  it('goes quiet when the catalogue has no heavy engine at all', () => {
    const lines = gapLines(report({ ocrReadFiles: 12 }), { ...ENGINES_OFF, heavyOcrId: null });
    expect(lines).toEqual([]);
  });
});

describe('shouldShowCard', () => {
  it('does not interrupt a successful ingestion to sell an engine', () => {
    // ocrRead alone is not a problem anybody has: the documents WERE read.
    const rep = report({ ocrReadFiles: 30 });
    expect(gapLines(rep, ENGINES_OFF)).toHaveLength(1);
    expect(shouldShowCard(rep, ENGINES_OFF)).toBe(false);
  });

  it('shows the card as soon as one real gap exists', () => {
    expect(shouldShowCard(report({ pendingEmbeds: 1 }), ENGINES_OFF)).toBe(true);
    expect(shouldShowCard(report({ observed: false, pendingEmbeds: 1 }), ENGINES_OFF)).toBe(false);
  });
});

describe('topExts', () => {
  it('ranks by frequency and caps the list', () => {
    expect(topExts({ '.png': 2, '.jpg': 9, '.webp': 5, '.tiff': 1 })).toEqual(['.jpg', '.webp', '.png']);
  });

  it('breaks frequency ties by name so the card does not reshuffle itself', () => {
    expect(topExts({ '.png': 3, '.jpg': 3 })).toEqual(['.jpg', '.png']);
  });

  it('returns nothing for an empty breakdown', () => {
    expect(topExts({})).toEqual([]);
  });
});

describe('hasImageGap', () => {
  it('needs both a measurement and a non-zero count', () => {
    expect(hasImageGap(report({ uncoveredImages: 3 }))).toBe(true);
    expect(hasImageGap(report({ uncoveredImages: 0 }))).toBe(false);
    expect(hasImageGap(report({ observed: false, uncoveredImages: 3 }))).toBe(false);
  });
});
