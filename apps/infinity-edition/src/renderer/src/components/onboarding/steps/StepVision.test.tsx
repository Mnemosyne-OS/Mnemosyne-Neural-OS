// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVision.test.tsx — « La vision » (Tony, 30/10): image understanding,
 * not picked for the person, and its download goes through the shared queue.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepVision from './StepVision';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  currentLang: () => 'en',
}));

type Mock = ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetModelQueue();
  vi.clearAllMocks();
  (window.mnemo.theia.status as Mock).mockResolvedValue({ success: true, data: { engineReady: false, modelReady: false } });
  window.mnemo.theia.install = vi.fn(() => new Promise<never>(() => {}));
});
afterEach(() => cleanup());

describe('StepVision', () => {
  it('picks nothing for the person and offers no download until a pick', () => {
    render(<StepVision onNext={vi.fn()} />);
    expect(screen.getByTestId('vision-images-pick').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('vision-images-download')).toBeNull();
  });

  it('sends the picked engine through the shared queue', async () => {
    render(<StepVision onNext={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vision-images-pick'));
    fireEvent.click(screen.getByTestId('vision-images-download'));
    await waitFor(() => expect(window.mnemo.theia.install).toHaveBeenCalled());
  });
});
