// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteTranslationPanel — a translation refused for want of Mnemosyne credit
 * shows the credit packs right under its error line; any other refusal shows
 * the error alone. Decided on the RAW code (`errorCode`), never the sentence.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import NoteTranslationPanel from './NoteTranslationPanel';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function mount() {
  window.mnemo.model.onChunk = vi.fn(() => vi.fn()) as unknown as typeof window.mnemo.model.onChunk;
  return render(
    <NoteTranslationPanel
      path="C:/notes/a.md"
      markdown="hello"
      setMarkdown={vi.fn()}
      title="A"
      setTitle={vi.fn()}
      spine=""
      tags={[]}
      onSave={vi.fn()}
      t={t}
    />,
  );
}

const translate = () => fireEvent.click(screen.getByText('notes.translateBtn'));

afterEach(() => cleanup());

describe('a translation refused for want of credit', () => {
  it('shows the packs under the error; another refusal does not', async () => {
    window.mnemo.model.infer = vi.fn().mockResolvedValue({
      success: false, error: 'Credit budget exhausted', errorCode: 'CLOUD_CREDITS_EXHAUSTED',
    }) as unknown as typeof window.mnemo.model.infer;
    mount();
    translate();
    expect(await screen.findByTestId('note-translation-credit-packs')).toBeTruthy();
    cleanup();

    window.mnemo.model.infer = vi.fn().mockResolvedValue({
      success: false, error: 'HTTP 401', errorCode: 'CLOUD_AUTH_FAILED',
    }) as unknown as typeof window.mnemo.model.infer;
    mount();
    translate();
    expect(await screen.findByText(/notes\.translationError/)).toBeTruthy();
    expect(screen.queryByTestId('note-translation-credit-packs')).toBeNull();
  });
});
