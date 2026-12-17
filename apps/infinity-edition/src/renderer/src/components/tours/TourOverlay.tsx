// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TourOverlay — one running tour: the spotlight, its bubble and the ghost
 * cursor, over the real interface (doc 247 §2-§3).
 *
 * - The hole is re-measured every frame (the dock lens, the tools fold and an
 *   opening menu all move it); the rAF is cancelled on every step change and
 *   on unmount.
 * - Four bands block every click outside the hole; the hole itself lets real
 *   clicks through to whatever is under it.
 * - Fail open: no target after {@link MISSING_AFTER_MS}, no veil at all, and the
 *   bubble says so in the middle of the screen.
 * - The rail is held out for the whole tour and its menu closed at the end,
 *   through `mnemo:tour-rail` (the ghost never writes, never fakes a pointer).
 *
 * @module components/tours/TourOverlay
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { useReducedMotion } from '../shell/nav/dockLensPrefs';
import { glassBtn } from '../ui/planDialogStyles';
import GhostCursor from './GhostCursor';
import { sendRailCommand } from '../../lib/tours/tourEvents';
import { TOURS } from '../../lib/tours/menuTours';
import {
  awaitStep, initialTourState, tourReducer, type AwaitState, type Tour, type TourStep,
} from '../../lib/tours/tourMachine';
import { aimPoint, gapPoint, onScreen, placeBubble, unionBox, veilBands, type Box } from '../../lib/tours/tourGeometry';

/** A step whose target never shows up drops its veil after this long. */
const MISSING_AFTER_MS = 1500;
/** The ghost's glide from one point to the next. */
const TRAVEL_MS = 700;
/** How long a press is shown. */
const PRESS_MS = 520;
/** The bubble's width; its height is measured. */
const BUBBLE_W = 300;
/** Above every menu of the shell (the display picker portals at 999999). */
const Z = 2147483000;

const VEIL_BG = 'color-mix(in srgb, var(--bg-void) 72%, transparent)';

const accentBtn: CSSProperties = {
  ...glassBtn,
  background: 'color-mix(in srgb, var(--accent) 24%, transparent)',
  border: '1px solid color-mix(in srgb, var(--accent) 60%, transparent)',
};

/** `querySelector` that never throws: a bad selector in a tour is a missing target, not a crash. */
function query(selector: string): Element | null {
  try { return document.querySelector(selector); }
  catch (err) { console.warn('[tour] invalid selector', selector, err); return null; }
}

function queryNth(selector: string, nth: number): Element | null {
  try { return document.querySelectorAll(selector)[nth] ?? null; }
  catch (err) { console.warn('[tour] invalid selector', selector, err); return null; }
}

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.round(a.left) === Math.round(b.left) && Math.round(a.top) === Math.round(b.top)
    && Math.round(a.width) === Math.round(b.width) && Math.round(a.height) === Math.round(b.height);
}

function px(b: Box): CSSProperties {
  return { left: b.left, top: b.top, width: b.width, height: b.height };
}

interface Props {
  tour: Tour;
  onExit: () => void;
  /** The end card's « next tour » button. */
  onStartTour: (tourId: string) => void;
}

/**
 * One running tour over the real interface: the spotlight, its bubble and the ghost cursor.
 * While a target is measured, four bands block clicks outside the hole.
 * Without a target there is no veil, and after 1.5 s the bubble says the target is missing.
 */
export default function TourOverlay({ tour, onExit, onStartTour }: Props) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [state, dispatch] = useReducer(tourReducer, tour, initialTourState);
  const step: TourStep | null = state.finished ? null : (tour.steps[state.index] ?? null);

  const [hole, setHole] = useState<Box | null>(null);
  const [vp, setVp] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [missing, setMissing] = useState(false);
  const [ghost, setGhost] = useState(() => ({
    x: window.innerWidth / 2, y: window.innerHeight / 2, visible: false, pressing: false,
  }));
  /** Bumped by « Revoir »: replays the step's ghost. */
  const [replay, setReplay] = useState(0);

  // The rail stays out for the whole tour (folded, it is inert and off screen),
  // and whatever menu a step opened is closed on the way out.
  useEffect(() => {
    sendRailCommand({ type: 'hold', on: true });
    return () => {
      sendRailCommand({ type: 'close-menu' });
      sendRailCommand({ type: 'hold', on: false });
    };
  }, []);

  // ── The hole: measured every frame; « À toi » checked on the same frame ──
  useEffect(() => {
    if (!step) { setHole(null); setMissing(false); return undefined; }
    let raf = 0;
    // 🪤 `undefined`, not `null`: the first frame of a step must always write.
    // Starting from `null`, a step whose target is missing compared null to
    // null and kept the PREVIOUS step's hole, veil and all, over the wrong place.
    let last: Box | null | undefined;
    let lastVpKey = '';
    let missingNow = false;
    let awaiting: AwaitState = { armed: false, met: false };
    const startedAt = performance.now();
    setMissing(false);
    const frame = () => {
      const vpNow = { width: window.innerWidth, height: window.innerHeight };
      const vpKey = `${vpNow.width}x${vpNow.height}`;
      if (vpKey !== lastVpKey) { lastVpKey = vpKey; setVp(vpNow); }
      const boxes: Box[] = [];
      for (const sel of step.targets) {
        const el = query(sel);
        if (el) boxes.push(boxOf(el));
      }
      const next = unionBox(boxes, vpNow);
      if (last === undefined || !sameBox(next, last)) { last = next; setHole(next); }
      const shouldMiss = next === null && performance.now() - startedAt > MISSING_AFTER_MS;
      if (shouldMiss !== missingNow) { missingNow = shouldMiss; setMissing(shouldMiss); }
      if (step.awaitSelector) {
        awaiting = awaitStep(awaiting, query(step.awaitSelector) !== null);
        if (awaiting.met) { dispatch({ type: 'next' }); return; }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  // ── The ghost: glide to the target, press, ask the rail ──
  useEffect(() => {
    if (!step) { setGhost(g => ({ ...g, visible: false, pressing: false })); return undefined; }
    if (step.rail === 'close-menu') sendRailCommand({ type: 'close-menu' });
    if (step.ghost === 'none') { setGhost(g => ({ ...g, visible: false, pressing: false })); return undefined; }
    const travel = reduced ? 0 : TRAVEL_MS;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(setTimeout(fn, ms)); };
    const begin = performance.now();
    const aimAt = (anchor: Element) => {
      const box = boxOf(anchor);
      if (step.aim !== 'gap') return aimPoint(box);
      return gapPoint(box, [...anchor.querySelectorAll('button')].map(boxOf));
    };
    let previous: Box | null = null;

    const go = () => {
      const anchor = query(step.targets[0] ?? '');
      const box = anchor ? boxOf(anchor) : null;
      // 🪤 Wait for the target to be on screen AND still: a folded rail starts
      // its 250 ms slide when the tour holds it, and a ghost aimed at the first
      // rect read flew off screen and opened the menu there.
      const vpNow = { width: window.innerWidth, height: window.innerHeight };
      const settled = !!box && onScreen(box, vpNow) && previous !== null && sameBox(box, previous);
      previous = box;
      if (!anchor || !settled) {
        if (performance.now() - begin < MISSING_AFTER_MS) later(go, 100);
        else setGhost(g => ({ ...g, visible: false, pressing: false }));
        return;
      }
      const first = aimAt(anchor);
      setGhost(g => ({ ...g, x: first.x, y: first.y, visible: true, pressing: false }));
      if (step.ghost === 'point') return;

      later(() => {
        // Re-measured at the press: the lens or a fold may have moved it during the glide.
        const p = aimAt(anchor);
        setGhost(g => ({ ...g, x: p.x, y: p.y, pressing: true }));
        if (step.rail === 'open-item-menu') {
          const itemId = anchor.getAttribute('data-nav-item');
          if (itemId) sendRailCommand({ type: 'open-menu', kind: 'item', itemId, x: p.x, y: p.y });
          else console.warn('[tour] the app to right-click carries no data-nav-item');
        } else if (step.rail === 'open-dock-menu') {
          sendRailCommand({ type: 'open-menu', kind: 'dock', x: p.x, y: p.y });
        }
        if (step.ghost === 'drag' && step.dragTo) {
          const to = queryNth(step.dragTo.selector, step.dragTo.nth);
          if (to) {
            const q = aimPoint(boxOf(to));
            later(() => setGhost(g => ({ ...g, x: q.x, y: q.y })), PRESS_MS / 2);
          }
          later(() => setGhost(g => ({ ...g, pressing: false })), PRESS_MS / 2 + travel + 200);
          return;
        }
        later(() => setGhost(g => ({ ...g, pressing: false })), PRESS_MS);
      }, travel + 80);
    };
    go();
    return () => { timers.forEach(clearTimeout); };
  }, [step, reduced, replay]);

  // ── Keys: Escape leaves, arrows walk. Never while the person types. ──
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing) return;
      if (e.key === 'Escape') { onExitRef.current(); return; }
      // A modified arrow is someone else's shortcut (Ctrl+Alt+→ = next desktop,
      // Alt+← = view back): it must reach them, not walk the tour.
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); dispatch({ type: 'next' }); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); dispatch({ type: 'prev' }); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // ── The bubble's height, so it can be placed beside the hole ──
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [bubbleH, setBubbleH] = useState(160);
  // Re-read whenever what the bubble says changes: the step, the end card,
  // the missing sentence, the language.
  useLayoutEffect(() => {
    const h = bubbleRef.current?.offsetHeight ?? 0;
    setBubbleH(prev => (h > 0 && h !== prev ? h : prev));
  }, [state, missing, t]);

  const showVeil = step !== null && hole !== null && !missing;
  const bands = showVeil && hole ? veilBands(hole, vp) : [];
  const pos = placeBubble(showVeil ? hole : null, { width: BUBBLE_W, height: bubbleH }, vp);
  const nextTour = tour.nextTourId ? TOURS[tour.nextTourId] : undefined;
  const isLast = state.index >= state.total - 1;
  const glide = reduced ? 'none' : 'left 200ms ease, top 200ms ease, width 200ms ease, height 200ms ease';

  /**
   * 🚨 Portalled to <body>: mounted inside the canvas, a `transform` or a
   * stacking context on any ancestor would re-anchor `position: fixed` and
   * trap the veil under the rail. And a portal still bubbles React events
   * through its React parents (the canvas: pan, plane menu, zoom), so every
   * press, right-click and wheel on the tour's own surfaces stops here.
   */
  const stop = (e: SyntheticEvent) => { e.stopPropagation(); };
  return createPortal(
    <div
      data-tour-ui=""
      style={{ display: 'contents' }}
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={stop}
      onWheel={stop}
    >
      {bands.map((b, i) => (
        <div
          key={i}
          data-tour-ui=""
          data-testid="tour-veil"
          onContextMenu={e => e.preventDefault()}
          style={{ position: 'fixed', ...px(b), background: VEIL_BG, zIndex: Z, pointerEvents: 'auto' }}
        />
      ))}
      {showVeil && hole && (
        <div
          data-tour-ui=""
          data-testid="tour-ring"
          aria-hidden
          style={{
            position: 'fixed', ...px(hole), boxSizing: 'border-box', borderRadius: 12,
            border: '2px solid var(--accent)',
            boxShadow: '0 0 0 4px color-mix(in srgb, var(--accent) 22%, transparent)',
            pointerEvents: 'none', zIndex: Z + 1, transition: glide,
          }}
        />
      )}

      <GhostCursor
        x={ghost.x}
        y={ghost.y}
        visible={ghost.visible && step !== null && !missing}
        pressing={ghost.pressing}
        rightButton={step?.ghost === 'right-click'}
        travelMs={reduced ? 0 : TRAVEL_MS}
      />

      <div
        ref={bubbleRef}
        data-tour-ui=""
        data-testid="tour-bubble"
        role="dialog"
        aria-label={t(tour.titleKey)}
        style={{
          position: 'fixed', left: pos.left, top: pos.top, width: BUBBLE_W, boxSizing: 'border-box',
          zIndex: Z + 2, padding: '14px 16px', borderRadius: 12,
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-panel)', color: 'var(--text-primary)',
          display: 'flex', flexDirection: 'column', gap: 8,
          transition: reduced ? 'none' : 'left 200ms ease, top 200ms ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-muted)' }}>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t(tour.titleKey)}
          </span>
          {step && <span data-testid="tour-counter">{t('tour.counter', { n: state.index + 1, total: state.total })}</span>}
          <button
            type="button"
            data-testid="tour-exit"
            onClick={onExit}
            aria-label={t('tour.exit')}
            title={t('tour.exit')}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14, padding: 2, lineHeight: 1 }}
          >✕</button>
        </div>

        {step ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{t(step.titleKey)}</div>
            <div data-testid="tour-body" style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
              {missing ? t('tour.missing') : t(step.bodyKey)}
            </div>
            {step.awaitSelector && !missing && (
              <div data-testid="tour-waiting" style={{ fontSize: 12, color: 'var(--accent)' }}>{t('tour.waiting')}</div>
            )}
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              {state.index > 0 && (
                <button type="button" data-testid="tour-prev" onClick={() => dispatch({ type: 'prev' })} style={glassBtn}>
                  {t('tour.prev')}
                </button>
              )}
              {step.ghost !== 'none' && !missing && (
                <button type="button" data-testid="tour-replay" onClick={() => setReplay(r => r + 1)} style={glassBtn}>
                  {t('tour.replay')}
                </button>
              )}
              <span style={{ flex: 1 }} />
              <button type="button" data-testid="tour-next" onClick={() => dispatch({ type: 'next' })} style={accentBtn}>
                {step.awaitSelector || missing ? t('tour.skip') : isLast ? t('tour.finish') : t('tour.next')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{t('tour.done.title')}</div>
            <div style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{t('tour.done.body')}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
              <button type="button" data-testid="tour-restart" onClick={() => dispatch({ type: 'restart' })} style={glassBtn}>
                {t('tour.restart')}
              </button>
              <span style={{ flex: 1 }} />
              {nextTour && (
                <button type="button" data-testid="tour-next-tour" onClick={() => onStartTour(nextTour.id)} style={accentBtn}>
                  {t('tour.done.next', { name: t(nextTour.titleKey) })}
                </button>
              )}
              <button type="button" data-testid="tour-close" onClick={onExit} style={nextTour ? glassBtn : accentBtn}>
                {t('tour.close')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
