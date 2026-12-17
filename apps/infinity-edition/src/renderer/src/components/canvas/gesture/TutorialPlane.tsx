// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TutorialPlane — the practice board behind the tutorial's instructions.
 *
 * Three desktops of mock widgets on a dot grid. A pinch drags them, two
 * hands zoom them, the recentre pose brings them back, the desktop swipe
 * slides to the next desktop, the V scrolls the note, three fingers open a
 * mock pad, a snap closes the front window (tutorialPlaneModel.ts). The engine feeds it
 * through `STUDIO_PLANE_EVENT` while the studio is open; the real board
 * behind never moves.
 *
 * Decoration only: no pointer events, nothing aimed, nothing opened. The
 * widgets are drawn shapes, never real windows (§31.7: « la fausse fenêtre
 * n'est jamais une vraie »).
 *
 * @module components/canvas/gesture/TutorialPlane
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { STUDIO_PLANE_EVENT, type StudioPlaneOp } from './gestureStudioStatus';
import { getGestureCursor, GESTURE_CURSOR_EVENT, type GestureCursor } from './gestureCursorStatus';
import { GESTURE_ENGINE_STATUS_EVENT, type GestureEngineStatus } from './gestureEngineStatus';
import { stepGripOffer, GRIP_RADIUS, type GripCorner, type GripOffer } from './windowGrip';
import {
  INITIAL_PLANE, PLANE_CARDS, PLANE_DESKS, PLANE_SCROLL_MAX, NOTE_LINE_COUNT, NOTE_LINE_H, NOTE_VIEW_H,
  stepPlane, type PlaneView,
} from './tutorialPlaneModel';

/** One mock widget: its title key, and where it sits on its desktop. */
interface MockCard { key: 'notes' | 'agenda' | 'photos'; x: number; y: number }

/** The same three widgets on each desktop, placed differently. The LAST is
 *  the front window: a snap closes it first. */
const DESK_CARDS: MockCard[][] = [
  [{ key: 'agenda', x: 40, y: 110 }, { key: 'photos', x: 300, y: -10 }, { key: 'notes', x: -330, y: 20 }],
  [{ key: 'photos', x: -280, y: 120 }, { key: 'agenda', x: 320, y: 100 }, { key: 'notes', x: 20, y: 0 }],
  [{ key: 'agenda', x: -320, y: -10 }, { key: 'photos', x: -20, y: 130 }, { key: 'notes', x: 300, y: 30 }],
];
/** The note's text: lines of varied width, long enough to scroll. */
const NOTE_LINES = Array.from({ length: NOTE_LINE_COUNT }, (_, i) => 0.45 + ((i * 37) % 50) / 100);
/** Each desktop has its colour, so a switch is seen at once. */
const DESK_HUE = [265, 190, 30];

/** Tiles on the mock pad. */
const PAD_APPS = 6;
/** How long « App n opened » stays on screen. */
const OPENED_MS = 1800;
const CARD_W = 230;
const CARD_H = 140;
const GRID = 44;
const GLIDE = '450ms cubic-bezier(.2,.8,.2,1)';

export interface TutorialPlaneProps {
  /**
   * Show the big note in the middle, the window the V scrolls (field report
   * 2026-10-01: « faut me faire un vrai scroll », the note on the board was
   * too small to see it move).
   */
  bigNote?: boolean;
  /** Called when the V actually scrolled the big note (the step ticks). */
  onScrolled?: () => void;
  /**
   * The pad step is on screen. Elsewhere the mock pad is closed and three
   * fingers do not open it: left open from the pad step, it sat over the
   * board on the « Close » step and took the first snap (2026-10-01).
   */
  padStep?: boolean;
  /** Called once a mock window was carried by its corner far enough. */
  onWindowMoved?: () => void;
}

/** Travel (screen px) after which a carried window counts as moved. */
const WINDOW_MOVED_PX = 40;

/** Whether the aim is inside an element's box. */
function aimOver(cursor: GestureCursor, el: HTMLElement | null): boolean {
  if (!cursor.visible || !el) return false;
  const r = el.getBoundingClientRect();
  return cursor.screenX >= r.left && cursor.screenX <= r.right && cursor.screenY >= r.top && cursor.screenY <= r.bottom;
}

/** The practice board. Mounted by the tutorial for its board steps. */
export default function TutorialPlane({ bigNote = false, onScrolled, padStep = false, onWindowMoved }: TutorialPlaneProps) {
  const { t } = useI18n();
  const [view, setView] = useState<PlaneView>(INITIAL_PLANE);
  const noteRef = useRef<HTMLDivElement | null>(null);
  /** The aim is on the big note: the V may scroll it. */
  const [onNote, setOnNote] = useState(false);
  const onScrolledRef = useRef(onScrolled);
  onScrolledRef.current = onScrolled;
  const viewRef = useRef(view);
  viewRef.current = view;

  // ── Carrying a mock window by its corner (windowGrip.ts, same gesture as
  // the real board): the aim near a card's top-left corner shows a ring, a
  // pinch takes the card, the pan moves it and not the board.
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Where each card was carried to, world px, keyed « desk:card ». */
  const [moves, setMoves] = useState<Record<string, { x: number; y: number }>>({});
  const [gripKey, setGripKey] = useState<string | null>(null);
  const [heldKey, setHeldKey] = useState<string | null>(null);
  const gripRef = useRef<string | null>(null);
  /** The card on offer, kept through the pinch closing (windowGrip.ts). */
  const offerRef = useRef<GripOffer | null>(null);
  const heldRef = useRef<string | null>(null);
  const carriedRef = useRef(0);
  const onWindowMovedRef = useRef(onWindowMoved);
  onWindowMovedRef.current = onWindowMoved;

  useEffect(() => {
    const onCursor = (e: Event) => {
      if (heldRef.current !== null) return;
      const c = (e as CustomEvent<GestureCursor>).detail;
      const corners: GripCorner[] = [];
      for (const el of rootRef.current?.querySelectorAll<HTMLElement>('[data-tutorial-card]') ?? []) {
        const r = el.getBoundingClientRect();
        corners.push({ id: el.getAttribute('data-tutorial-card') ?? '', x: r.left, y: r.top });
      }
      // Same aim and same stickiness as the real board: the fingertip, kept
      // while the pinch closes.
      offerRef.current = c.visible
        ? stepGripOffer(offerRef.current, c.aimX ?? c.screenX, c.aimY ?? c.screenY, corners, performance.now())
        : null;
      const key = offerRef.current?.corner.id ?? null;
      gripRef.current = key;
      setGripKey(prev => (prev === key ? prev : key));
    };
    const onStatus = (e: Event) => {
      const grabbing = (e as CustomEvent<GestureEngineStatus>).detail.kind === 'grabbing';
      if (grabbing && heldRef.current === null && gripRef.current !== null) {
        heldRef.current = gripRef.current;
        carriedRef.current = 0;
        setHeldKey(heldRef.current);
      } else if (!grabbing && heldRef.current !== null) {
        heldRef.current = null;
        setHeldKey(null);
      }
    };
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => {
      window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
      window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    };
  }, []);
  /** The app a pad tile just « opened », shown for a moment. */
  const [opened, setOpened] = useState<number | null>(null);
  const openedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (openedTimer.current) clearTimeout(openedTimer.current); }, []);

  /** A pad tile pressed: the pad closes, as the real one does, and says what opened. */
  const openApp = (n: number) => {
    const next = { ...viewRef.current, padOpen: false };
    viewRef.current = next;
    setView(next);
    setOpened(n);
    if (openedTimer.current) clearTimeout(openedTimer.current);
    openedTimer.current = setTimeout(() => setOpened(null), OPENED_MS);
  };

  useEffect(() => {
    const onOp = (e: Event) => {
      const op = (e as CustomEvent<StudioPlaneOp>).detail;
      if (op.kind === 'pad' && !padStep) return;
      // A card held by its corner takes the pan; the board stays put.
      if (op.kind === 'pan' && heldRef.current !== null && !bigNote) {
        const held = heldRef.current;
        const k = viewRef.current.scale || 1;
        setMoves(m => ({ ...m, [held]: { x: (m[held]?.x ?? 0) + op.dx / k, y: (m[held]?.y ?? 0) + op.dy / k } }));
        const before = carriedRef.current;
        carriedRef.current += Math.hypot(op.dx, op.dy);
        if (before < WINDOW_MOVED_PX && carriedRef.current >= WINDOW_MOVED_PX) onWindowMovedRef.current?.();
        return;
      }
      if (bigNote) {
        // 🚨 The scroll step moves the note and nothing else (2026-10-01:
        // « les widgets derrière ne doivent pas bouger »), and only while the
        // finger aims at it, as a real window scrolls under the pointer.
        if (op.kind !== 'scroll' || !aimOver(getGestureCursor(), noteRef.current)) return;
      }
      const next = stepPlane(viewRef.current, op);
      // Ticks when the note moved, never on a V pushing against its top.
      if (bigNote && next.scroll !== viewRef.current.scroll) onScrolledRef.current?.();
      viewRef.current = next;
      setView(next);
    };
    window.addEventListener(STUDIO_PLANE_EVENT, onOp);
    return () => window.removeEventListener(STUDIO_PLANE_EVENT, onOp);
  }, [bigNote, padStep]);

  // Leaving the pad step closes the mock pad.
  useEffect(() => {
    if (padStep || !viewRef.current.padOpen) return;
    const next = { ...viewRef.current, padOpen: false };
    viewRef.current = next;
    setView(next);
  }, [padStep]);

  // The note lights up while it is aimed at, so « place yourself on it » can
  // be seen before the V.
  useEffect(() => {
    if (!bigNote) return;
    const onCursor = (e: Event) => {
      const over = aimOver((e as CustomEvent<GestureCursor>).detail, noteRef.current);
      setOnNote(prev => (prev === over ? prev : over));
    };
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    return () => window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
  }, [bigNote]);

  const move = view.glide ? `transform ${GLIDE}, background-position ${GLIDE}, background-size ${GLIDE}` : 'none';

  return (
    <div ref={rootRef} data-testid="gesture-tutorial-plane" aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <div style={{
        display: 'flex', width: `${PLANE_DESKS * 100}%`, height: '100%',
        transform: `translateX(${(-100 / PLANE_DESKS) * view.desk}%)`, transition: `transform ${GLIDE}`,
      }}>
        {DESK_CARDS.map((cards, d) => (
          <div
            key={d}
            data-testid={`gesture-tutorial-desk-${d}`}
            style={{
              position: 'relative', width: `${100 / PLANE_DESKS}%`, height: '100%',
              backgroundImage: `radial-gradient(circle, hsla(${DESK_HUE[d]}, 60%, 70%, 0.16) 1.2px, transparent 1.6px)`,
              backgroundSize: `${GRID * view.scale}px ${GRID * view.scale}px`,
              backgroundPosition: `calc(50% + ${view.x}px) calc(62% + ${view.y}px)`,
              transition: move,
            }}
          >
            <div
              data-testid={d === view.desk ? 'gesture-tutorial-world' : undefined}
              style={{
                position: 'absolute', left: '50%', top: '62%', width: 0, height: 0,
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                transition: move,
              }}
            >
              {cards.slice(0, PLANE_CARDS - (view.closed[d] ?? 0)).map(c => {
                const cardKey = `${d}:${c.key}`;
                const mv = moves[cardKey];
                const left = c.x + (mv?.x ?? 0) - CARD_W / 2;
                const top = c.y + (mv?.y ?? 0) - CARD_H / 2;
                const ring = d === view.desk && (heldKey === cardKey || (heldKey === null && gripKey === cardKey));
                return (
                <div key={c.key} style={{ display: 'contents' }}>
                {ring && (
                  // The grip on the corner: offered (outline), held (filled).
                  <div data-testid="gesture-tutorial-grip" data-locked={heldKey === cardKey ? '' : undefined} style={{
                    position: 'absolute', left: left - GRIP_RADIUS / 2, top: top - GRIP_RADIUS / 2,
                    width: GRIP_RADIUS, height: GRIP_RADIUS, borderRadius: '50%', zIndex: 1,
                    border: '3px solid hsl(265, 85%, 72%)', boxSizing: 'border-box',
                    background: heldKey === cardKey ? 'hsla(265, 85%, 65%, 0.5)' : 'hsla(265, 85%, 65%, 0.12)',
                  }} />
                )}
                <div
                  data-testid={d === view.desk ? `gesture-tutorial-card-${c.key}` : undefined}
                  data-tutorial-card={d === view.desk ? cardKey : undefined}
                  style={{
                  position: 'absolute', left, top,
                  width: CARD_W, height: c.key === 'notes' ? CARD_H * 1.4 : CARD_H, borderRadius: 14, overflow: 'hidden',
                  background: 'rgba(22,22,32,0.92)',
                  border: `1px solid hsla(${DESK_HUE[d]}, 70%, 70%, 0.45)`,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
                }}>
                  <div style={{
                    padding: '8px 12px', fontSize: 12.5, fontWeight: 600, color: '#fff',
                    background: `hsla(${DESK_HUE[d]}, 70%, 60%, 0.22)`,
                  }}>
                    {t(`gestures.tutorial.plane.${c.key}`)}
                  </div>
                  {(c.key === 'notes' ? NOTE_LINES.slice(0, 9) : [0.85, 0.6, 0.72]).map((w, i) => (
                    <div key={i} style={{ margin: '10px 12px 0', height: 7, width: `${w * 100}%`, borderRadius: 4, background: 'rgba(255,255,255,0.12)' }} />
                  ))}
                </div>
                </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* The big note: numbered lines, a scrollbar, the V scrolls it. */}
      {bigNote && (
        <div ref={noteRef} data-testid="gesture-tutorial-big-note" data-aimed={onNote ? '' : undefined} style={{
          position: 'absolute', left: '50%', top: '66%', transform: 'translate(-50%, -50%)',
          width: 'min(560px, 80vw)', borderRadius: 16, overflow: 'hidden',
          background: 'rgba(18,18,28,0.97)',
          border: onNote ? '2px solid hsl(140, 70%, 60%)' : '1px solid hsla(265, 70%, 70%, 0.5)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
        }}>
          <div style={{ padding: '10px 16px', fontSize: 14, fontWeight: 600, color: '#fff', background: 'hsla(265, 70%, 60%, 0.22)' }}>
            {t('gestures.tutorial.plane.notes')}
          </div>
          <div style={{ position: 'relative', height: NOTE_VIEW_H, overflow: 'hidden' }}>
            <div data-testid="gesture-tutorial-big-note-text" style={{ transform: `translateY(${-view.scroll}px)`, transition: 'transform 90ms linear' }}>
              {Array.from({ length: NOTE_LINE_COUNT }, (_, i) => (
                <div key={i} style={{ height: NOTE_LINE_H, display: 'flex', alignItems: 'center', gap: 14, padding: '0 18px', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <span style={{ minWidth: 70, fontSize: 15, fontWeight: 600, color: 'rgba(255,255,255,0.88)', fontVariantNumeric: 'tabular-nums' }}>
                    {t('gestures.tutorial.plane.line', { n: i + 1 })}
                  </span>
                  <span style={{ height: 7, borderRadius: 4, width: `${(NOTE_LINES[i] ?? 0.6) * 70}%`, background: 'rgba(255,255,255,0.14)' }} />
                </div>
              ))}
            </div>
            {/* The scrollbar: how far down the note is. */}
            <div style={{ position: 'absolute', right: 5, top: 6, bottom: 6, width: 5, borderRadius: 3, background: 'rgba(255,255,255,0.07)' }}>
              <div data-testid="gesture-tutorial-big-note-thumb" style={{
                position: 'absolute', left: 0, right: 0, borderRadius: 3, background: 'hsl(265, 85%, 72%)',
                height: `${(NOTE_VIEW_H / (NOTE_LINE_COUNT * NOTE_LINE_H)) * 100}%`,
                top: `${(view.scroll / PLANE_SCROLL_MAX) * (100 - (NOTE_VIEW_H / (NOTE_LINE_COUNT * NOTE_LINE_H)) * 100)}%`,
                transition: 'top 90ms linear',
              }} />
            </div>
          </div>
        </div>
      )}

      {/* The mock app pad, opened by three fingers. Its tiles are aimed like
          any studio button (2026-10-01: « quand on passe l'index sur un carré
          il y a l'action »): resting on one fills it, then « opens » the app. */}
      {/* The front window full screen, opened by spreading the fingers. */}
      {view.full && (() => {
        const desk = DESK_CARDS[view.desk] ?? [];
        const front = desk[PLANE_CARDS - 1 - (view.closed[view.desk] ?? 0)];
        if (!front) return null;
        return (
          <div data-testid="gesture-tutorial-full" style={{
            position: 'absolute', left: '4%', right: '4%', top: '24%', bottom: '14%', borderRadius: 16, overflow: 'hidden',
            background: 'rgba(22,22,32,0.97)', border: `2px solid hsla(${DESK_HUE[view.desk]}, 70%, 70%, 0.7)`,
            boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
          }}>
            <div style={{ padding: '12px 18px', fontSize: 16, fontWeight: 600, color: '#fff', background: `hsla(${DESK_HUE[view.desk]}, 70%, 60%, 0.25)` }}>
              {t(`gestures.tutorial.plane.${front.key}`)}
            </div>
            {NOTE_LINES.slice(0, 12).map((w, i) => (
              <div key={i} style={{ margin: '14px 18px 0', height: 8, width: `${w * 90}%`, borderRadius: 4, background: 'rgba(255,255,255,0.12)' }} />
            ))}
          </div>
        );
      })()}

      {view.padOpen && (
        <div data-testid="gesture-tutorial-pad" style={{
          position: 'absolute', left: '50%', top: '62%', transform: 'translate(-50%, -50%)',
          display: 'grid', gridTemplateColumns: 'repeat(3, 110px)', gap: 16, padding: 24,
          borderRadius: 20, background: 'rgba(10,10,18,0.92)', border: '1px solid rgba(255,255,255,0.18)',
        }}>
          {Array.from({ length: PAD_APPS }, (_, i) => (
            <button
              key={i}
              type="button"
              data-testid={`gesture-tutorial-pad-app-${i + 1}`}
              data-gesture-button={`tutorial-pad-app-${i + 1}`}
              onClick={() => openApp(i + 1)}
              style={{
                width: 110, height: 110, borderRadius: 20, pointerEvents: 'auto', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: `hsla(${i * 60}, 65%, 60%, 0.35)`, border: '1px solid rgba(255,255,255,0.14)',
                color: '#fff', fontSize: 15, fontWeight: 600, fontFamily: 'inherit',
              }}
            >
              {t('gestures.tutorial.plane.app', { n: i + 1 })}
            </button>
          ))}
        </div>
      )}

      {/* What the last tile opened. */}
      {opened !== null && (
        <div data-testid="gesture-tutorial-opened" style={{
          position: 'absolute', left: '50%', top: '62%', transform: 'translate(-50%, -50%)',
          padding: '18px 30px', borderRadius: 16, fontSize: 18, fontWeight: 600, color: '#fff',
          background: 'hsla(140, 60%, 40%, 0.9)', boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
        }}>
          {t('gestures.tutorial.plane.opened', { app: t('gestures.tutorial.plane.app', { n: opened }) })}
        </div>
      )}

      {/* Which desktop is in front. */}
      <div data-testid="gesture-tutorial-desk-label" style={{
        position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 92, display: 'flex', alignItems: 'center', gap: 8,
        fontSize: 12, color: 'rgba(255,255,255,0.6)',
      }}>
        {Array.from({ length: PLANE_DESKS }, (_, d) => (
          <span key={d} style={{
            width: 9, height: 9, borderRadius: '50%',
            background: d === view.desk ? `hsl(${DESK_HUE[d]}, 70%, 65%)` : 'rgba(255,255,255,0.18)',
          }} />
        ))}
        <span>{t('gestures.tutorial.plane.desk', { n: view.desk + 1, total: PLANE_DESKS })}</span>
      </div>
    </div>
  );
}
