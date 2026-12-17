// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ShellCardStack — the one place the shell's non-modal cards live.
 *
 * Two defects, one container.
 *
 * **They were invisible.** The governance question for a large ingest wave sat
 * at `bottom: 24, right: 24`, the corner nobody looks at while working, and
 * Tony's report on 2026-09-01 was literally "à chaque fois je la loupe". A
 * question that has to be answered before hundreds of files are embedded cannot
 * be parked where the eye never goes. It now arrives centred under the header.
 *
 * **They overlapped.** `IngestWavePrompt` and `TheiaGpuPrompt` were both
 * `position: absolute` at the SAME corner with the SAME `zIndex: 11000`, and
 * `UpdateDownloadCard` at 10990 under them: a downloading update while a wave
 * waited drew two cards on top of each other. Stacking is now the container's
 * job, and each card is an ordinary block that no longer knows where it is.
 *
 * It is also **movable** ("cette modale on la pose où l'on veut"), by its own
 * grip rather than by the cards, so a drag never fights a button. Whatever the
 * human does with it, {@link clampPosition} keeps a grabbable strip on screen,
 * on drop AND on every resize — a panel dropped near an edge of a maximised
 * window is off-screen in a restored one, with no gesture left to fix it.
 *
 * ⚠️ Still NON-MODAL, which is the whole governance tenet (doc 79): the memory
 * perceives, the human governs, so the question must never hold the app
 * hostage. Centred and visible is not the same as blocking, hence
 * `pointerEvents: none` on the container: everything around a card stays
 * clickable, only the cards themselves take the pointer.
 *
 * ## 2026-09-06 — the gesture that cost a frame every frame
 *
 * Field report: "déplacer la modale de travaux en cours fait tout ramer quand
 * l'embedding est lancé". Three costs were being paid on EVERY `pointermove`,
 * and the third is the one that hurts:
 *
 *  1. a React render of this container per move;
 *  2. `offsetWidth`/`offsetHeight` read inside the handler — a **forced
 *     synchronous layout**, taken right after the previous move dirtied the
 *     document, so the browser re-laid out the whole page (canvas, every open
 *     window, every cartridge iframe) before it could answer;
 *  3. the move itself written to `top`/`left`, which are layout properties: the
 *     page re-flows and repaints under a card carrying a 32px shadow, instead
 *     of the compositor moving a layer it already has.
 *
 * On an idle machine that is invisible. During a wave the renderer is already
 * re-rendering on every ingest event and the main process is answering IPC in
 * between, so the same gesture lands on a thread with nothing left to give.
 *
 * The gesture now: measure ONCE when it starts, then move the node with
 * `transform: translate3d(…)` written straight to the DOM at most once per
 * animation frame — no React render, no layout read, no reflow. React learns
 * the final position on drop, which is the only moment anything needs to be
 * remembered.
 *
 * 🪤 The inline transform has to be cleared BY HAND when the gesture ends.
 * React only writes `style.transform` when its own previous value differs from
 * the new one; it declared `none` before the drag and declares `none` after, so
 * it writes nothing and the imperative value survives — the card would snap
 * back to where the gesture started. {@link declaredTransform} is re-asserted
 * in a layout effect, before paint, so no frame ever shows the wrong place.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GripHorizontal } from 'lucide-react';
import { useNavSide } from '../../theme/useNavSide';
import {
  clampPosition, readCardPosition, writeCardPosition, type CardPosition,
} from './shellCardPosition';

import { stackTopPx } from './shellCardStackTop';

const STACK_WIDTH_PX = 380;

/** Movement, in px, before a press becomes a drag rather than a click. */
const DRAG_THRESHOLD_PX = 4;

/** What the render declares, and what a finished gesture must hand back. */
function declaredTransform(placed: boolean): string {
  return placed ? 'none' : 'translateX(-50%)';
}

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** The live gesture. Everything in here is read and written outside React. */
interface LiveDrag {
  /** Pointer offset inside the stack when the gesture began. */
  dx: number;
  dy: number;
  /** Where the node sits according to React, so the transform is a DELTA. */
  originX: number;
  originY: number;
  /** The stack's size, measured once — see the header note. */
  box: { width: number; height: number };
  /** Latest clamped target, painted on the next frame. */
  targetX: number;
  targetY: number;
  /**
   * A frame is already booked.
   *
   * 🪤 Separate from {@link LiveDrag.frame}. Deriving "is one booked" from the
   * id alone breaks the moment `requestAnimationFrame` runs its callback
   * synchronously (a stub, a polyfill): the callback clears the id BEFORE the
   * assignment that stores it, so the slot ends up holding an id for a frame
   * that already happened and no further move ever schedules another.
   */
  scheduled: boolean;
  /** Id of the booked frame, for cancelling it. */
  frame: number | null;
}

export default function ShellCardStack({ children }: { children: ReactNode }): React.JSX.Element {
  const { side } = useNavSide();
  const topPx = stackTopPx(side);
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<CardPosition | null>(() => readCardPosition(store()));
  const [dragging, setDragging] = useState(false);
  const live = useRef<LiveDrag | null>(null);
  /** Detaches the listeners of the gesture in flight, whatever ends it. */
  const releaseDrag = useRef<(() => void) | null>(null);

  const boxOf = useCallback(() => ({
    width: ref.current?.offsetWidth || STACK_WIDTH_PX,
    height: ref.current?.offsetHeight || 0,
  }), []);

  // A stored position is only valid against the window it was stored in. Check
  // it before the first paint so the card never flashes off-screen.
  useLayoutEffect(() => {
    setPos(prev => (prev === null ? null : clampPosition(prev, {
      width: window.innerWidth, height: window.innerHeight,
    }, boxOf(), topPx)));
  }, [topPx, boxOf]);

  useEffect(() => {
    const onResize = (): void => {
      setPos(prev => (prev === null ? null : clampPosition(prev, {
        width: window.innerWidth, height: window.innerHeight,
      }, boxOf(), topPx)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [topPx, boxOf]);

  const placed = pos !== null;

  // Hand the node back to the position React declares, once the gesture is over
  // — see the 🪤 in the header. Layout effect, so it lands before paint.
  useLayoutEffect(() => {
    if (dragging) return;
    const el = ref.current;
    if (el) el.style.transform = declaredTransform(placed);
  }, [dragging, placed, pos]);

  // Rule 10 / rule 13: a gesture interrupted by an unmount takes its listeners
  // and its pending frame with it.
  useEffect(() => () => {
    releaseDrag.current?.();
    releaseDrag.current = null;
  }, []);

  /**
   * Start moving the node, from a rect that has ALREADY been measured.
   *
   * The caller measures, because both entry points need the rect for their own
   * reasons and measuring twice would be the layout read this whole rewrite
   * removed.
   */
  const beginDrag = useCallback((rect: DOMRect, clientX: number, clientY: number): void => {
    const el = ref.current;
    if (!el) return;
    // A gesture already in flight is released rather than layered under this
    // one: two live drags means two sets of window listeners, and only the
    // last one is ever detached.
    releaseDrag.current?.();

    live.current = {
      dx: clientX - rect.left,
      dy: clientY - rect.top,
      originX: rect.left,
      originY: rect.top,
      box: { width: rect.width || STACK_WIDTH_PX, height: rect.height },
      targetX: rect.left,
      targetY: rect.top,
      scheduled: false,
      frame: null,
    };
    // Leave the centred default behind, at exactly the place the card is now:
    // React re-renders it to the same pixels, so nothing jumps.
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);

    const paint = (): void => {
      const d = live.current;
      if (!d) return;
      d.scheduled = false;
      const node = ref.current;
      if (!node) return;
      node.style.transform =
        `translate3d(${d.targetX - d.originX}px, ${d.targetY - d.originY}px, 0)`;
    };

    const onMove = (e: PointerEvent): void => {
      const d = live.current;
      if (!d) return;
      const next = clampPosition(
        { x: e.clientX - d.dx, y: e.clientY - d.dy },
        { width: window.innerWidth, height: window.innerHeight },
        d.box, topPx,
      );
      d.targetX = next.x;
      d.targetY = next.y;
      // At most one write per painted frame. Chromium already delivers
      // pointermove per frame, but a coalesced burst (or a synthetic one under
      // test) must not turn into several style writes.
      if (d.scheduled) return;
      d.scheduled = true;
      if (typeof requestAnimationFrame === 'function') d.frame = requestAnimationFrame(paint);
      else paint();
    };

    const finish = (): void => {
      const d = live.current;
      release();
      if (!d) return;
      if (d.scheduled && d.frame !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(d.frame);
      }
      live.current = null;
      setDragging(false);
      const dropped = { x: d.targetX, y: d.targetY };
      setPos(dropped);
      writeCardPosition(store(), dropped);
    };

    const release = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      releaseDrag.current = null;
    };

    releaseDrag.current = release;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }, [topPx]);

  const startDrag = (e: React.PointerEvent): void => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    // 🚨 The grip lives INSIDE the stack, so this same pointerdown bubbles to
    // `maybeStartDrag` and starts a SECOND gesture the moment the pointer
    // passes the threshold. That second one resets the target to the pickup
    // point — the card was committed back to where it was grabbed on drop —
    // and left the first gesture's listeners attached with nothing to detach
    // them. Caught by the unmount test, not by the eye: on screen the card
    // simply "snapped back sometimes".
    e.stopPropagation();
    beginDrag(rect, e.clientX, e.clientY);
  };

  /**
   * The gesture people actually make: grab the CARD and move it.
   *
   * A 46px grip is a prise nobody guesses, which is why the field report was
   * "on peut pas la déplacer" while the grip was sitting right there. So the
   * whole stack is draggable, with two rules that keep it from eating clicks:
   *
   *  - anything interactive is left alone. A pointerdown on the wave's
   *    "start now" must answer the question, not move the card;
   *  - the drag only begins past {@link DRAG_THRESHOLD_PX}. Under that, the
   *    press stays a press, so a click never turns into a one-pixel move.
   */
  const maybeStartDrag = (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [data-no-drag]')) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const origin = { x: e.clientX, y: e.clientY };
    const onMove = (m: PointerEvent): void => {
      if (Math.hypot(m.clientX - origin.x, m.clientY - origin.y) < DRAG_THRESHOLD_PX) return;
      cleanup();
      // The rect is the one measured at pointerdown: the node has not moved
      // since, and re-measuring here would be a layout read inside a move.
      beginDrag(rect, origin.x, origin.y);
    };
    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  /** Back to the default spot, and forget the stored one. */
  const reset = (): void => {
    setPos(null);
    writeCardPosition(store(), null);
  };

  // Every card in here returns null when it has nothing to say, so the stack is
  // usually empty, and a grip floating over an idle screen is a control for
  // nothing.
  //
  // 🪤 Counted, not MEASURED. The first version watched the slot's height with
  // a ResizeObserver, which is wrong twice: a card mid-transition has a real
  // presence and a height of 0, and a layout height is exactly the kind of
  // thing that is 0 everywhere except in a painted window — so the grip never
  // appeared under test, and the drag went to the field untested because of it.
  // A card that renders nothing contributes NO child element, which is the fact
  // we actually want and which is true in any renderer.
  const [hasContent, setHasContent] = useState(false);
  const slot = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    const sync = (): void => { setHasContent(el.childElementCount > 0); };
    sync();
    if (typeof MutationObserver === 'undefined') return;
    // A child card flipping from null to visible re-renders the CARD, never
    // this container, so there is no render of ours to hook onto.
    const mo = new MutationObserver(sync);
    mo.observe(el, { childList: true });
    return () => mo.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-testid="shell-card-stack"
      style={{
        position: 'absolute',
        ...(placed
          ? { top: pos.y, left: pos.x }
          : { top: topPx, left: '50%' }),
        transform: declaredTransform(placed),
        zIndex: 11000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        width: STACK_WIDTH_PX,
        maxWidth: '86vw',
        // The container spans the width of its widest card and would otherwise
        // swallow clicks meant for what is behind it. Cards opt back in.
        pointerEvents: 'none',
        // A drag in flight must not select the text it passes over.
        userSelect: dragging ? 'none' : undefined,
        // Promised only for the gesture: a permanent `will-change` keeps a
        // compositor layer alive for a card that is idle nearly all the time.
        willChange: dragging ? 'transform' : undefined,
      }}
      onPointerDown={maybeStartDrag}
    >
      {/* The grip. Its own strip rather than the card's header, so dragging can
          never start on a button — and it takes the pointer while the cards
          keep theirs. */}
      {hasContent && <div
        data-testid="shell-card-grip"
        onPointerDown={startDrag}
        onDoubleClick={reset}
        style={{
          pointerEvents: 'auto',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          // Wider than the first version: it is the visible sign that this
          // thing moves, for someone who has not tried dragging the card yet.
          width: 64, height: 15, marginBottom: -4,
          borderRadius: 7, cursor: dragging ? 'grabbing' : 'grab',
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-muted)', opacity: 0.85,
          // A pen or a touch drag must move the card, not scroll the shell.
          touchAction: 'none',
        }}
      >
        <GripHorizontal size={11} />
      </div>}
      <div ref={slot} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {children}
      </div>
    </div>
  );
}
