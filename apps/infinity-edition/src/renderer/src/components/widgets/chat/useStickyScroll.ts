// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStickyScroll — follow the stream only while the reader is already at the bottom.
 *
 * The chat used to scroll to the bottom on every `messages` change. During streaming
 * that is once per token, so starting to read a long answer was impossible: the view
 * yanked itself down under the reader's eyes. Scrolling up is an unambiguous statement
 * — "I am reading here" — and nothing should override it.
 *
 * So: stick while at the bottom, release the moment the reader scrolls away, re-stick
 * when they come back, and force it when they send a message (they want to see their
 * own turn). While released and content is still arriving, the caller shows a jump-back
 * affordance — silence would leave them wondering whether the answer stalled.
 *
 * @module chat/useStickyScroll
 */
import { useState, useEffect, useCallback, type RefObject } from 'react';

/** Slack, in pixels, for "close enough to the bottom to count as being there". */
const BOTTOM_THRESHOLD_PX = 80;

/** The scroll geometry this module needs — narrowed so it can be tested without a DOM. */
export interface ScrollGeometry {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * Distance in pixels between the current viewport bottom and the content bottom.
 *
 * @param el - Scroll geometry
 * @returns 0 when pinned to the bottom, growing as the reader scrolls up
 */
export function distanceFromBottom(el: ScrollGeometry): number {
  return Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight);
}

/**
 * Whether the view counts as "at the bottom", within a tolerance.
 *
 * The tolerance matters: sub-pixel layout, a growing last line, and a smooth-scroll
 * landing a few pixels short would each otherwise read as "the user scrolled away" and
 * silently stop following a stream they never left.
 *
 * @param el - Scroll geometry
 * @param threshold - Pixels of slack
 * @returns True when following should continue
 */
export function isAtBottom(el: ScrollGeometry, threshold = BOTTOM_THRESHOLD_PX): boolean {
  return distanceFromBottom(el) <= threshold;
}

export interface StickyScroll {
  /** True while the view follows new content. */
  stuck: boolean;
  /** Scroll to the newest content and resume following. */
  jumpToBottom: () => void;
  /** Force following again — for events the user initiated, like sending a message. */
  stick: () => void;
}

/**
 * Keeps a scroll container pinned to its newest content, unless the reader moved away.
 *
 * @param ref - The scrollable element
 * @param dep - Value that changes when new content arrives (the message list)
 * @returns Follow state and the controls to restore it
 */
export function useStickyScroll(ref: RefObject<HTMLDivElement | null>, dep: unknown): StickyScroll {
  const [stuck, setStuck] = useState(true);

  // The reader's own scrolling is the only thing that changes the mode. Programmatic
  // scrolls land at the bottom, so they re-assert "stuck" rather than fighting it.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = (): void => setStuck(isAtBottom(el));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [ref]);

  useEffect(() => {
    if (!stuck) return;
    const el = ref.current;
    if (!el) return;
    // Instant, not smooth: a smooth animation cannot keep up with token-rate updates and
    // ends up permanently chasing a target that has already moved.
    el.scrollTop = el.scrollHeight;
  }, [dep, stuck, ref]);

  const jumpToBottom = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setStuck(true);
  }, [ref]);

  const stick = useCallback(() => setStuck(true), []);

  return { stuck, jumpToBottom, stick };
}
