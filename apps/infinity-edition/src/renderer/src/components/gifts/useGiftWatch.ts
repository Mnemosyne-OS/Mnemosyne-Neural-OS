// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGiftWatch — noticing that a licence or credits arrived.
 *
 * The founder grants credits from the Console and airdrops licences on-chain,
 * and neither pushes anything: the recipient's app finds out by LOOKING. Until
 * now it only looked while the wallet widget was open, which is the one window
 * most people never open, so a gift landed and nobody was told.
 *
 * Mounted on the canvas rather than in the wallet, for the same reason the todo
 * alarms are (doc 96): a watcher that only runs while its own window is open is
 * a label, not a watcher.
 *
 * ⚠️ The licence read is CHEAP by construction: `license:status` is memoised in
 * main and takes the activation-token shortcut once a licence exists, so a
 * licensed machine stops touching the chain entirely. A failure is simply a
 * reading that did not happen: nothing is recorded, nothing is shown.
 *
 * The credits are not polled here any more (doc 284 §10 line 3): main owns the
 * balance, reads the gate on one cadence and pushes it, and this watcher
 * compares each figure it is handed (`useCreditBalance`). Main also carries the
 * old give-up: after three refusals in a row it slows down on its own.
 *
 * @module components/gifts/useGiftWatch
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getCreditBalanceState, subscribeCreditBalance, type CreditBalanceState } from '../../hooks/useCreditBalance';
import {
  licenseArrived, creditsArrived,
  readLastLicense, writeLastLicense, readLastCredits, writeLastCredits,
  readPurchaseStamp,
  PURCHASE_LICENSE_KEY, PURCHASE_CREDITS_KEY,
  type GiftEvent, type LicenseVerdict,
} from './giftWatchModel';

// ── Dev preview bus ─────────────────────────────────────────────────────────
// A module-level bus rather than a context, so the Developer page can raise a
// celebration without having to sit inside a provider. Same shape as
// devWorkSimulator, and like it the preview is unmistakable from the inside:
// the panel it raises is the real one, but nothing was measured to raise it.

type PreviewListener = (event: GiftEvent) => void;
const previewListeners = new Set<PreviewListener>();

/** Raise a celebration for a gift that did not arrive. Dev mode only. */
export function previewGift(event: GiftEvent): void {
  for (const fn of [...previewListeners]) fn(event);
}

export function onGiftPreview(fn: PreviewListener): () => void {
  previewListeners.add(fn);
  return () => { previewListeners.delete(fn); };
}

/** How often the watcher looks at the licence. A gift is not latency-sensitive. */
export const POLL_MS = 5 * 60_000;
/** Coming back to the app looks again, at most this often. */
export const FOCUS_THROTTLE_MS = 60_000;

export interface GiftWatch {
  /** The arrival to celebrate, or null. One at a time, oldest first. */
  current: GiftEvent | null;
  /** Called when the human closes the panel. */
  dismiss: () => void;
}

export function useGiftWatch(): GiftWatch {
  const [queue, setQueue] = useState<GiftEvent[]>([]);
  const lastFocusCheck = useRef(0);
  /** One look at a time: the read is awaited, and focus can fire during. */
  const looking = useRef(false);
  /** Still mounted. A look outstrips a close, and a window can be shut mid-await. */
  const alive = useRef(true);

  const look = useCallback(async () => {
    if (looking.current || !alive.current) return;
    looking.current = true;
    try {
      const now = Date.now();
      const found: GiftEvent[] = [];

      // ── The licence ──────────────────────────────────────────────────────
      try {
        const res = await window.mnemo?.license?.getStatus?.();
        // A failed read is not a verdict. Recording one would let a network
        // hiccup write 'inactive' over 'active' and celebrate on the way back.
        if (res?.success && res.data) {
          const verdict: LicenseVerdict = res.data.licensed ? 'active' : 'inactive';
          const event = licenseArrived({
            verdict,
            previous: readLastLicense(),
            purchaseOpenedAt: readPurchaseStamp(PURCHASE_LICENSE_KEY),
            nowMs: now,
          });
          // Recorded either way, and AFTER the decision: this is what makes the
          // next look a comparison instead of a first look.
          writeLastLicense(verdict);
          if (event) found.push(event);
        }
      } catch (err) {
        console.warn('[GiftWatch] licence read failed:', err);
      }

      // Closed while the read was in flight: the reading is still
      // RECORDED above (that is what makes the next look a comparison), only
      // the panel is not raised into a tree that is gone.
      if (found.length > 0 && alive.current) setQueue(prev => [...prev, ...found]);
    } finally {
      looking.current = false;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void look();
    const timer = setInterval(() => { void look(); }, POLL_MS);
    const onFocus = (): void => {
      const now = Date.now();
      if (now - lastFocusCheck.current < FOCUS_THROTTLE_MS) return;
      lastFocusCheck.current = now;
      void look();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [look]);

  // ── The credits ──────────────────────────────────────────────────────────
  // Every balance main pushes is compared with the last one recorded. A
  // failure (no account, offline) is not a reading: nothing is recorded.
  useEffect(() => {
    const onBalance = (b: CreditBalanceState): void => {
      if (!b.data || b.error || typeof b.data.grantedUsdMicro !== 'number') return;
      const granted = b.data.grantedUsdMicro;
      const event = creditsArrived({
        grantedMicro: granted,
        previousMicro: readLastCredits(),
        purchaseOpenedAt: readPurchaseStamp(PURCHASE_CREDITS_KEY),
        nowMs: Date.now(),
      });
      // Recorded either way, and AFTER the decision (same rule as the licence).
      writeLastCredits(granted);
      if (event) setQueue(prev => [...prev, event]);
    };
    const unsubscribe = subscribeCreditBalance(onBalance);
    // Another screen of this window may have the figure already.
    onBalance(getCreditBalanceState());
    return unsubscribe;
  }, []);

  const preview = useCallback((event: GiftEvent) => { setQueue(prev => [...prev, event]); }, []);

  // The Developer page raises previews through the module bus.
  useEffect(() => onGiftPreview(preview), [preview]);

  const dismiss = useCallback(() => { setQueue(prev => prev.slice(1)); }, []);

  return { current: queue[0] ?? null, dismiss };
}
