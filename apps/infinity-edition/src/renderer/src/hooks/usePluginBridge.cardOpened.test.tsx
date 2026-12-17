// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePluginBridge.cardOpened.test.tsx — a card opened from the canvas reaches
 * the cartridge that published it, and no other (doc 110, MnemoVulns).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { usePluginBridge } from './usePluginBridge';
import { COCKPIT_CARD_OPENED_EVENT } from '../components/canvas/cockpit/cockpitBridge';

const frame = () => {
  const el = document.createElement('iframe');
  el.src = 'http://localhost:5229/index.html';
  document.body.appendChild(el);
  const post = vi.spyOn(el.contentWindow!, 'postMessage');
  return { ref: { current: el }, post };
};
const opened = (post: { mock: { calls: unknown[][] } }) =>
  post.mock.calls.filter((c) => (c[0] as { event?: string })?.event === 'cockpit:card-opened').map((c) => (c[0] as { data: unknown }).data);

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('usePluginBridge — a card opened from the canvas', () => {
  it('tells the cartridge that published the card which card, and tells no other cartridge', () => {
    const mine = frame();
    const other = frame();
    renderHook(() => usePluginBridge('mnemo-vulns', mine.ref, true));
    renderHook(() => usePluginBridge('ariadne', other.ref, true));

    window.dispatchEvent(new CustomEvent(COCKPIT_CARD_OPENED_EVENT, { detail: { sourceId: 'mnemo-vulns', cardId: 'vulns:app-1' } }));

    expect(opened(mine.post)).toEqual([{ id: 'vulns:app-1' }]);
    expect(opened(other.post)).toEqual([]);
  });

  it('stops listening once the cartridge is gone', () => {
    const mine = frame();
    const { unmount } = renderHook(() => usePluginBridge('mnemo-vulns', mine.ref, true));
    unmount();
    window.dispatchEvent(new CustomEvent(COCKPIT_CARD_OPENED_EVENT, { detail: { sourceId: 'mnemo-vulns', cardId: 'vulns:app-1' } }));
    expect(opened(mine.post)).toEqual([]);
  });
});
