// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * exportReport.test.ts — what the export is allowed to claim.
 *
 * The point of this module is that four different failures stop wearing one
 * face. So what is pinned here is the mapping staying honest: an unknown size
 * is not a zero, and a code nobody wrote a sentence for falls through to the
 * code rather than to a sentence about something else.
 */
import { describe, it, expect } from 'vitest';
import { fileName, reasonKey, runningReport, sizeLabel } from './exportReport';

describe('the size on the card', () => {
  it('renders an unknown size as a dash, never as zero', () => {
    // 🎭 "0.0 MB" under a green tick describes a file that was not written.
    expect(sizeLabel(null)).toBe('—');
    expect(sizeLabel(undefined)).toBe('—');
    expect(sizeLabel(Number.NaN)).toBe('—');
  });

  it('renders a MEASURED zero as a measurement, since that one was taken', () => {
    // The dash is for what nobody measured. A file the host reported as empty
    // is a fact, and a strange one worth showing rather than hiding.
    expect(sizeLabel(0)).toBe('0 B');
  });

  it('scales the way a person reads a file listing', () => {
    expect(sizeLabel(512)).toBe('512 B');
    expect(sizeLabel(12_345)).toBe('12 kB');
    expect(sizeLabel(4_200_000)).toBe('4.2 MB');
  });
});

describe('why it failed', () => {
  it('explains the codes the host actually returns', () => {
    expect(reasonKey('PATH_OUTSIDE_HOME')).toBe('imageStudio.exportWhy.outsideHome');
    expect(reasonKey('NOTHING_DRAWN')).toBe('imageStudio.exportWhy.nothingDrawn');
  });

  it('reads a code that carries detail after a colon', () => {
    // The handler answers `EXTENSION_MISMATCH: png into .jpg`, and the detail
    // is the useful half — it must not stop the sentence being found.
    expect(reasonKey('EXTENSION_MISMATCH: png into .jpg'))
      .toBe('imageStudio.exportWhy.extMismatch');
    expect(reasonKey('TOO_LARGE: 310 MB')).toBe('imageStudio.exportWhy.tooLarge');
  });

  it('says nothing rather than the wrong thing for a code it does not know', () => {
    // ⛔ A generic sentence over an unknown failure describes something that
    // did not happen. The raw string is shown on its own instead.
    expect(reasonKey('EBUSY: resource busy or locked')).toBeNull();
    expect(reasonKey('')).toBeNull();
  });
});

describe('the file name', () => {
  it('reads the last segment on either separator', () => {
    expect(fileName('C:\\Users\\t\\Pictures\\board-1.png')).toBe('board-1.png');
    expect(fileName('/home/t/Pictures/board-1.pdf')).toBe('board-1.pdf');
  });

  it('answers the whole thing when there is no separator to cut on', () => {
    expect(fileName('board.png')).toBe('board.png');
  });
});

describe('the report a run starts from', () => {
  it('is running, and claims nothing else yet', () => {
    const r = runningReport('pdf', 'board');
    expect(r.phase).toBe('running');
    // No path, no size, no count: none of those are known at that point, and
    // a zero drawn on the card would be a measurement nobody took.
    expect(r.filePath).toBeUndefined();
    expect(r.bytes).toBeUndefined();
    expect(r.drawn).toBeUndefined();
  });
});
