// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DownloadRecap.test.tsx — the picks not downloaded on the way are recapped
 * before awakening, and « Tout télécharger » sends them into the line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, cleanup } from '@testing-library/react';
import DownloadRecap from './DownloadRecap';
import { launchPlans, pendingPlans, planDownloads, resetModelQueue, useModelQueue } from './modelDownloadQueue';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

beforeEach(() => {
  resetModelQueue();
  window.mnemo.ocr.download = vi.fn(() => new Promise<never>(() => {}));
});
afterEach(() => cleanup());

const ocr = { id: 'ocr:rapidocr', label: 'RapidOCR', kind: 'ocr' as const, sizeLabel: '~200 MB', engine: 'rapidocr' };

describe('plans', () => {
  it('a step replaces its own picks, and an empty list forgets them', () => {
    planDownloads('ocr', [ocr]);
    expect(pendingPlans().map(p => p.id)).toEqual(['ocr:rapidocr']);
    planDownloads('ocr', []);
    expect(pendingPlans()).toEqual([]);
  });

  it('launching sends them into the line, and they are no longer pending', () => {
    planDownloads('ocr', [ocr]);
    launchPlans();
    expect(renderHook(() => useModelQueue()).result.current.map(r => r.id)).toEqual(['ocr:rapidocr']);
    expect(pendingPlans()).toEqual([]);
  });
});

describe('DownloadRecap', () => {
  it('lists the pending picks and answers with either button', () => {
    const onLaunch = vi.fn();
    const onLater = vi.fn();
    render(<DownloadRecap pending={[ocr]} onLaunch={onLaunch} onLater={onLater} />);
    expect(screen.getByText('RapidOCR')).toBeTruthy();
    fireEvent.click(screen.getByTestId('download-recap-launch'));
    fireEvent.click(screen.getByTestId('download-recap-later'));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onLater).toHaveBeenCalledTimes(1);
  });
});
