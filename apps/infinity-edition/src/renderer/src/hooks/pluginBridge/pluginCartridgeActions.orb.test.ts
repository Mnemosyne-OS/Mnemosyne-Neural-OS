// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `orb.summon` — a cartridge hands the voice to the orb (doc 123: the
 * microphone stays with the host). Ungated, so the gesture IS the safety, and
 * the cartridge learns whether a canvas actually heard it.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cartridgeActions, nameTheAttachment } from './pluginCartridgeActions';
import { ORB_SUMMON_EVENT, type OrbSummonDetail } from '../../lib/keybindings';
import { attachOrb, detachOrb, orbAttachment, ORB_RELEASE_APP_EVENT } from '../../components/shell/floatingOrb/orbAttachStore';

const handler = cartridgeActions['orb.summon']!.handler;

let stop: (() => void) | null = null;
afterEach(() => { stop?.(); stop = null; detachOrb(); });

/** Answers the summon the way the canvas does. */
function canvasAnswers() {
  const seen: OrbSummonDetail[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<OrbSummonDetail>).detail; seen.push(d); d.outcome = 'summoned'; };
  window.addEventListener(ORB_SUMMON_EVENT, on);
  stop = () => window.removeEventListener(ORB_SUMMON_EVENT, on);
  return seen;
}

describe('orb.summon', () => {
  it('refuses a call that did not follow a click in the frame, before the canvas hears it', async () => {
    const seen = canvasAnswers();
    await expect(handler({ pluginId: 'p1', payload: {} })).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(seen).toHaveLength(0);
  });

  it('brings the orb and says so', async () => {
    const seen = canvasAnswers();
    await expect(handler({ pluginId: 'p2', payload: {}, fromFocusedFrame: true })).resolves.toEqual({ summoned: true });
    expect(seen[0]).toMatchObject({ pluginId: 'p2' });
  });

  it('says nobody heard it when no canvas is listening, never « summoned »', async () => {
    await expect(handler({ pluginId: 'p3', payload: {}, fromFocusedFrame: true })).rejects.toThrow('ORB_UNHEARD');
    expect(orbAttachment()).toBeNull();
  });

  it('attaches her to the app that called, and the rail’s button frees her', async () => {
    canvasAnswers();
    await handler({ pluginId: 'p4', payload: {}, fromFocusedFrame: true });
    expect(orbAttachment()?.appId).toBe('p4');
    window.dispatchEvent(new CustomEvent(ORB_RELEASE_APP_EVENT));
    expect(orbAttachment()).toBeNull();
  });

  describe('the chip says the app’s name', () => {
    const installed = (plugins: unknown) => vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins } as never);

    it('reads the display name after she came', async () => {
      installed([{ id: 'p5', manifest: { name: '@x/p5', displayName: "God's Eye View" } }]);
      attachOrb('p5', 'p5');
      await nameTheAttachment('p5');
      expect(orbAttachment()).toEqual({ appId: 'p5', name: "God's Eye View" });
    });

    it('an unread catalogue leaves the id, never an empty chip', async () => {
      vi.mocked(window.mnemo.plugins.getInstalled).mockRejectedValue(new Error('down'));
      attachOrb('p6', 'p6');
      await nameTheAttachment('p6');
      expect(orbAttachment()).toEqual({ appId: 'p6', name: 'p6' });
    });

    it('a × before the name arrives is final: she is not attached again', async () => {
      installed([{ id: 'p7', manifest: { displayName: 'Seven' } }]);
      attachOrb('p7', 'p7');
      const naming = nameTheAttachment('p7');
      detachOrb();
      await naming;
      expect(orbAttachment()).toBeNull();
    });
  });
});
