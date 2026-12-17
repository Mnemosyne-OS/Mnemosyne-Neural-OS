// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamWidget.saveConfig.test.tsx — the widget saves the field it changes and
 * nothing else (audit 2026-11-14). It used to send its whole copy of the
 * config, read when it opened, so a change made since in Settings › Dream
 * (the hours of the automatic dream, the dream categories) was written back
 * the next time a box of the widget was ticked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

import DreamWidget from './DreamWidget';
import { setLang } from '../../i18n/useI18n';

const dream = () => window.mnemo.dream as unknown as Record<'setConfig' | 'getConfig', ReturnType<typeof vi.fn>>;

const props = {
  id: 'dream', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as React.ComponentProps<typeof DreamWidget>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
});
afterEach(() => { cleanup(); });

describe('DreamWidget saves one field', () => {
  it('🚨 ticking « auto dream » sends that box alone, never the hours or the categories it read', async () => {
    render(<DreamWidget {...props} />);
    const autoDream = await screen.findByRole('checkbox', { name: 'Auto-dream' });
    // Settings › Dream changes the hours while the widget is open: its copy is stale now.
    fireEvent.click(autoDream);
    await waitFor(() => expect(dream().setConfig).toHaveBeenCalledTimes(1));
    const sent = dream().setConfig.mock.calls[0]![0] as Record<string, unknown>;
    expect(sent).toEqual({ categories: {}, autoDream: { enabled: false } });
  });

  it('ticking « auto seal » sends that field alone', async () => {
    render(<DreamWidget {...props} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Auto-seal' }));
    await waitFor(() => expect(dream().setConfig).toHaveBeenCalledTimes(1));
    expect(dream().setConfig.mock.calls[0]![0]).toEqual({ categories: {}, autoSeal: false });
  });
});
