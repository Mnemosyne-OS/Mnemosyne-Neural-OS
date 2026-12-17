// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BridgeExplorer.test.tsx — the three states, the triage round-trip and the
 * explanation's cost line (doc 193 §2).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import BridgeExplorer from './BridgeExplorer';

const side = (label: string, vaultLabel = 'NOTES'): DreamBridgeSideView => ({
  id: 1, spine: 'IDEATIONAL', state: 'resolved', vault: vaultLabel, vaultLabel, label, candidates: 1,
});
const entry = (key: string, o: Partial<DreamBridgeEntryView> = {}): DreamBridgeEntryView => ({
  key, a: side(`${key} left`), b: side(`${key} right`, 'CODE'), resolution: 'resolved', sightings: 2,
  firstSeen: '2026-10-01T00:00:00Z', lastSeen: '2026-10-02T00:00:00Z', maxDbs: 0.002, cosine: 0.81,
  nearCopy: false, crossVault: true, ledgers: ['Ariadne'], status: 'new', optedOut: false, ...o,
});
const counts = (total: number) => ({
  total, rows: total, nearCopies: 0, optedOut: 0,
  byStatus: { new: total, seen: 0, kept: 0, pinned: 0, dismissed: 0 },
  byResolution: { resolved: total, inferred: 0, unresolved: 0 },
});
const route = { enabled: true, used: 3, cap: 20, model: 'local' as const, mode: 'local' as const, label: 'local' };

type Mock = ReturnType<typeof vi.fn>;
const dream = () => window.mnemo.dream as unknown as { listBridges: Mock; getBridge: Mock; setBridgeStatus: Mock; explainBridge: Mock };

beforeEach(() => {
  try { localStorage.clear(); } catch { /* jsdom storage unavailable: defaults apply */ }
  dream().listBridges.mockResolvedValue({
    success: true,
    data: { bridges: [entry('a__b'), entry('c__d', { status: 'dismissed' })], counts: counts(2), ledgers: [{ name: 'Ariadne', rows: 2, truncated: false }], unreadable: [], explain: route },
  });
  dream().setBridgeStatus.mockResolvedValue({ success: true, data: { changed: 1, counts: counts(2) } });
  dream().getBridge.mockImplementation(async ({ key }: { key: string }) => ({
    success: true,
    data: { bridge: entry(key, { status: 'seen' }), a: { text: 'full left text' }, b: { text: 'full right text' }, explanation: null, explain: route },
  }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('BridgeExplorer', () => {
  it('shows the loading state, then the list; a dismissed bridge is hidden but counted', async () => {
    render(<BridgeExplorer onClose={vi.fn()} />);
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
    expect(await screen.findByText('a__b left')).toBeTruthy();
    expect(screen.queryByText('c__d left')).toBeNull();
    expect(screen.getByText('1 dismissed')).toBeTruthy();
  });

  it('shows the error state with a retry', async () => {
    dream().listBridges.mockResolvedValueOnce({ success: false, error: 'locked' });
    render(<BridgeExplorer onClose={vi.fn()} />);
    expect(await screen.findByText(/locked/)).toBeTruthy();
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('a__b left')).toBeTruthy();
  });

  it('shows the empty state when the dream made nothing', async () => {
    dream().listBridges.mockResolvedValueOnce({ success: true, data: { bridges: [], counts: counts(0), ledgers: [], unreadable: [], explain: route } });
    render(<BridgeExplorer onClose={vi.fn()} />);
    expect(await screen.findByText(/No bridge yet/)).toBeTruthy();
  });

  it('opening a bridge shows both memories side by side and the cost of explaining', async () => {
    render(<BridgeExplorer onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('a__b left'));
    expect(await screen.findByText('full left text')).toBeTruthy();
    expect(screen.getByText('full right text')).toBeTruthy();
    expect(screen.getByText('Local model · free · 3/20 today')).toBeTruthy();
    expect(dream().getBridge).toHaveBeenCalledWith({ key: 'a__b' });
  });

  it('a status click is sent to main and a failed save is put back', async () => {
    render(<BridgeExplorer onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('a__b left'));
    await screen.findByText('full left text');
    dream().setBridgeStatus.mockResolvedValueOnce({ success: false, error: 'disk full' });
    const pinButtons = screen.getAllByText(/^Pinned/);
    fireEvent.click(pinButtons[pinButtons.length - 1]!);
    await waitFor(() => expect(dream().setBridgeStatus).toHaveBeenCalledWith({ keys: ['a__b'], status: 'pinned' }));
    expect(await screen.findByText(/disk full/)).toBeTruthy();
  });

  it('the explanation is asked once and shown', async () => {
    dream().explainBridge.mockResolvedValueOnce({
      success: true,
      data: { explanation: { kind: 'same_topic', text: 'Both talk about the sea.', model: 'local', modelLabel: 'qwen', inferred: false, lang: 'en', at: '2026-11-03T00:00:00Z' }, cached: false, used: 4, cap: 20 },
    });
    render(<BridgeExplorer onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('a__b left'));
    await screen.findByText('full left text');
    fireEvent.click(screen.getByText('Explain'));
    expect(await screen.findByText('Both talk about the sea.')).toBeTruthy();
    expect(dream().explainBridge).toHaveBeenCalledTimes(1);
    expect(dream().explainBridge.mock.calls[0]![0]).toMatchObject({ key: 'a__b', regenerate: false });
  });

  it('Escape and a click outside the panels close; a click inside does not', async () => {
    const onClose = vi.fn();
    render(<BridgeExplorer onClose={onClose} />);
    fireEvent.click(await screen.findByText('a__b left'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('bridges into a vault out of the dream are hidden, counted, and come back with their tile', async () => {
    dream().listBridges.mockResolvedValueOnce({
      success: true,
      data: {
        bridges: [entry('a__b'), entry('f__x', { optedOut: true })],
        counts: { ...counts(2), optedOut: 1 },
        ledgers: [{ name: 'Ariadne', rows: 2, truncated: false }], unreadable: [], explain: route,
      },
    });
    render(<BridgeExplorer onClose={vi.fn()} />);
    expect(await screen.findByText('a__b left')).toBeTruthy();
    expect(screen.queryByText('f__x left')).toBeNull();
    expect(screen.getByText('1 from vaults out of the dream')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Dream switched off/ }));
    expect(await screen.findByText('f__x left')).toBeTruthy();
  });

  it('no tile when no vault is out of the dream', async () => {
    render(<BridgeExplorer onClose={vi.fn()} />);
    await screen.findByText('a__b left');
    expect(screen.queryByRole('button', { name: /Dream switched off/ })).toBeNull();
  });

  it('K on the open bridge keeps it, and an unreadable database is named', async () => {
    dream().listBridges.mockResolvedValueOnce({
      success: true,
      data: { bridges: [entry('a__b')], counts: counts(1), ledgers: [{ name: 'Ariadne', rows: 1, truncated: false }], unreadable: ['Broken'], explain: route },
    });
    render(<BridgeExplorer onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('a__b left'));
    await screen.findByText('full left text');
    expect(screen.getByText('Not read: Broken')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => expect(dream().setBridgeStatus).toHaveBeenCalledWith({ keys: ['a__b'], status: 'kept' }));
  });
});
