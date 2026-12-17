// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * captureReviewModel.test.ts — the review step's pure half (doc 87 §7).
 * What it owes: the right screen for the right batch (and none for a lone
 * screenshot), lossless UTF-8 round-trips, and a notes file that exists only
 * when there is something to say.
 */
import { describe, it, expect } from 'vitest';
import {
  reviewModeFor, reviewCellSize, decodeUtf8Base64, encodeUtf8Base64, buildPdfNotesMarkdown, notesFileName,
} from './captureReviewModel';

describe('reviewCellSize — fewer images, more screen each', () => {
  it('grows the cell as the count shrinks and never below the forty-thumbnails size', () => {
    expect(reviewCellSize(1).minPx).toBeGreaterThan(reviewCellSize(2).minPx);
    expect(reviewCellSize(2).minPx).toBeGreaterThan(reviewCellSize(4).minPx);
    expect(reviewCellSize(4).minPx).toBeGreaterThan(reviewCellSize(8).minPx);
    expect(reviewCellSize(8).minPx).toBeGreaterThan(reviewCellSize(40).minPx);
    expect(reviewCellSize(40)).toEqual({ minPx: 150, height: '120px', panelMax: '1100px' });
    expect(reviewCellSize(0).minPx).toBe(reviewCellSize(1).minPx);
  });
});

describe('reviewModeFor', () => {
  it('a code door (a Hermes production) reviews even ONE image; a gesture door still does not', () => {
    const one = [{ bytesBase64: 'AA==', mime: 'image/png', suggestedName: 'gen.png' }];
    expect(reviewModeFor(one)).toBeNull();
    expect(reviewModeFor(one, { singleImage: true })).toBe('images');
    expect(reviewModeFor([{ bytesBase64: 'AA==', suggestedName: 'a.mp4', mime: 'video/mp4' }], { singleImage: true })).toBeNull();
  });

  it('several images → the grid; one image → no review', () => {
    expect(reviewModeFor([{ url: 'https://x/a.png' }, { bytesBase64: 'AA==', mime: 'image/jpeg' }])).toBe('images');
    // The browser's batch: names without an extension, the page said <img>.
    expect(reviewModeFor([{ url: 'https://x/img?id=1', suggestedName: 'image-001', hint: 'image' }, { url: 'https://x/img?id=2', suggestedName: 'image-002', hint: 'image' }])).toBe('images');
    expect(reviewModeFor([{ bytesBase64: 'AA==', suggestedName: 'screen.png', mime: 'image/png' }])).toBeNull();
  });

  it('one Markdown or PDF WITH bytes → its editor; a URL-only document → straight through', () => {
    expect(reviewModeFor([{ bytesBase64: 'AA==', suggestedName: 'page.md', mime: 'text/markdown' }])).toBe('markdown');
    expect(reviewModeFor([{ bytesBase64: 'AA==', suggestedName: 'notes.txt' }])).toBe('markdown');
    expect(reviewModeFor([{ bytesBase64: 'AA==', suggestedName: 'paper.pdf' }])).toBe('pdf');
    expect(reviewModeFor([{ bytesBase64: 'AA==', mime: 'application/pdf' }])).toBe('pdf');
    expect(reviewModeFor([{ url: 'https://x/paper.pdf' }])).toBeNull();
  });

  it('a mixed batch and an empty batch get no review', () => {
    expect(reviewModeFor([{ url: 'https://x/a.png' }, { bytesBase64: 'AA==', suggestedName: 'p.pdf' }])).toBeNull();
    expect(reviewModeFor([])).toBeNull();
  });
});

describe('utf-8 base64', () => {
  it('round-trips accents and emoji', () => {
    const text = 'Été à Paris — « ça » 🧠\n# Titre';
    expect(decodeUtf8Base64(encodeUtf8Base64(text))).toBe(text);
  });
});

describe('buildPdfNotesMarkdown', () => {
  const at = new Date('2026-09-02T10:00:00.000Z');

  it('nothing recovered and nothing typed → null, never an empty file', () => {
    expect(buildPdfNotesMarkdown({ pdfName: 'a.pdf', notes: [], remarks: '   ', capturedAt: at })).toBeNull();
  });

  it('marks grouped by page, remarks after, provenance on top', () => {
    const md = buildPdfNotesMarkdown({
      pdfName: 'paper.pdf',
      notes: [
        { page: 2, kind: 'highlight', text: 'the key claim', note: '' },
        { page: 2, kind: 'highlight', text: 'second claim', note: 'check this' },
        { page: 5, kind: 'note', text: '', note: 'ask Léa' },
      ],
      remarks: 'Worth a second read.',
      capturedAt: at,
    })!;
    expect(md).toBe([
      '---',
      'document: paper.pdf',
      'captured: 2026-09-02T10:00:00.000Z',
      'via: Mnemosyne capture review',
      '---',
      '',
      '# Notes — paper.pdf',
      '',
      '## Marks in the document',
      '',
      '### Page 2',
      '',
      '> the key claim',
      '',
      '> second claim',
      '> — check this',
      '',
      '### Page 5',
      '',
      '- ask Léa',
      '',
      '## Remarks',
      '',
      'Worth a second read.',
      '',
    ].join('\n'));
  });

  it('notesFileName sits next to the PDF with the same stem', () => {
    expect(notesFileName('Rapport 2026.pdf')).toBe('Rapport 2026.notes.md');
    expect(notesFileName('.pdf')).toBe('document.notes.md');
  });
});
