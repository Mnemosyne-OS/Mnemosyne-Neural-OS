// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useEmbedPause — while the arcade is on (or the orb's continuous listen, doc
 * 31 §14.6), vectorisation is held, and the holder knows whether an embedding
 * is still in flight (main/models/embedPause).
 *
 * Field report (2026-09-30): "if a vectorisation is running, pause it while
 * we play; if one is in flight, the game can't start, wait for the embedding".
 *
 * - `active` true: asks main to hold new vectorisations, and renews the hold
 *   every RENEW_MS (main lets go by itself 90 s after the last renewal, so a
 *   window that dies never leaves vectorisation stopped).
 * - `active` false, or unmount: lets go at once.
 * - The returned ref says whether an embedding is in flight RIGHT NOW. 🎭 An
 *   answer that cannot be had (no bridge, a failed call) is "not busy": the
 *   game never stays locked on a question nobody could answer.
 */
import { useEffect, useRef, type MutableRefObject } from 'react';

/** How often the hold is renewed while the game is on (main's lease is 90 s). */
export const RENEW_MS = 30_000;

type Bridge = {
  embedState?: () => Promise<{ success: boolean; data?: { busy: boolean; paused: boolean }; error?: string }>;
  setEmbedPause?: (on: boolean) => Promise<{ success: boolean; error?: string }>;
  onEmbedState?: (cb: (s: { busy: boolean; paused: boolean }) => void) => () => void;
};

function bridge(): Bridge | null {
  const m = (globalThis as { window?: { mnemo?: { model?: Bridge } } }).window?.mnemo?.model;
  return m ?? null;
}

/**
 * Holds vectorisation while `active`; returns whether an embedding is in flight.
 *
 * Second holder (doc 31 §14.6): the orb's continuous listen, so Whisper does
 * not share the GPU with a DocWatch batch. ⚠️ Main keeps ONE lease for both:
 * the one that lets go lets the other's go too, until its next renewal (30 s).
 *
 * @param who - Who holds it, said in the console lines
 */
export function useEmbedPause(active: boolean, who = 'arcade'): MutableRefObject<boolean> {
  const busyRef = useRef(false);
  useEffect(() => {
    const b = bridge();
    if (!active || !b?.setEmbedPause) {
      busyRef.current = false;
      return;
    }
    let alive = true;
    // Every call is wrapped: a bridge that answers nothing (a reset mock, an
    // old preload) must not throw out of an effect, least of all its cleanup.
    const hold = () => {
      Promise.resolve().then(() => b.setEmbedPause?.(true)).then((r) => {
        if (r && !r.success) console.warn(`[${who}] vectorisation could not be paused:`, r.error);
      }).catch((err: unknown) => console.warn(`[${who}] vectorisation could not be paused:`, err));
    };
    hold();
    const renew = setInterval(hold, RENEW_MS);
    const off = b.onEmbedState?.((s) => { if (alive) busyRef.current = s.busy; });
    const unsubscribe = typeof off === 'function' ? off : null;
    Promise.resolve().then(() => b.embedState?.()).then((r) => {
      if (alive && r?.success && r.data) busyRef.current = r.data.busy;
    }).catch((err: unknown) => console.warn(`[${who}] could not read whether an embedding is running:`, err));
    return () => {
      alive = false;
      clearInterval(renew);
      unsubscribe?.();
      busyRef.current = false;
      Promise.resolve().then(() => b.setEmbedPause?.(false))
        .catch((err: unknown) => console.warn(`[${who}] vectorisation could not be resumed:`, err));
    };
  }, [active, who]);
  return busyRef;
}
