// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's gear opens the orb studio over the board (doc 31 §14.14, Tony
 * 2026-10-16: « accès rapide roue crantée pour personnaliser l'orbe »).
 * Pinned: the gear is offered only where asked, pressing it sends the event,
 * and the board's one host opens the studio on that event and closes it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, fireEvent, renderHook } from '@testing-library/react';
import { ORB_STUDIO_OPEN_EVENT } from './orbRingToolsModel';
import { useOrbRingTools } from './useOrbRingTools';

vi.mock('../../settings/pages/voice/OrbFaceStudio', () => ({
  OrbFaceStudio: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    (open ? <div data-testid="studio"><button onClick={onClose}>close</button></div> : null),
}));

import OrbStudioHost from './OrbStudioHost';

describe('the orb gear', () => {
  it('is offered only to a host that asks for it, and sends the studio event', () => {
    const without = renderHook(() => useOrbRingTools({ live: false, onEnd: () => {} }));
    expect(without.result.current.some(tool => tool.key === 'customize')).toBe(false);

    const { result } = renderHook(() => useOrbRingTools({ live: false, onEnd: () => {}, customize: true }));
    const gear = result.current.find(tool => tool.key === 'customize');
    expect(gear).toBeDefined();
    const heard = vi.fn();
    window.addEventListener(ORB_STUDIO_OPEN_EVENT, heard);
    gear?.onPress();
    window.removeEventListener(ORB_STUDIO_OPEN_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('opens the studio on the board when a gear asks, and closes it', async () => {
    render(<OrbStudioHost />);
    expect(screen.queryByTestId('studio')).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent(ORB_STUDIO_OPEN_EVENT)); });
    expect(await screen.findByTestId('studio')).toBeTruthy();
    fireEvent.click(screen.getByText('close'));
    expect(screen.queryByTestId('studio')).toBeNull();
  });
});
