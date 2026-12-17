// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureHud — the cheat-sheet, visible exactly while there is something to
 * cheat-sheet.
 *
 * 🚨 Written the same evening Tony asked for it: "le but c'est de tester,
 * et ca serait bien un wiki ou un widget qui explique les geste" — testing a
 * gesture channel by memory, tabbing back to Settings to re-read the list, is
 * the kind of friction that makes a genuinely working feature feel broken.
 *
 * Mounted next to GestureEngineHost (App.tsx), not inside it: this is a
 * presentational reader of gestureEngineStatus.ts, the engine that publishes
 * it owns none of the rendering, same separation as everywhere else in this
 * channel.
 *
 * 🎭 Absent when the switch is off — `idle` renders nothing. A HUD sitting in
 * the corner explaining gestures nobody can currently perform is worse than
 * no HUD: it advertises a feature state that isn't true right now.
 *
 * ✕ The cross in its header turns the LIST off (`hud: false` in
 * gestures.json, through the same gesture:set as everything else); Settings ›
 * Gestures turns it back on. It hides the list only, never the engine.
 *
 * 🚨 With the list off, the box still appears for the two things no other
 * surface on the board says: a camera that failed, and the answer to a
 * one-shot gesture (« Closed: Notes », « No window to close »). Closing the
 * list because you know it must not take away the only place where the
 * channel explains a refusal (verifier pass, 2026-10-01, T2).
 *
 * @module components/canvas/gesture/GestureHud
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, X } from 'lucide-react';
import { withDeadline } from '../../../../../shared/lib/withDeadline';
import { useI18n } from '../../../i18n/useI18n';
import {
  getGestureEngineStatus,
  GESTURE_ENGINE_STATUS_EVENT,
  GESTURE_ACTION_EVENT,
  GESTURE_HANDS_EVENT,
  getGestureHandsInView,
  type HandsInView,
  type GestureEngineStatus,
  type GestureAction,
} from './gestureEngineStatus';
import { hudRows, appHudRows, planeBlock, rowBlocked, handsKey, withEffect, type HudRowId } from './gestureDescriptions';
import { frontGestureClient, subscribeGestureClients } from './gestureClients';
import { actionLabel } from '../../../../../shared/plugins/cartridgeGestures';
import { useCanvasUnlock } from '../../../theme/useCanvasUnlock';
import { useNavSide } from '../../../theme/useNavSide';
import { hudCorner } from './gestureOverlayPlacement';
import { isCanvasNeutralized, subscribePlaneLookable } from '../canvasPan';
import { gestureCameraTarget } from './gestureTargets';
import {
  DEFAULT_GESTURE_ASSIGNMENTS,
  type GestureAssignments,
} from '../../../../../shared/gesture/gestureSettingsModel';

/** Which live status lights each row — the row's WORDING comes from the
 *  remap (gestureDescriptions), what lights it does not. */
const ACTIVE: Record<HudRowId, (s: GestureEngineStatus) => boolean> = {
  window: () => false,
  full: () => false,
  pan: s => s.kind === 'grabbing',
  zoom: s => s.kind === 'zooming',
  recenter: () => false,
  desktop: () => false,
  select: s => s.kind === 'selecting',
  scroll: s => s.kind === 'scrolling',
  pad: () => false,
  close: () => false,
};

/** How long a one-shot action's acknowledgment stays on screen — long enough
 *  to read, short enough that it does not linger past the next thing you do. */
const TOAST_MS = 1400;

/** Rule 9: the close press waits this long for main, at most. */
const SAVE_MS = 15_000;

/**
 * One acknowledgment. `done` false = the gesture was recognised and changed
 * nothing: never a green check, which would read as a success.
 */
interface Toast {
  text: string;
  done: boolean;
}

/** `action` → the i18n key naming what just happened, resolved here so the
 *  toast text and the ACTUAL announced action can never drift apart —
 *  see gestureEngineStatus.ts's own header on why this exists separately
 *  from the mode-based status. */
function actionToast(a: GestureAction, t: (k: string, p?: Record<string, string>) => string, lang: string): Toast | null {
  switch (a.kind) {
    case 'recenter':
      return a.applied
        ? { text: t('gestures.hud.didRecenter'), done: true }
        : { text: t('gestures.hud.didRecenterBlocked'), done: false };
    case 'desktop-step':
      if (!a.applied) return { text: t('gestures.hud.didDesktopNone'), done: false };
      return { text: t(a.direction === 1 ? 'gestures.hud.didDesktopNext' : 'gestures.hud.didDesktopPrev'), done: true };
    case 'launch': return { text: t('gestures.hud.didLaunch'), done: true };
    case 'practice': return { text: t('gestures.hud.didPractice'), done: true };
    // A scroll that moved the content shows itself; only the one that could
    // not move anything needs words (a cartridge, an empty window, §29.8).
    case 'scroll': return a.applied ? null : { text: t('gestures.hud.didScrollNone'), done: false };
    // The window the snap closed, by name, or why nothing closed.
    case 'close':
      return a.applied
        ? { text: t('gestures.hud.didClose', { label: a.label ?? '' }), done: true }
        : { text: t('gestures.hud.didCloseNone'), done: false };
    case 'fullscreen':
      if (!a.applied) return { text: t('gestures.hud.didFullNone'), done: false };
      return { text: t(a.restored ? 'gestures.hud.didRestore' : 'gestures.hud.didFull', { label: a.label ?? '' }), done: true };
    // The front app's own action, by the name the app gave it.
    case 'app-action': {
      const found = frontGestureClient()?.describe?.actions.find(x => x.id === a.id);
      return { text: found ? actionLabel(found, lang) : a.id, done: true };
    }
  }
}

/**
 * The cheat-sheet in the bottom-left corner while the engine runs: one row
 * per gesture, worded for the pose currently assigned to it, lit while it is
 * being performed, plus a short toast when a one-shot action fires.
 */
export default function GestureHud() {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The remap lives in gesture settings; the cheat-sheet reads the same
  // source and the same push as the engine, so a row never names a pose the
  // engine no longer listens to.
  const [settings, setSettings] = useState<GestureSettings | null>(null);
  const assignments: GestureAssignments = settings?.assignments ?? DEFAULT_GESTURE_ASSIGNMENTS;
  const [hands, setHands] = useState<HandsInView>(getGestureHandsInView);
  const { unlocked } = useCanvasUnlock();
  // Off the rail, whichever edge it is docked to.
  const { side: navSide } = useNavSide();
  const [neutralized, setNeutralized] = useState<boolean>(isCanvasNeutralized);
  const [mapOwns, setMapOwns] = useState<boolean>(() => gestureCameraTarget() === 'neural');
  /** Bumped when the front app may have changed: it registers after its
   *  window went full screen, or leaves. */
  const [clientsVersion, setClientsVersion] = useState(0);
  useEffect(() => subscribeGestureClients(() => setClientsVersion(v => v + 1)), []);

  useEffect(() => {
    const onHands = (e: Event) => setHands((e as CustomEvent<HandsInView>).detail);
    window.addEventListener(GESTURE_HANDS_EVENT, onHands);
    return () => window.removeEventListener(GESTURE_HANDS_EVENT, onHands);
  }, []);

  // A window going fullscreen neutralises the plane; this is the one signal
  // canvasPan sends when that changes.
  useEffect(() => subscribePlaneLookable(() => {
    setNeutralized(isCanvasNeutralized());
    setMapOwns(gestureCameraTarget() === 'neural');
    setClientsVersion(v => v + 1);
  }), []);

  useEffect(() => {
    let alive = true;
    window.mnemo.gesture.get()
      .then(res => { if (alive && res?.success && res.data) setSettings(res.data); })
      .catch(err => console.error('[GESTURE HUD] could not read the pose remap:', err));
    const unsubscribe = window.mnemo.gesture.onSettingsChanged(next => {
      if (alive) setSettings(next);
    });
    return () => { alive = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    const onStatus = (e: Event) => setStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
  }, []);

  useEffect(() => {
    const onAction = (e: Event) => {
      const next = actionToast((e as CustomEvent<GestureAction>).detail, t, lang);
      if (next === null) return;
      setToast(next);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
    };
    window.addEventListener(GESTURE_ACTION_EVENT, onAction);
    return () => {
      window.removeEventListener(GESTURE_ACTION_EVENT, onAction);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [t, lang]);

  /** The cross: hide the cheat-sheet, saved like any other gesture setting. */
  const close = useCallback(async () => {
    if (!settings) return;
    const previous = settings;
    setSettings({ ...settings, hud: false });
    try {
      const res = await withDeadline('gesture hud close', SAVE_MS,
        window.mnemo.gesture.set({ ...settings, hud: false }));
      if (!res?.success) {
        console.error('[GESTURE HUD] could not save the closed panel:', res?.error);
        setSettings(res?.data ?? previous);
      }
    } catch (err) {
      console.error('[GESTURE HUD] could not save the closed panel:', err);
      setSettings(previous);
    }
  }, [settings]);

  if (status.kind === 'idle') return null;
  const failed = status.kind === 'camera-error' || status.kind === 'load-error';
  const listHidden = settings?.hud === false;
  if (listHidden && !failed && !toast) return null;

  const block = planeBlock(unlocked, neutralized, mapOwns);
  // The front app's own gestures first (doc 106 §32.5 rule 7). Read on each
  // render; clientsVersion is what re-renders when the app comes or goes.
  void clientsVersion;
  const app = appHudRows(frontGestureClient(), settings?.learned ?? {}, lang);
  const handsLabel = failed ? null : handsKey(hands);

  return (
    <div
      style={{
        position: 'fixed',
        ...hudCorner(navSide),
        zIndex: 10999,
        background: 'var(--bg-menu)',
        border: `1px solid ${failed ? 'var(--accent-danger-border, var(--accent-danger))' : 'var(--border-subtle)'}`,
        borderRadius: 12,
        padding: '10px 12px',
        boxShadow: 'var(--shadow-widget)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        minWidth: 200,
        maxWidth: 260,
        // Read, never operate: nothing in here should steal a click or a
        // pinch's screen real estate from the canvas underneath it.
        pointerEvents: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Hand size={12} style={{ color: 'var(--text-muted)' }} />
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('gestures.hud.title')}
        </span>
        {/* « Does it see me? » — the first question in front of a webcam,
            and no gesture status answers it. */}
        {handsLabel && (
          <span
            data-testid="gesture-hud-hands"
            style={{
              marginLeft: 'auto', fontSize: 10, fontWeight: 600,
              color: hands === 0 ? 'var(--accent-warning-text, var(--text-muted))' : 'var(--accent-success-text, var(--text-muted))',
            }}
          >
            {t(handsLabel)}
          </span>
        )}
        {!listHidden && <button
          type="button"
          data-testid="gesture-hud-close"
          aria-label={t('gestures.hud.closeList')}
          title={t('gestures.hud.closeList')}
          onClick={() => void close()}
          disabled={!settings}
          style={{
            // The panel lets every press through to the canvas; this one
            // control takes its own.
            pointerEvents: 'auto',
            marginLeft: handsLabel ? 4 : 'auto',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 18, height: 18, padding: 0, borderRadius: 5,
            border: 'none', background: 'transparent', cursor: 'pointer',
            color: 'var(--text-muted)',
          }}
        >
          <X size={12} />
        </button>}
      </div>

      {failed ? (
        <span style={{ fontSize: 10.5, lineHeight: 1.4, color: 'var(--accent-danger-text, var(--accent-danger))' }}>
          {t(status.kind === 'camera-error' ? 'gestures.engine.cameraError' : 'gestures.engine.loadError')}
        </span>
      ) : listHidden ? null : (<>
        {app && (
          <div data-testid="gesture-hud-app" style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingBottom: 6, borderBottom: '1px solid var(--border-subtle)' }}>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('gestures.hud.appTitle', { app: app.name })}
            </span>
            {app.rows.map(row => (
              <div key={row.key} data-testid={`gesture-hud-app-${row.key}`} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, lineHeight: 1.35, color: 'var(--text-secondary)' }}>
                <span style={{ fontSize: 12 }}>{row.icon}</span>
                <span>{row.effect ? withEffect(t(row.labelKey, row.params), row.effect) : t(row.labelKey, row.params)}</span>
              </div>
            ))}
          </div>
        )}
        {hudRows(assignments).map(row => {
          // A gesture that cannot move the plane right now is never lit as if
          // it were doing something: dimmed, and the line below says why.
          const blocked = rowBlocked(row.id, block);
          const isActive = ACTIVE[row.id](status) && !blocked;
          return (
            <div
              key={row.labelKey}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                fontSize: 10.5, lineHeight: 1.35,
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 600 : 400,
                opacity: blocked ? 0.45 : 1,
              }}
            >
              <span style={{ fontSize: 12 }}>{row.icon}</span>
              <span>{t(row.labelKey)}</span>
            </div>
          );
        })}
      </>)}

      {!failed && !listHidden && mapOwns && (
        <div data-testid="gesture-hud-map" style={{
          fontSize: 10.5, lineHeight: 1.4, paddingTop: 6,
          borderTop: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}>
          {t('gestures.hud.mapOwns')}
        </div>
      )}

      {!failed && !listHidden && block && (
        <div style={{
          fontSize: 10.5, lineHeight: 1.4, paddingTop: 6,
          borderTop: '1px solid var(--border-subtle)',
          color: 'var(--accent-warning-text, var(--text-secondary))',
        }}>
          {t(block === 'locked' ? 'gestures.hud.planeLocked' : 'gestures.hud.planeFullscreen')}
        </div>
      )}

      {/* A one-shot action has no continuous visual feedback the way pan/zoom
          do (something moves the instant they work) — without this line,
          "did that recenter actually register?" has no answer on screen. */}
      {toast && (
        <div data-testid="gesture-hud-toast" style={{
          fontSize: 10.5, lineHeight: 1.4, marginTop: 2, paddingTop: 6,
          borderTop: '1px solid var(--border-subtle)',
          color: toast.done
            ? 'var(--accent-success-text, var(--text-secondary))'
            : 'var(--accent-warning-text, var(--text-secondary))',
        }}>
          {toast.done ? '✓ ' : ''}{toast.text}
        </div>
      )}
    </div>
  );
}
