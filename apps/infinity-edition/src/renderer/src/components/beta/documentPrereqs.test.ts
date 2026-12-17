// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { interpretPrereqs, type PrereqInputs } from './documentPrereqs';

const LOCAL_EMBEDS = ['all-minilm-l6-v2', 'multilingual-e5-base'] as const;

const BASE: PrereqInputs = {
  embeddingMode: 'local',
  installedIds: [],
  localEmbedIds: LOCAL_EMBEDS,
  pendingOcrPdfs: 0,
};

describe('interpretPrereqs — embedder', () => {
  it('flags a local setup with no embedding model on disk', () => {
    expect(interpretPrereqs(BASE)).toEqual([{ kind: 'embedder-missing' }]);
  });

  it('is satisfied by any catalogue embedder present', () => {
    expect(interpretPrereqs({ ...BASE, installedIds: ['multilingual-e5-base'] })).toEqual([]);
  });

  it('does not count an LLM as an embedder', () => {
    expect(interpretPrereqs({ ...BASE, installedIds: ['llama3-8b-q4'] }))
      .toEqual([{ kind: 'embedder-missing' }]);
  });

  it('asks nothing of a cloud embedding setup', () => {
    expect(interpretPrereqs({ ...BASE, embeddingMode: 'cloud' })).toEqual([]);
  });

  it('still asks for a local model in hybrid mode', () => {
    expect(interpretPrereqs({ ...BASE, embeddingMode: 'hybrid' }))
      .toEqual([{ kind: 'embedder-missing' }]);
  });

  // The rule the whole module hangs on: a failed read is an UNKNOWN. Claiming
  // "no embedder" from it sends someone to fix what may not be broken.
  it('claims nothing when the installed listing could not be read', () => {
    expect(interpretPrereqs({ ...BASE, installedIds: null })).toEqual([]);
  });
});

describe('interpretPrereqs — pending OCR', () => {
  it('reports the waiting PDFs with their count', () => {
    expect(interpretPrereqs({ ...BASE, installedIds: ['all-minilm-l6-v2'], pendingOcrPdfs: 7 }))
      .toEqual([{ kind: 'ocr-pending', count: 7 }]);
  });

  it('says nothing at zero, and nothing when the count is unknown', () => {
    const ok = { ...BASE, installedIds: ['all-minilm-l6-v2'] };
    expect(interpretPrereqs({ ...ok, pendingOcrPdfs: 0 })).toEqual([]);
    expect(interpretPrereqs({ ...ok, pendingOcrPdfs: null })).toEqual([]);
  });
});

describe('interpretPrereqs — ordering', () => {
  it('puts the embedder first: it blocks every document, OCR only scanned ones', () => {
    expect(interpretPrereqs({ ...BASE, pendingOcrPdfs: 3 })).toEqual([
      { kind: 'embedder-missing' },
      { kind: 'ocr-pending', count: 3 },
    ]);
  });
});
