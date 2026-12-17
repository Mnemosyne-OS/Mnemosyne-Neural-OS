// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BoardAgentActions — only the primary window's canvas serves the board
 * (doc 149 §11): a `?display=N` canvas would race it for main's calls.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

const shell = vi.hoisted(() => ({ primary: true }));
vi.mock('../../lib/shellWindow', () => ({ isPrimaryShellWindow: () => shell.primary }));

import { BoardAgentActions } from './BoardAgentActions';
import { __resetAgentClients } from '../widgets/cartridgeAgentClients';
import { BOARD_CARTRIDGE_ID } from '../../../../shared/plugins/boardAgentActions';
import { ORB_CARTRIDGE_ID } from '../../../../shared/plugins/orbAgentActions';
import { orbSilent, setOrbQuiet, setOrbSinkReady } from '../shell/voice/orbSimState';
import type { BoardAgentProps } from './boardAgentHandlers';

type Fn = ReturnType<typeof vi.fn>;
const door = () => (window as unknown as { mnemo: { cartridgeAgent: { serve: Fn; onCall: Fn; callDone: Fn } } }).mnemo.cartridgeAgent;

const props: BoardAgentProps & { orbOpen: boolean; setOrbOpen: Fn } = {
  orbOpen: false, setOrbOpen: vi.fn(),
  widgets: [], maximizedId: null, unlocked: true,
  desktops: { desktops: [], activeId: 'main', switchTo: vi.fn(), createNew: vi.fn(), rename: vi.fn() },
  openWidget: vi.fn(), closeWidget: vi.fn(), organizeGrid: vi.fn(), fitAll: vi.fn(),
};

beforeEach(() => {
  door().serve = vi.fn();
  door().onCall = vi.fn(() => () => {});
});
afterEach(() => { cleanup(); __resetAgentClients(); setOrbSinkReady(false); setOrbQuiet(false); });

describe('BoardAgentActions', () => {
  it('the primary window serves the board, and withdraws when it goes', () => {
    shell.primary = true;
    const r = render(<BoardAgentActions {...props} />);
    expect(door().serve).toHaveBeenCalledWith(expect.objectContaining({ cartridgeId: BOARD_CARTRIDGE_ID }));
    r.unmount();
    expect(door().serve).toHaveBeenCalledWith({ cartridgeId: BOARD_CARTRIDGE_ID, actions: [] });
    expect(door().serve).toHaveBeenCalledWith({ cartridgeId: ORB_CARTRIDGE_ID, actions: [] });
  });

  it('a second screen never serves it', () => {
    shell.primary = false;
    render(<BoardAgentActions {...props} />);
    expect(door().serve).not.toHaveBeenCalled();
  });

  it('opens the orb quietly for an agent, and its closing clears the quiet (doc 149 §18)', async () => {
    shell.primary = true;
    let onCall: ((req: { callId: string; cartridgeId: string; action: string; args: unknown }) => void) | null = null;
    door().onCall = vi.fn((fn) => { onCall = fn; return () => {}; });
    door().callDone = vi.fn();
    const setOrbOpen = vi.fn(() => setOrbSinkReady(true));
    render(<BoardAgentActions {...props} setOrbOpen={setOrbOpen} />);
    expect(door().serve).toHaveBeenCalledWith({ cartridgeId: ORB_CARTRIDGE_ID, actions: ['open', 'close'] });
    onCall!({ callId: 'c1', cartridgeId: ORB_CARTRIDGE_ID, action: 'open', args: {} });
    await vi.waitFor(() => expect(door().callDone).toHaveBeenCalledWith(expect.objectContaining({ callId: 'c1', ok: true })));
    expect(setOrbOpen).toHaveBeenCalledWith(true);
    expect(orbSilent()).toBe(true);
    onCall!({ callId: 'c2', cartridgeId: ORB_CARTRIDGE_ID, action: 'close', args: {} });
    await vi.waitFor(() => expect(door().callDone).toHaveBeenCalledWith(expect.objectContaining({ callId: 'c2', ok: true })));
    expect(setOrbOpen).toHaveBeenLastCalledWith(false);
    expect(orbSilent()).toBe(false);
  });
});
