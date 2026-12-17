// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeAgentOpener — main asks the primary window to open a closed
 * cartridge for an agent call; it goes through the dock's launcher and says
 * how it went (doc 149).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

const launch = vi.hoisted(() => ({ launchAppById: vi.fn() }));
vi.mock('./launchApp', () => launch);

import { CartridgeAgentOpener } from './CartridgeAgentOpener';

type Fn = ReturnType<typeof vi.fn>;
const door = () => (window as unknown as { mnemo: { cartridgeAgent: { onOpen: Fn; openDone: Fn } } }).mnemo.cartridgeAgent;
let onOpen: ((req: { requestId: string; cartridgeId: string }) => void) | null;
const off = vi.fn();

beforeEach(() => {
  onOpen = null;
  off.mockClear();
  door().onOpen = vi.fn((cb) => { onOpen = cb; return off; });
  door().openDone = vi.fn();
});
afterEach(() => cleanup());

describe('the agent opener', () => {
  it('opens through the launcher, marked as an agent launch, and answers', async () => {
    launch.launchAppById.mockResolvedValue({ success: true });
    render(<CartridgeAgentOpener />);
    await act(async () => { onOpen!({ requestId: 'r1', cartridgeId: '@x/studio' }); });
    expect(launch.launchAppById).toHaveBeenCalledWith('@x/studio', { byAgent: true });
    expect(door().openDone).toHaveBeenCalledWith({ requestId: 'r1', ok: true });
  });

  it('passes a refusal on, with its reason', async () => {
    launch.launchAppById.mockResolvedValue({ success: false, error: 'LICENSE_REQUIRED' });
    render(<CartridgeAgentOpener />);
    await act(async () => { onOpen!({ requestId: 'r2', cartridgeId: '@x/premium' }); });
    expect(door().openDone).toHaveBeenCalledWith({ requestId: 'r2', ok: false, error: 'LICENSE_REQUIRED' });
  });

  it('stops listening when it goes', () => {
    const r = render(<CartridgeAgentOpener />);
    r.unmount();
    expect(off).toHaveBeenCalled();
  });
});
