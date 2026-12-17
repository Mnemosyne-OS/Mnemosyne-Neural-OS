// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitCardView.herdr.test.tsx — a card that takes a reply WITHOUT a mailbox
 * (doc 133 lot 3): herdr's agents run in a terminal, so the reply box sends
 * the text to main, which types it there. And its three buttons have labels.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import CockpitCardView from './CockpitCardView';
import { sanitizeCard } from './cockpitModel';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';
import { mockMnemo } from '../../../../../test/setup';
import en from '../../../i18n/locales/en.json';

const NOW = new Date('2026-10-01T09:00:00.000Z').getTime();

function card(extra: Record<string, unknown>) {
  return sanitizeCard({
    id: 'herdr:local:w1:p1', title: 'claude · this computer', state: 'blocked', tone: 'alert',
    seenAt: new Date(NOW).toISOString(),
    actions: [{ id: 'show' }, { id: 'stop' }],
    ...extra,
  })!;
}

beforeEach(() => {
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  (mockMnemo.cockpit.reply as unknown) = vi.fn().mockResolvedValue({ success: true });
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('a herdr card', () => {
  it('keeps `replyable` through the sanitizer, and drops it when false', () => {
    expect(card({ replyable: true }).replyable).toBe(true);
    expect('replyable' in card({})).toBe(false);
  });

  it('names its buttons', () => {
    render(<CockpitCardView card={card({ replyable: true })} publishedAt={NOW} now={NOW} />);
    expect(screen.getByText(en.cockpit.action.show)).toBeTruthy();
    expect(screen.getByText(en.cockpit.action.stop)).toBeTruthy();
  });

  it('offers a reply box without a mailbox, says it goes to the terminal, and sends with an empty tree', async () => {
    render(<CockpitCardView card={card({ replyable: true })} publishedAt={NOW} now={NOW} />);
    fireEvent.click(screen.getByText(en.cockpit.reply));
    const box = screen.getByPlaceholderText(en.cockpit.replyPlaceholderTerminal);
    fireEvent.change(box, { target: { value: '1' } });
    await act(async () => { fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true }); });
    expect(mockMnemo.cockpit.reply).toHaveBeenCalledWith({ session: 'herdr:local:w1:p1', tree: '', text: '1' });
  });

  it('offers no reply box when the module did not say it takes one', () => {
    render(<CockpitCardView card={card({})} publishedAt={NOW} now={NOW} />);
    expect(screen.queryByText(en.cockpit.reply)).toBeNull();
  });
});
