// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FreeAgentMemory.test.tsx — « tout est à l'arrêt, libérer la mémoire ? » (doc 110 §13.1).
 *
 * What would look like a working feature and is not: a press that kills
 * straight away (the human never saw the warning), an offer drawn while an
 * agent says it is working, and a scan that finds nothing but still asks.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import FreeAgentMemory from './FreeAgentMemory';
import FinishedDock from './FinishedCardsDock';
import { resetFinishedDockPositionForTests } from './useFinishedDockPosition';

const api = () => window.mnemo.cockpit as unknown as {
  agentMemoryScan: ReturnType<typeof vi.fn>; agentMemoryFree: ReturnType<typeof vi.fn>;
};

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('FreeAgentMemory', () => {
  beforeEach(() => {
    api().agentMemoryScan.mockReset().mockResolvedValue({ success: true, data: { sessions: 3, busy: 1, hosts: 4, bytes: 500 * 1048576 } });
    api().agentMemoryFree.mockReset().mockResolvedValue({ success: true, data: { sessions: 3, busy: 1, hosts: 4, bytes: 480 * 1048576 } });
  });

  it('measures first, and kills nothing until « Libérer » is pressed', async () => {
    const { container } = render(<FreeAgentMemory waiting={2} fs={12} />);
    fireEvent.click(container.querySelector('[data-cockpit-free-memory] button')!);
    await flush();
    expect(api().agentMemoryScan).toHaveBeenCalledTimes(1);
    expect(api().agentMemoryFree).not.toHaveBeenCalled();
    const dialog = container.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('500');
    // The waiting cards and the kept busy session are both named.
    expect(dialog.querySelectorAll('p').length).toBe(4);

    fireEvent.click(container.querySelector('[data-cockpit-free-memory-go]')!);
    await flush();
    expect(api().agentMemoryFree).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('480');
  });

  it('cancel kills nothing', async () => {
    const { container } = render(<FreeAgentMemory waiting={0} fs={12} />);
    fireEvent.click(container.querySelector('[data-cockpit-free-memory] button')!);
    await flush();
    const buttons = container.querySelectorAll('[role="alertdialog"] button');
    fireEvent.click(buttons[0]!);
    expect(api().agentMemoryFree).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('says there is nothing to free instead of asking about zero', async () => {
    api().agentMemoryScan.mockResolvedValue({ success: true, data: { sessions: 0, busy: 0, hosts: 0, bytes: 0 } });
    const { container } = render(<FreeAgentMemory waiting={0} fs={12} />);
    fireEvent.click(container.querySelector('[data-cockpit-free-memory] button')!);
    await flush();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(container.querySelector('[data-cockpit-free-memory-go]')).toBeNull();
  });

  it('draws nothing off Windows', () => {
    const w = window.mnemo.window as { platform: string };
    const was = w.platform;
    w.platform = 'darwin';
    try {
      const { container } = render(<FreeAgentMemory waiting={0} fs={12} />);
      expect(container.querySelector('[data-cockpit-free-memory]')).toBeNull();
    } finally {
      w.platform = was;
    }
  });
});

describe('the dock offers it only when no agent is working', () => {
  beforeEach(() => resetFinishedDockPositionForTests());

  const openDock = (agents: { working: number; waiting: number }) => {
    const r = render(<FinishedDock entries={[]} includeKept={false} agents={agents} />);
    fireEvent.click(r.container.querySelector('[data-cockpit-finished-dock]')!);
    return r.container;
  };

  it('offers it when every agent is at rest', () => {
    expect(openDock({ working: 0, waiting: 1 }).querySelector('[data-cockpit-free-memory]')).not.toBeNull();
  });

  it('does not offer it while one says working', () => {
    expect(openDock({ working: 1, waiting: 0 }).querySelector('[data-cockpit-free-memory]')).toBeNull();
  });
});
