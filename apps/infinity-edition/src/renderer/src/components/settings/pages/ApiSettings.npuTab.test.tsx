// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.npuTab.test.tsx — the Intel NPU tab of Settings › Intelligence
 * (doc 294 §6): on Windows it sits between Model and Credits, and once
 * visited its card stays mounted, so a running setup and its follow-up
 * survive a look at another tab.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// The tab list is decided when the module loads: Windows before the import.
vi.hoisted(() => { Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true }); });

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));
// The card itself is tested in NpuEngineSection.test.tsx: here, only where it lives.
vi.mock('../api/npu/NpuEngineSection', () => ({ default: () => <div data-testid="npu-card" /> }));

import ApiSettings from './ApiSettings';

afterEach(() => { cleanup(); localStorage.clear(); });

describe('ApiSettings — the NPU tab', () => {
  it('sits between Model and Credits, and its card stays mounted after leaving it', () => {
    render(<ApiSettings />);
    expect(screen.getAllByRole('tab').map(t => t.id).slice(0, 3)).toEqual(['api-tab-model', 'api-tab-npu', 'api-tab-credits']);
    expect(document.querySelector('[data-testid="npu-card"]')).toBeNull();
    fireEvent.click(document.getElementById('api-tab-npu')!);
    expect(document.querySelector('[data-testid="npu-card"]')).not.toBeNull();
    fireEvent.click(document.getElementById('api-tab-model')!);
    expect(document.getElementById('api-panel-npu')).toHaveAttribute('hidden');
    expect(document.querySelector('[data-testid="npu-card"]')).not.toBeNull();
  });
});
