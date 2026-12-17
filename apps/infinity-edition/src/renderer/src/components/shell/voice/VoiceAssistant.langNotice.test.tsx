// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The language notice on the REAL orb session (doc 121 §10.7): the dialog is
 * drawn when the full-screen orb opens in Russian, a press on it leaves the
 * orb open, Escape closes the dialog and not the orb, « report » closes the
 * orb so the bug report is not drawn behind it. The bare orb draws nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({ listening: false, start: async () => {}, stop: () => {} }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { BugReportContext } from '../../feedback/bugReportContext';
import { forgetSessionDismissals } from './orbLanguageNoticeModel';

function mount(opts: { lang?: string; variant?: 'overlay' | 'inline'; bare?: boolean } = {}) {
  const onClose = vi.fn();
  const bug = { available: true, open: vi.fn() };
  render(
    <BugReportContext.Provider value={bug}>
      <VoiceAssistant
        open
        variant={opts.variant ?? 'overlay'}
        orbSize={120}
        onClose={onClose}
        lang={opts.lang ?? 'ru'}
        widgets={[]}
        onAction={() => {}}
        bare={opts.bare}
        onNeedsWords={opts.bare ? () => {} : undefined}
      />
    </BugReportContext.Provider>,
  );
  return { onClose, bug };
}

beforeEach(() => {
  forgetSessionDismissals();
  localStorage.clear();
});

describe('VoiceAssistant — the language notice', () => {
  it('the full-screen orb in Russian draws it, and « got it » leaves the orb open', () => {
    const { onClose } = mount();
    expect(screen.getByTestId('orb-lang-notice')).toBeTruthy();
    fireEvent.click(screen.getByTestId('orb-lang-notice-ok'));
    expect(screen.queryByTestId('orb-lang-notice')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape closes the dialog, then the next Escape closes the orb', () => {
    const { onClose } = mount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('orb-lang-notice')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('« report » closes the orb and opens the bug report', () => {
    const { onClose, bug } = mount();
    fireEvent.click(screen.getByTestId('orb-lang-notice-report'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(bug.open).toHaveBeenCalledWith(expect.objectContaining({ surface: 'orb-ru' }));
  });

  it('the orb in the chat draws it too', () => {
    mount({ variant: 'inline' });
    expect(screen.getByTestId('orb-lang-notice')).toBeTruthy();
  });

  it('the bare orb draws nothing, and French never', () => {
    mount({ variant: 'inline', bare: true });
    expect(screen.queryByTestId('orb-lang-notice')).toBeNull();
    mount({ lang: 'fr' });
    expect(screen.queryByTestId('orb-lang-notice')).toBeNull();
  });
});
