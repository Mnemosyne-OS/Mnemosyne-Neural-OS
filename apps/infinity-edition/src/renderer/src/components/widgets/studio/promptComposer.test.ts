// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * promptComposer.test.ts — writing a prompt from memory without inventing one.
 *
 * This step decides what a paid image is built from, so the two ways it could
 * lie are held here: pretending the charter was read when the call failed, and
 * pretending memory was involved when nothing was retrieved.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  composeImagePrompt, ComposeError, DEFAULT_COMPOSER_SYSTEM_PROMPT, improveImagePrompt, IMPROVE_SYSTEM_PROMPT,
} from './promptComposer';

const ok = (text: string, sources = 3) => vi.fn().mockResolvedValue({
  success: true, text, ragSources: Array.from({ length: sources }, (_, i) => ({ id: i })),
});

describe('what the composer asks for', () => {
  it('reads the kit\'s declared vault and nothing else', async () => {
    // ⛔ A composer reading every active vault would pull one brand's charter
    // into another's picture, and the result would look deliberate.
    const infer = ok('a poster');
    await composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer });
    expect(infer.mock.calls[0]![0]).toMatchObject({ vaultIds: ['brand'] });
  });

  it('falls back to the shipped system prompt rather than sending none', async () => {
    const infer = ok('a poster');
    await composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer });
    expect((infer.mock.calls[0]![0] as { systemPrompt: string }).systemPrompt)
      .toBe(DEFAULT_COMPOSER_SYSTEM_PROMPT);
  });

  it('uses the human\'s own system prompt when there is one', async () => {
    const infer = ok('a poster');
    await composeImagePrompt({ words: 'post', systemPrompt: 'MINE', vaultId: 'brand', infer });
    expect((infer.mock.calls[0]![0] as { systemPrompt: string }).systemPrompt).toBe('MINE');
  });

  it('does not wake the image channel for a text step', async () => {
    // It would return thumbnails nobody displays, on the slow part of the turn.
    const infer = ok('a poster');
    await composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer });
    expect(infer.mock.calls[0]![0]).toMatchObject({ disableImageRecall: true, stream: false });
  });

  it('refuses without a vault instead of writing from nothing', async () => {
    const infer = vi.fn();
    await expect(composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: '', infer }))
      .rejects.toMatchObject({ code: 'NO_CHARTER_VAULT' });
    expect(infer).not.toHaveBeenCalled();
  });
});

describe('what it reports', () => {
  it('counts the excerpts that actually reached the writing', async () => {
    const res = await composeImagePrompt({
      words: 'post', systemPrompt: '', vaultId: 'brand', infer: ok('a poster', 5),
    });
    expect(res).toEqual({ text: 'a poster', sourceCount: 5 });
  });

  it('reports ZERO as zero when the vault gave nothing', async () => {
    // 🚨 Zero and five excerpts produce the same confident paragraph, and only
    // one of them is grounded. The count is what tells them apart.
    const infer = vi.fn().mockResolvedValue({ success: true, text: 'a poster' });
    const res = await composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer });
    expect(res.sourceCount).toBe(0);
  });
});

describe('what it refuses to do', () => {
  it('throws instead of falling back to the typed words', async () => {
    // 🚨 A raw send here would draw a perfectly good picture built from none of
    // the charter, under a feature that promised the charter.
    const infer = vi.fn().mockResolvedValue({ success: false, error: 'NO_API_KEY' });
    await expect(composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer }))
      .rejects.toBeInstanceOf(ComposeError);
  });

  it('carries the host\'s own reason, so the human knows what to fix', async () => {
    const infer = vi.fn().mockResolvedValue({ success: false, error: 'NO_API_KEY' });
    await expect(composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer }))
      .rejects.toMatchObject({ code: 'NO_API_KEY' });
  });

  it('treats an answer with no text as a failure, not as an empty prompt', async () => {
    const infer = vi.fn().mockResolvedValue({ success: true, text: '   ' });
    await expect(composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer }))
      .rejects.toMatchObject({ code: 'COMPOSE_EMPTY' });
  });

  it('survives a thrown bridge as a named refusal', async () => {
    const infer = vi.fn().mockRejectedValue(new Error('IPC_DEAD'));
    await expect(composeImagePrompt({ words: 'post', systemPrompt: '', vaultId: 'brand', infer }))
      .rejects.toMatchObject({ code: 'IPC_DEAD' });
  });
});

describe('improving a prompt with no charter (doc 92 §24)', () => {
  it('turns memory OFF, never names a vault, and reports zero sources whatever the reply carries', async () => {
    const infer = vi.fn().mockResolvedValue({ success: true, text: 'A moon, soft light', ragSources: [{}, {}] });
    const res = await improveImagePrompt({ words: 'a moon', modelLabel: 'Gemini', infer });
    expect(infer.mock.calls[0]![0]).toMatchObject({ disableRAG: true, systemPrompt: IMPROVE_SYSTEM_PROMPT });
    expect(infer.mock.calls[0]![0].vaultIds).toBeUndefined();
    expect(infer.mock.calls[0]![0].prompt).toContain('Gemini');
    expect(res).toEqual({ text: 'A moon, soft light', sourceCount: 0 });
  });

  it('forbids inventing facts in so many words', () => {
    expect(IMPROVE_SYSTEM_PROMPT).toMatch(/Never add text, a slogan, a brand or product name/);
  });

  it('fails named, never falls back to the raw words', async () => {
    await expect(improveImagePrompt({ words: '  ', infer: vi.fn() })).rejects.toMatchObject({ code: 'EMPTY_PROMPT' });
    await expect(improveImagePrompt({ words: 'x', infer: vi.fn().mockResolvedValue({ success: true, text: '' }) }))
      .rejects.toMatchObject({ code: 'COMPOSE_EMPTY' });
    await expect(improveImagePrompt({ words: 'x', infer: vi.fn().mockResolvedValue({ success: false, error: 'NO_MODEL' }) }))
      .rejects.toMatchObject({ code: 'NO_MODEL' });
  });
});
