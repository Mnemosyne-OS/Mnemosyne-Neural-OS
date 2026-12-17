// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbPinMenu — the three ways to pin her, from the board orb (doc 156). Pinned
 * here: the window entry exists only when the menu knows its window, and it
 * asks the canvas to keep THAT window on top.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import OrbPinMenu from './OrbPinMenu';
import { WIDGET_ON_TOP_EVENT } from '../../canvas/widgetOnTop';
import { ORB_FREE_TONE_KEY, readOrbFreeTone } from '../voice/orbTone';

describe('OrbPinMenu', () => {
  it('offers to keep its window on top, and asks the canvas for that window', () => {
    const asked = vi.fn();
    window.addEventListener(WIDGET_ON_TOP_EVENT, asked);
    const onClose = vi.fn();
    render(<OrbPinMenu x={10} y={10} widgetId="chat-2" onClose={onClose} />);
    // Window on top, screen, out of Mnemosyne, and the model's own tone (doc 159 §14).
    expect(screen.getAllByRole('menuitem')).toHaveLength(4);
    fireEvent.click(screen.getAllByRole('menuitem')[0] as Element);
    expect((asked.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ id: 'chat-2', onTop: true });
    expect(onClose).toHaveBeenCalled();
    window.removeEventListener(WIDGET_ON_TOP_EVENT, asked);
  });

  it('has no window entry when it does not know the window', () => {
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
  });

  // [DOC-159 §14] Tony, 2026-10-26: « faudrait une option sur l'orbe pour débloquer ».
  it('flips the model\'s own tone from the orb, records it, and closes', () => {
    localStorage.removeItem(ORB_FREE_TONE_KEY);
    const onClose = vi.fn();
    const { unmount } = render(<OrbPinMenu x={10} y={10} onClose={onClose} />);
    const item = screen.getByTestId('orb-free-tone');
    expect(item).toHaveTextContent('Let the model speak its own way');
    fireEvent.click(item);
    expect(readOrbFreeTone()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    // Reopened, the entry offers the way back.
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    expect(screen.getByTestId('orb-free-tone')).toHaveTextContent('Back to Mnemosyne\'s tone');
    localStorage.removeItem(ORB_FREE_TONE_KEY);
  });
});
