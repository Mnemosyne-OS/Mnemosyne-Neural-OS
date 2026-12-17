// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardVideoCard.test.tsx — the camera Sentinel would watch with.
 *
 * 2026-11-14 (renvois-sans-lien): « The camera is not allowed in Settings ›
 * Gestures » was prose, so the person had to leave Sentinel and find the page
 * and its tab in the rail. The sentence now comes with a button to that tab.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import GuardVideoCard from './GuardVideoCard';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../../lib/settingsDeepLink';

afterEach(() => { cleanup(); consumeSettingsDeepLink(); });

async function settings(): Promise<GuardSettings> {
  const res = await window.mnemo.guard.getSettings();
  return { ...res.data!, video: true };
}

describe('GuardVideoCard', () => {
  it('camera not allowed: a button opens Gestures on its Camera tab', async () => {
    render(<GuardVideoCard settings={await settings()} onSave={vi.fn()} armed={false} cameraAllowed={false} />);
    expect(screen.getByTestId('guard-video-refused')).toBeInTheDocument();
    const open = screen.getByTestId('guard-video-open-gestures');
    expect(open.textContent).toBe('Gestures');
    fireEvent.click(open);
    expect(peekSettingsDeepLink()).toEqual({ page: 'gestures', tab: 'camera' });
  });

  it('camera allowed: neither the sentence nor the button', async () => {
    render(<GuardVideoCard settings={await settings()} onSave={vi.fn()} armed={false} cameraAllowed />);
    expect(screen.queryByTestId('guard-video-refused')).toBeNull();
    expect(screen.queryByTestId('guard-video-open-gestures')).toBeNull();
  });

  // Review of the pass, 2026-11-14: an unread Sentinel state reached the card
  // as « false », so it said « not allowed » with a button to fix it.
  it('camera state not read: says nothing about it, and offers no way to fix it', async () => {
    render(<GuardVideoCard settings={await settings()} onSave={vi.fn()} armed={false} cameraAllowed={null} />);
    expect(screen.queryByTestId('guard-video-refused')).toBeNull();
    expect(screen.queryByTestId('guard-video-open-gestures')).toBeNull();
  });
});
