// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The title-bar switch of the internet cut (doc 284 §13): always in sight,
 * one click cuts, one click reconnects, and it follows main's pushes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { setLang } from '../../i18n/useI18n';
import InternetCutSwitch from './InternetCutSwitch';

type Egress = Window['mnemo']['egress'];
type Modes = NonNullable<Awaited<ReturnType<Egress['modes']>>['data']>;

const modes = (cut: boolean, unreadable = false): Modes => ({
  strict: { enabled: false, changedAt: null, unreadable: false },
  cut: { enabled: cut, changedAt: null, unreadable },
  inspection: { active: false, until: null, kept: 0, keptBytes: 0, withheld: 0, tooLarge: 0 },
});

function mockEgress(initial: Modes) {
  let push: ((m: Modes) => void) | null = null;
  const egress = {
    modes: vi.fn(async () => ({ success: true, data: initial })),
    setModes: vi.fn(async ({ cut }: { cut?: boolean }) => ({ success: true, data: modes(cut === true) })),
    onModesChanged: vi.fn((cb: (m: Modes) => void) => { push = cb; return () => { push = null; }; }),
  };
  (window.mnemo as unknown as { egress: Egress }).egress = { ...window.mnemo.egress, ...egress } as unknown as Egress;
  return { egress, push: (m: Modes) => push?.(m), subscribed: () => push !== null };
}

beforeEach(() => { setLang('en'); });

describe('InternetCutSwitch', () => {
  it('is always in sight: a quiet icon while online, and one click cuts', async () => {
    const m = mockEgress(modes(false));
    render(<InternetCutSwitch />);
    const btn = await screen.findByTestId('internet-cut-switch');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.textContent).toBe('');
    expect(btn.getAttribute('title')).toBe('Cut Mnemosyne OS off the internet. This machine and the local network stay reachable.');
    fireEvent.click(btn);
    await waitFor(() => expect(m.egress.setModes).toHaveBeenCalledWith({ cut: true }));
    await waitFor(() => expect(screen.getByTestId('internet-cut-switch')).toHaveTextContent('Offline'));
  });

  it('lit while cut, and one click reconnects', async () => {
    const m = mockEgress(modes(true));
    render(<InternetCutSwitch />);
    const pill = await screen.findByTestId('internet-cut-switch');
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(pill).toHaveTextContent('Offline');
    fireEvent.click(pill);
    await waitFor(() => expect(m.egress.setModes).toHaveBeenCalledWith({ cut: false }));
    await waitFor(() => expect(screen.getByTestId('internet-cut-switch').getAttribute('aria-pressed')).toBe('false'));
  });

  it('follows a change pushed by main (another window flipped it)', async () => {
    const m = mockEgress(modes(false));
    render(<InternetCutSwitch />);
    await waitFor(() => expect(m.subscribed()).toBe(true));
    act(() => m.push(modes(true)));
    expect(await screen.findByText('Offline')).toBeTruthy();
  });

  it('keeps only the icon in compact mode, the sentence in the tooltip', async () => {
    mockEgress(modes(true));
    render(<InternetCutSwitch compact />);
    const pill = await screen.findByTestId('internet-cut-switch');
    expect(pill.textContent).toBe('');
    expect(pill.getAttribute('title')).toMatch(/^Internet is cut for Mnemosyne OS/);
  });

  it('says a failed click in the tooltip, and stays as it was', async () => {
    const m = mockEgress(modes(false));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.egress.setModes.mockImplementation(async () => ({ success: false, error: 'EROFS' }) as never);
    render(<InternetCutSwitch />);
    fireEvent.click(await screen.findByTestId('internet-cut-switch'));
    await waitFor(() => expect(screen.getByTestId('internet-cut-switch').getAttribute('title')).toBe('The internet cut could not be read or changed: EROFS'));
    expect(screen.getByTestId('internet-cut-switch').getAttribute('aria-pressed')).toBe('false');
  });

  it('says an unreadable setting with a quiet icon, never by vanishing', async () => {
    const m = mockEgress(modes(false));
    m.egress.modes.mockImplementation(async () => ({ success: false, error: 'EACCES' }) as never);
    render(<InternetCutSwitch />);
    const icon = await screen.findByTestId('internet-cut-error');
    expect(icon.getAttribute('title')).toBe('The internet cut could not be read or changed: EACCES');
    // A click reads it again: the person is never left without the switch.
    m.egress.modes.mockImplementation(async () => ({ success: true, data: modes(true) }) as never);
    fireEvent.click(icon);
    expect(await screen.findByText('Offline')).toBeTruthy();
  });
});
