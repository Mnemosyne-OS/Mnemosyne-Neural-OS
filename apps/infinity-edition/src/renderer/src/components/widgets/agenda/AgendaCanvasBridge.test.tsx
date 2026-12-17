// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * X11 (doc 154 lot 3): the canvas bridge mounts the assistant's day — the
 * briefing and « do not disturb » — on the primary window, and only there.
 * The heavy chunks are replaced by markers: what is checked is the mount.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

let primary = true;
vi.mock('../../../lib/shellWindow', () => ({ isPrimaryShellWindow: () => primary }));
vi.mock('./DailyAssistantCanvas', () => ({ default: ({ enabled }: { enabled: boolean }) => <div data-testid="daily-layer">{String(enabled)}</div> }));
vi.mock('./MeetingPrepCanvas', () => ({ default: () => null }));
vi.mock('./useAgendaAlarms', () => ({ useAgendaAlarms: () => ({ ringing: [], now: 0 }) }));
vi.mock('./agendaBridge', () => ({ useAgendaExternalBridge: () => {} }));
vi.mock('./agendaOpBridge', () => ({ useAgendaOpBridge: () => {} }));

import AgendaCanvasBridge from './AgendaCanvasBridge';

describe('AgendaCanvasBridge', () => {
  it('X11: mounts the assistant\'s day on the primary window', async () => {
    primary = true;
    render(<AgendaCanvasBridge />);
    await waitFor(() => expect(screen.getByTestId('daily-layer').textContent).toBe('true'));
  });

  it('never on a secondary window', async () => {
    primary = false;
    render(<AgendaCanvasBridge />);
    await new Promise((r) => setTimeout(r, 40));
    expect(screen.queryByTestId('daily-layer')).toBeNull();
  });
});
