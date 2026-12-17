// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EpiphanyWidget — a synthesis refused for want of Mnemosyne credit shows the
 * credit packs right under the synthesis card; any other refusal shows its
 * line alone. Decided on the RAW code (`errorCode`), never the sentence.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: ReactNode }) => <div data-testid="shell">{children}</div>,
}));

// The view is presentational and tested on its own: a stub that shows the line
// and reports the press is all this test needs.
vi.mock('./epiphany/EpiphanyAnalysisView', () => ({
  default: ({ interpretation, onGenerateSynthesis }: { interpretation: string; onGenerateSynthesis: () => void }) => (
    <div>
      <button type="button" onClick={onGenerateSynthesis}>generate</button>
      <p data-testid="synthesis-line">{interpretation}</p>
    </div>
  ),
}));

import EpiphanyWidget from './EpiphanyWidget';

const SPARK = {
  similarity: 87, sourceId: 1, targetId: 2,
  sourceVault: 'NOTES', targetVault: 'DEV', sourceContent: 'a', targetContent: 'b',
};

const props = {
  id: 'epiphany' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

async function generateWith(result: unknown) {
  window.mnemo.model.infer = vi.fn().mockResolvedValue(result) as unknown as typeof window.mnemo.model.infer;
  render(<EpiphanyWidget {...props} />);
  act(() => {
    window.dispatchEvent(new CustomEvent('mnemo:focus-link', { detail: { spark: SPARK } }));
  });
  await act(async () => { fireEvent.click(screen.getByText('generate')); });
}

beforeEach(() => {
  (window.mnemo as unknown as { neural: Record<string, unknown> }).neural = {
    ...(window.mnemo as unknown as { neural?: Record<string, unknown> }).neural,
    getEpiphanies: vi.fn().mockResolvedValue({ success: true, epiphanies: [] }),
  };
  window.mnemo.model.onChunk = vi.fn(() => vi.fn()) as unknown as typeof window.mnemo.model.onChunk;
});
afterEach(() => cleanup());

describe('a synthesis refused for want of credit', () => {
  it('shows the packs under the synthesis; another refusal does not', async () => {
    await generateWith({ success: false, error: '[Mnemosyne Cloud] no credit grant', errorCode: 'no_account' });
    expect(await screen.findByTestId('epiphany-credit-packs')).toBeTruthy();
    cleanup();

    await generateWith({ success: false, error: 'HTTP 401', errorCode: 'CLOUD_AUTH_FAILED' });
    expect(screen.getByTestId('synthesis-line').textContent).toContain('HTTP 401');
    expect(screen.queryByTestId('epiphany-credit-packs')).toBeNull();
  });
});
