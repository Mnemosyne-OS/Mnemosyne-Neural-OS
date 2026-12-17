// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureSettings — Settings → Gestures.
 *
 * The page owns ONE thing: the round trip to disk. Every control it shows is
 * a card next door, because the page had grown to eight inline blocks and
 * ~530 lines of styles, which is how *"ca fonctionne mais c'est brouillon"*
 * happens to a screen nobody set out to make confusing.
 *
 * What stayed here, and why:
 *  • `save()` — optimistic, reverting to what main says is ACTUALLY IN FORCE
 *    rather than to what was on screen before. Closing the camera can succeed
 *    while writing that fact fails, and putting "allowed" back over a camera
 *    that is really shut is the app lying about who can see you.
 *  • The engine status line — one i18n key, so two components can never
 *    disagree about what the tracker is doing.
 *
 * The gestures left beta in 1.8.0 (Tony, 2026-10-08): the header no longer
 * carries the BETA badge, and the 1.8.0 notes announce it.
 *
 * @module settings/pages/GestureSettings
 */
import { useCallback, useEffect, useState } from 'react';
import { Hand, Gauge, RotateCcw, MousePointerClick, ListChecks, LayoutDashboard, Pointer, Camera, type LucideIcon } from 'lucide-react';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { useCanvasUnlock } from '../../../theme/useCanvasUnlock';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { panelCard, panelBtn } from '../panelStyles';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { peekSettingsDeepLink, consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';
import {
  getGestureEngineStatus,
  GESTURE_ENGINE_STATUS_EVENT,
  requestGestureRetry,
  type GestureEngineStatus,
} from '../../canvas/gesture/gestureEngineStatus';
import GestureStudio, { type StudioMode } from '../../canvas/gesture/GestureStudio';
import GestureCameraCard from './gestures/GestureCameraCard';
import GesturePracticeCard from './gestures/GesturePracticeCard';
import GesturePadCard from './gestures/GesturePadCard';
import GestureResetCard from './gestures/GestureResetCard';
import { QUICK_BUTTON_POS_KEY } from '../../canvas/gesture/gestureQuickButtonPosition';
import { DEFAULT_GESTURE_CONFIG } from '../../canvas/gesture/gestureIntent';

// ⚠️ Imported, never re-declared. The page had its own copy of the bounds and
// main clamps to ITS pair: the day the two disagreed, the slider would offer a
// value main silently rewrites and the handle would jump back under the finger.
// The module is import-free precisely so the renderer can bundle it.
import {
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
  HAND_OVERLAY_OPACITY_MIN,
  HAND_OVERLAY_OPACITY_MAX,
  HAND_OVERLAY_SCALE_MIN,
  HAND_OVERLAY_SCALE_MAX,
  DEFAULT_GESTURE_SETTINGS as DEFAULTS,
} from '../../../../../shared/gesture/gestureSettingsModel';

/**
 * The engine line, as one i18n key — never two components disagreeing about
 * what state the tracker is in.
 *
 * 🚨 The permission governs this, not the engine's own idle/loading
 * transition: with the camera blocked there is nothing to say but "off",
 * however the last status happened to read (GestureEngineHost tears the loop
 * down asynchronously, so a stale 'tracking' can still be sitting in the
 * event for a beat).
 */
function engineStatusKey(status: GestureEngineStatus, enabled: boolean): string {
  if (!enabled) return 'gestures.engine.off';
  switch (status.kind) {
    case 'loading': return 'gestures.engine.loading';
    case 'tracking': return 'gestures.engine.ready';
    case 'grabbing': return 'gestures.engine.grabbingStatus';
    case 'zooming': return 'gestures.engine.zoomingStatus';
    case 'selecting': return 'gestures.engine.selecting';
    case 'scrolling': return 'gestures.engine.scrollingStatus';
    case 'camera-error': return 'gestures.engine.cameraError';
    case 'load-error': return 'gestures.engine.loadError';
    // 🎭 Idle is NOT loading. The engine host is mounted in the primary window
    // only (App.tsx), so in any other window this status never moves — and
    // "starting the camera…" over it was a spinner that would never end.
    case 'idle': return 'gestures.engine.idle';
    default: return 'gestures.engine.loading';
  }
}

/**
 * Fills the fields a reply may lack. Main normalises every reply, but a main
 * process still running an older build (dev: main not restarted yet) answers
 * without the newest fields, and an undefined list here takes the page down.
 */
function withDefaults(s: GestureSettings): GestureSettings {
  return { ...DEFAULTS, ...s };
}

/**
 * 2026-10-23, the shape of the other settings pages: two tabs. Camera (the
 * permission, the engine, learning the gestures) and Board (what the board
 * shows, the pad, the sensitivity, the reset).
 */
const GESTURE_TABS = ['camera', 'board'] as const;
type GestureTab = (typeof GESTURE_TABS)[number];
const GESTURE_TAB_KEY = 'mnemo:gesture_settings_tab';
const GESTURE_TAB_ICON: Record<GestureTab, LucideIcon> = { camera: Camera, board: LayoutDashboard };

const sectionTitle: React.CSSProperties = {
  fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)',
  margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '6px',
};
const hint: React.CSSProperties = {
  fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0,
};

/**
 * Settings › Gestures: the camera permission, the engine, the tutorial and
 * studio, what the board shows, the pad, sensitivity, and the reset.
 */
export default function GestureSettings() {
  const { t } = useI18n();
  const { unlocked: canvasUnlocked, setUnlocked: setCanvasUnlocked } = useCanvasUnlock();
  const [tab, setTab] = useState<GestureTab>(() => readSettingsTab(GESTURE_TAB_KEY, GESTURE_TABS));
  const pickTab = (next: GestureTab) => { setTab(next); writeSettingsTab(GESTURE_TAB_KEY, next); };

  // Deep link to a tab (the orb's welcome card « turn the gestures on »).
  // Served at mount and again when the link fires while the page is open,
  // the ApiSettings pattern. Only a link for THIS page with a tab is consumed.
  useEffect(() => {
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'gestures' || !link.tab) return;
      consumeSettingsDeepLink();
      if ((GESTURE_TABS as readonly string[]).includes(link.tab)) setTab(link.tab as GestureTab);
      else console.warn('[GestureSettings] deep link to an unknown tab, ignored:', link.tab);
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
  }, []);

  // Rule 11: three states, and the third is not "empty".
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [settings, setSettings] = useState<GestureSettings>(DEFAULTS);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  /** The tab the full-screen gesture studio is open on, or null. */
  const [studioMode, setStudioMode] = useState<StudioMode | null>(null);

  /**
   * What the slider shows while it is being dragged.
   *
   * 🪤 A range input fires `change` on every pixel of the drag. Saving from
   * there meant one IPC round trip and one rewrite of gestures.json per pixel:
   * dozens of disk writes for one gesture, racing each other, for a value only
   * the last of which matters. The draft moves freely; the commit happens when
   * the finger or the key comes up.
   */
  const [draftSensitivity, setDraftSensitivity] = useState<number | null>(null);
  /** The hand-overlay opacity while its slider is dragged (same rule: one
   *  write when the drag ends, never one per pixel). */
  const [draftOpacity, setDraftOpacity] = useState<number | null>(null);
  /** The hand-overlay size while its slider is dragged. */
  const [draftScale, setDraftScale] = useState<number | null>(null);

  /**
   * The tracker's own status, published by GestureEngineHost (mounted once,
   * primary window only — see App.tsx). Read live rather than probed here:
   * this page has no camera of its own to test the ENGINE with, only the
   * separate preview stream in the camera card, so "checking…" would be
   * theatre over a loop this component does not own.
   */
  const [engineStatus, setEngineStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  useEffect(() => {
    const onStatus = (e: Event) => setEngineStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
  }, []);

  // ── Load ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    window.mnemo.gesture.get()
      .then(res => {
        if (!alive) return;
        if (!res?.success || !res.data) throw new Error(res?.error ?? 'gesture:get returned no data');
        setSettings(withDefaults(res.data));
        setLoadState('ready');
      })
      .catch(err => {
        console.error('[GESTURES] could not read settings:', err);
        if (alive) setLoadState('error');
      });
    // 🚨 Settings also change from OUTSIDE this page: the quick button on the
    // canvas and the cheat-sheet's cross both write through gesture:set. A
    // page that only read once kept showing "Allowed" over a camera the
    // button had just shut, and its next save wrote that stale `enabled` back.
    const unsubscribe = window.mnemo.gesture.onSettingsChanged(next => {
      if (!alive) return;
      setSettings(withDefaults(next));
      setLoadState('ready');
    });
    return () => { alive = false; unsubscribe(); };
  }, []);

  // ── Save ──────────────────────────────────────────────────────────────────
  /** Writes `next`; true when main stored it (the studio reports a refusal). */
  const save = useCallback(async (next: GestureSettings): Promise<boolean> => {
    const previous = settings;
    setSettings(next);          // optimistic: the permission must feel immediate
    setSaveErr(null);
    try {
      const res = await window.mnemo.gesture.set(next);
      if (!res?.success) {
        // 🎭 A refusal still carries the state ACTUALLY IN FORCE when main can
        // say it — closing the camera succeeds even when saving that fact does
        // not, and reverting blindly would put "allowed" back on screen over
        // a camera that is really shut. Only when main says nothing do we fall
        // back to where we came from.
        setSettings(res?.data ? withDefaults(res.data) : previous);
        setSaveErr(res?.error ?? 'gesture:set failed');
        return false;
      }
      if (res.data) setSettings(withDefaults(res.data));   // main normalises; it has the say
      return true;
    } catch (err) {
      console.error('[GESTURES] could not save settings:', err);
      setSettings(previous);    // 🚨 never leave the control showing a state
      setSaveErr(err instanceof Error ? err.message : String(err));  //   nobody stored
      return false;
    }
  }, [settings]);

  /** What the slider draws: the drag in progress, else what is stored. */
  const shownSensitivity = draftSensitivity ?? settings.sensitivity;

  /**
   * Commit the drag, once, and only when it changed something.
   *
   * Fires on pointer-up, key-up and blur — three ways a drag ends, and a
   * keyboard user never produces the first one. Clearing the draft in the same
   * beat means a second commit from the next handler has nothing left to write.
   */
  const commitSensitivity = useCallback(() => {
    if (draftSensitivity === null) return;
    const value = draftSensitivity;
    setDraftSensitivity(null);
    if (value === settings.sensitivity) return;
    void save({ ...settings, sensitivity: value });
  }, [draftSensitivity, settings, save]);

  const shownOpacity = draftOpacity ?? settings.handOverlayOpacity;
  const commitOpacity = useCallback(() => {
    if (draftOpacity === null) return;
    const value = draftOpacity;
    setDraftOpacity(null);
    if (value === settings.handOverlayOpacity) return;
    void save({ ...settings, handOverlayOpacity: value });
  }, [draftOpacity, settings, save]);

  const shownScale = draftScale ?? settings.handOverlayScale;
  const commitScale = useCallback(() => {
    if (draftScale === null) return;
    const value = draftScale;
    setDraftScale(null);
    if (value === settings.handOverlayScale) return;
    void save({ ...settings, handOverlayScale: value });
  }, [draftScale, settings, save]);

  /**
   * The whole module back as on a first launch: the fresh settings through
   * the same `gesture:set` (camera closed, no calibration, no taught pose),
   * the studio shut, and the quick button's remembered spot forgotten.
   */
  const reset = useCallback(async (): Promise<boolean> => {
    setStudioMode(null);
    try {
      window.localStorage.removeItem(QUICK_BUTTON_POS_KEY);
    } catch (err) {
      // Not fatal: the button only comes back where it was last dropped.
      console.warn('[GESTURES] could not forget the quick button position:', err);
    }
    return save({ ...DEFAULTS, assignments: { ...DEFAULTS.assignments }, learned: {}, padHidden: [] });
  }, [save]);

  const header = (
    <SettingsPageHeader
      icon={<Hand size={18} />}
      title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
        {t('gestures.title')}
      </span>}
      subtitle={t('gestures.subtitle')}
    />
  );

  if (loadState === 'loading') return <SettingsLoader />;
  if (loadState === 'error') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {header}
        <div style={{ ...panelCard, color: 'var(--text-muted)', fontSize: '12px' }}>
          {t('gestures.loadFailed')}
        </div>
      </div>
    );
  }

  // The order a first-time user meets: the camera, whether it runs, then
  // learning the gestures, then what the board shows, then the fine
  // settings, then the way back to a first launch. Field report 2026-10-01
  // removed the pose remap and the list of gestures: the tutorial and
  // « Mes gestes » show them.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {header}

      <SettingsTabs
        tabs={GESTURE_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="gestures"
        label={t('gestures.tab.label')}
        tabLabel={id => t(`gestures.tab.${id}`)}
        icons={GESTURE_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="gestures" id="camera" active={tab === 'camera'}>
      {/* ── The permission, the device, and the proof it does something ───── */}
      <GestureCameraCard
        enabled={settings.enabled}
        cameraId={settings.cameraId}
        onEnabledChange={enabled => void save({ ...settings, enabled })}
        onCameraChange={cameraId => void save({ ...settings, cameraId })}
        saveErr={saveErr}
      />

      {/* ── The engine — a real status, there being a loop to report on ───── */}
      <div style={panelCard}>
        <h3 style={sectionTitle}>{t('gestures.engine.title')}</h3>
        <p style={{ ...hint, marginBottom: '6px' }}>{t(engineStatusKey(engineStatus, settings.enabled))}</p>
        {(engineStatus.kind === 'camera-error' || engineStatus.kind === 'load-error') && (
          <p style={{ ...hint, color: 'var(--accent-red, #e5484d)', marginBottom: '6px' }}>
            {engineStatus.kind === 'camera-error' ? t(engineStatus.message) : engineStatus.message}
          </p>
        )}
        {/* A camera that comes back is retried on its own (GestureEngineHost
            listens for devices); this is for the cases no device event
            announces — a driver unstuck, another app letting go. */}
        {settings.enabled && (engineStatus.kind === 'camera-error' || engineStatus.kind === 'load-error') && (
          <button type="button" onClick={requestGestureRetry} style={{ ...panelBtn, marginBottom: '6px' }}>
            <RotateCcw size={13} /> {t('gestures.engine.retry')}
          </button>
        )}
        <p style={hint}>{t('gestures.engine.localHint')}</p>
      </div>

      {/* 🚨 Pan and zoom move only the endless canvas, which is OFF by
          default: on a fresh install two of the five gestures did nothing and
          nothing said why. Said here, with the one switch that fixes it. */}
      {settings.enabled && !canvasUnlocked && (
        <div style={{ ...panelCard, gridColumn: '1 / -1', borderColor: 'var(--accent-warning-border, var(--border-subtle))' }} data-testid="gesture-canvas-locked">
          <h3 style={sectionTitle}>{t('gestures.canvasLocked.title')}</h3>
          <p style={{ ...hint, marginBottom: '8px' }}>{t('gestures.canvasLocked.body')}</p>
          <button type="button" onClick={() => setCanvasUnlocked(true)} style={panelBtn}>
            {t('gestures.canvasLocked.unlock')}
          </button>
        </div>
      )}

      {/* ── Learn and tune: tutorial, camera view, calibration — one card,
          at most one tool open (GesturePracticeCard says why). ─────────────*/}
      <GesturePracticeCard
        enabled={settings.enabled}
        calibration={settings.calibration}
        onResetCalibration={() => void save({ ...settings, calibration: null })}
        onOpen={setStudioMode}
      />
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="gestures" id="board" active={tab === 'board'}>

      {/* ── What the canvas shows: two switches, one card. Neither grants
          anything — the quick button writes `enabled` through this same
          gesture:set, and the cheat-sheet's cross is the other way to
          turn the second one off. ───────────────────────────────────────────*/}
      <div style={panelCard} data-testid="gesture-on-canvas">
        <h3 style={sectionTitle}><LayoutDashboard size={13} />{t('gestures.onCanvas.title')}</h3>
        {[
          { id: 'quick', icon: <MousePointerClick size={12} />, title: t('gestures.quick.title'), body: t('gestures.quick.hint'),
            on: settings.quickButton, flip: () => void save({ ...settings, quickButton: !settings.quickButton }) },
          { id: 'hud', icon: <ListChecks size={12} />, title: t('gestures.hudToggle.title'), body: t('gestures.hudToggle.hint'),
            on: settings.hud, flip: () => void save({ ...settings, hud: !settings.hud }) },
          { id: 'hands', icon: <Pointer size={12} />, title: t('gestures.handOverlay.title'), body: t('gestures.handOverlay.hint'),
            on: settings.handOverlay, flip: () => void save({ ...settings, handOverlay: !settings.handOverlay }) },
        ].map((row, i) => (
          <div
            key={row.id}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px',
              paddingTop: i === 0 ? 0 : '10px', marginTop: i === 0 ? 0 : '10px',
              borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: '0 0 2px', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                {row.icon}{row.title}
              </p>
              <p style={hint}>{row.body}</p>
            </div>
            <span data-testid={`gesture-${row.id}-toggle`}>
              <HairlineToggle on={row.on} onToggle={row.flip} />
            </span>
          </div>
        ))}
        {/* The hands' opacity, shown only when they are drawn. */}
        {settings.handOverlay && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
            <span style={hint}>{t('gestures.handOverlay.faint')}</span>
            <input
              type="range"
              data-testid="gesture-hands-opacity"
              min={HAND_OVERLAY_OPACITY_MIN}
              max={HAND_OVERLAY_OPACITY_MAX}
              step={0.05}
              value={shownOpacity}
              aria-label={t('gestures.handOverlay.opacity')}
              onChange={e => setDraftOpacity(Number(e.target.value))}
              onPointerUp={commitOpacity}
              onKeyUp={commitOpacity}
              onBlur={commitOpacity}
              style={{ flex: 1, maxWidth: '260px', cursor: 'pointer' }}
            />
            <span style={hint}>{t('gestures.handOverlay.solid')}</span>
            <span style={{ fontSize: '11px', color: 'var(--text-secondary)', minWidth: '36px' }}>
              {Math.round(shownOpacity * 100)} %
            </span>
          </div>
        )}
        {/* Their size, around the wrist. */}
        {settings.handOverlay && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
            <span style={hint}>{t('gestures.handOverlay.small')}</span>
            <input
              type="range"
              data-testid="gesture-hands-scale"
              min={HAND_OVERLAY_SCALE_MIN}
              max={HAND_OVERLAY_SCALE_MAX}
              step={0.1}
              value={shownScale}
              aria-label={t('gestures.handOverlay.size')}
              onChange={e => setDraftScale(Number(e.target.value))}
              onPointerUp={commitScale}
              onKeyUp={commitScale}
              onBlur={commitScale}
              style={{ flex: 1, maxWidth: '260px', cursor: 'pointer' }}
            />
            <span style={hint}>{t('gestures.handOverlay.big')}</span>
            <span style={{ fontSize: '11px', color: 'var(--text-secondary)', minWidth: '36px' }}>
              {shownScale.toFixed(1)}×
            </span>
          </div>
        )}
      </div>

      {/* ── The three-finger app pad: hold time and which apps it shows ──────*/}
      <GesturePadCard
        padHoldMs={settings.padHoldMs}
        padHidden={settings.padHidden}
        onHoldChange={padHoldMs => void save({ ...settings, padHoldMs })}
        onHiddenChange={padHidden => void save({ ...settings, padHidden })}
      />

      {/* ── Sensitivity ─────────────────────────────────────────────────────*/}
      <div style={panelCard}>
        <h3 style={sectionTitle}><Gauge size={13} />{t('gestures.sensitivity.title')}</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={hint}>{t('gestures.sensitivity.low')}</span>
          <input
            type="range"
            min={SENSITIVITY_MIN}
            max={SENSITIVITY_MAX}
            step={0.1}
            value={shownSensitivity}
            aria-label={t('gestures.sensitivity.title')}
            // Drag freely; commit once. See draftSensitivity above for why.
            onChange={e => setDraftSensitivity(Number(e.target.value))}
            onPointerUp={commitSensitivity}
            onKeyUp={commitSensitivity}
            onBlur={commitSensitivity}
            style={{ flex: 1, maxWidth: '260px', cursor: 'pointer' }}
          />
          <span style={hint}>{t('gestures.sensitivity.high')}</span>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', minWidth: '32px' }}>
            {shownSensitivity.toFixed(1)}×
          </span>
        </div>
        <p style={{ ...hint, marginTop: '8px' }}>{t('gestures.sensitivity.hint')}</p>
      </div>

      {/* ── Back to a first launch ───────────────────────────────────────────*/}
      <GestureResetCard onReset={reset} />
      </SettingsTabPanel>

      {studioMode && settings.enabled && (
        <GestureStudio
          assignments={settings.assignments}
          learned={settings.learned}
          onSaveLearned={learned => save({ ...settings, learned })}
          pinchOpen={settings.calibration?.pinchOpen ?? DEFAULT_GESTURE_CONFIG.pinchOpen}
          initialMode={studioMode}
          onClose={() => setStudioMode(null)}
        />
      )}
    </div>
  );
}
