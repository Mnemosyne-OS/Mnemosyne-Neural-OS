// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardSettings.incidents.test.tsx — what Settings › Sentinel says about the
 * incidents of the night, and the way to the camera it lacks.
 *
 * 2026-11-14 (sentinel-incidents): the page reopens on the last tab visited,
 * often Watch, and nothing there said the night left incidents: no dot on the
 * Incidents tab, no number in the status card. Main counts the incidents since
 * the last arming and keeps the count after the disarm.
 * 2026-11-14 (renvois-sans-lien): « Camera: not allowed in Settings › Gestures »
 * was prose; it now comes with a button to that page's Camera tab.
 * Review of the pass, 2026-11-14: main's count never goes down, so the dot and
 * the line outlived « Delete all »; and an unread state said « not allowed ».
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import GuardSettings from './GuardSettings';
import { acceptGuardState, guardSnapshot } from '../../../lib/guard/guardState';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';

/** A fresh machine, as the shared mock answers it: disarmed, nothing counted. */
const BASE: GuardState = {
  phase: 'disarmed', rehearsal: false, since: null, exitEndsAt: null,
  telegram: 'no-assistant', cameraAllowed: false, lastSend: null, incidents: 0, appAudible: false,
  locked: false, earless: false, unlockBlockedUntil: null,
};

/** One incident as main lists it. */
const record = (id: string): GuardIncidentRecord => ({
  id, startedAt: Date.UTC(2026, 10, 14, 3, 12), peakDb: -21.5, triggers: [], clipMs: 0,
  triggerOffsetMs: 0, photos: 0, photoNote: null, rehearsal: true, keep: false, send: null, notSent: 'rehearsal',
});

const listIncidents = vi.mocked(window.mnemo.guard.listIncidents);

async function mount() {
  await act(async () => { render(<GuardSettings />); });
  await act(async () => {});
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  consumeSettingsDeepLink();
  listIncidents.mockResolvedValue({ success: true, data: [] });
  // The state store is module-wide: the next test starts from a quiet night.
  act(() => { acceptGuardState({ ...BASE }); });
});

// 🪤 FIRST in this file on purpose: the state store is module-wide, and it is
// `null` only until main's first answer, which the first mount asks for.
describe('Sentinel — a state nobody could read yet', () => {
  it('says nothing about the camera: neither « not allowed » nor a way to Gestures', async () => {
    expect(guardSnapshot()).toBeNull();
    vi.mocked(window.mnemo.guard.getState).mockReturnValueOnce(new Promise<never>(() => {}));
    const base = (await window.mnemo.guard.getSettings()).data!;
    vi.mocked(window.mnemo.guard.getSettings).mockResolvedValueOnce({ success: true, data: { ...base, video: true } });
    await mount();
    expect(guardSnapshot()).toBeNull();
    // The camera card is drawn (its watch-with-the-camera switch is on)…
    expect(screen.getByTestId('guard-video-card')).toBeInTheDocument();
    // …and says nothing it has not read.
    expect(screen.queryByTestId('guard-video-refused')).toBeNull();
    expect(screen.queryByTestId('guard-video-open-gestures')).toBeNull();
    expect(screen.queryByTestId('guard-status-open-gestures')).toBeNull();
  });
});

describe('Sentinel — the incidents since the arming', () => {
  it('a dot on the Incidents tab, a line in the status card, and a button that opens them', async () => {
    listIncidents.mockResolvedValue({ success: true, data: [record('a'), record('b'), record('c')] });
    await mount();
    await act(async () => { acceptGuardState({ ...BASE, incidents: 3 }); });

    expect(screen.getByTestId('guard-tab-incidents-badge')).toHaveAttribute('aria-label', 'Incidents since arming: 3');
    expect(screen.getByTestId('guard-status-incidents').textContent).toContain('Incidents since arming: 3');

    fireEvent.click(screen.getByRole('button', { name: 'See the incidents' }));
    expect(document.getElementById('guard-panel-incidents')).not.toHaveAttribute('hidden');
    expect(document.getElementById('guard-panel-watch')).toHaveAttribute('hidden');
  });

  it('no incident counted: no dot, no line', async () => {
    await mount();
    act(() => { acceptGuardState({ ...BASE }); });
    expect(screen.queryByTestId('guard-tab-incidents-badge')).toBeNull();
    expect(screen.queryByTestId('guard-status-incidents')).toBeNull();
  });

  it('« Delete all » takes the dot and the line away, though main still counts 3', async () => {
    listIncidents.mockResolvedValue({ success: true, data: [record('a'), record('b'), record('c')] });
    await mount();
    await act(async () => { acceptGuardState({ ...BASE, incidents: 3 }); });
    fireEvent.click(screen.getByRole('button', { name: 'See the incidents' }));

    listIncidents.mockResolvedValue({ success: true, data: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm: delete the 3 incidents' })); });

    await waitFor(() => expect(screen.getByText('No incident kept.')).toBeInTheDocument());
    expect(guardSnapshot()?.incidents).toBe(3);
    expect(screen.queryByTestId('guard-tab-incidents-badge')).toBeNull();
    expect(screen.queryByTestId('guard-status-incidents')).toBeNull();
  });

  it('a list that could not be read leaves main\'s count standing', async () => {
    listIncidents.mockResolvedValue({ success: false, error: 'DISK' });
    await mount();
    act(() => { acceptGuardState({ ...BASE, incidents: 2 }); });
    await waitFor(() => expect(screen.getByTestId('guard-status-incidents').textContent).toContain('Incidents since arming: 2'));
  });
});

describe('Sentinel — the camera it lacks', () => {
  it('refused: the sentence comes with a button to Gestures, Camera tab', async () => {
    await mount();
    act(() => { acceptGuardState({ ...BASE, cameraAllowed: false }); });
    fireEvent.click(screen.getByTestId('guard-status-open-gestures'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'gestures', tab: 'camera' });
    expect(screen.getByTestId('guard-status-open-gestures').textContent).toBe('Gestures');
  });

  it('allowed: no button, nothing to fix', async () => {
    await mount();
    act(() => { acceptGuardState({ ...BASE, cameraAllowed: true }); });
    expect(screen.queryByTestId('guard-status-open-gestures')).toBeNull();
  });
});
