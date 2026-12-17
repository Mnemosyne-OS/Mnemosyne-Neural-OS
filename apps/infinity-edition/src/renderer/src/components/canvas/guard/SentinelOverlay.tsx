// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SentinelOverlay — the Sentinel screen itself (doc 152 §21.2, §21.4): the
 * avatar that watches, large, on the night of the Studio's stage, with a HUD
 * of light around it. Loaded only when shown (SentinelScreen decides).
 *
 *  - The face is the Studio's own scene (AvatarStage), never a second board
 *    backdrop. Its gaze is driven from here: where the camera saw motion
 *    (guardReaction `look`), else the pointer.
 *  - Watching: every 9 to 16 s the avatar looks around, and a sweep line
 *    crosses the screen.
 *  - A reaction (an incident opened, a later trigger, or the test of the
 *    Settings page) plays the chosen effect for {@link EFFECT_MS} and the
 *    chosen move, at most once every 4 s for later triggers. A reaction that
 *    carries an alert shows it as the banner: one thing to read, never a
 *    modal over the face.
 *  - Without the lock: « Disarm » (the badge's lever) and « Back to the
 *    board », which folds the screen and leaves Sentinel armed.
 *
 * @module components/canvas/guard/SentinelOverlay
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { AvatarStage, type StageCue } from '../../widgets/avatarStudio/AvatarStage';
import { useAvatarBook } from '../../../theme/useAvatars';
import { useCustomFaceFigure } from '../../../theme/useCustomFaces';
import { getActiveDesktop } from '../../../lib/activeDesktop';
import { alertWords } from '../../../lib/guard/guardMessages';
import { guardClock as hhmm } from '../../../lib/guard/guardClock';
import { isSentinelWindow } from '../../../lib/shellWindow';
import {
  guardLevelSnapshot, requestDisarm, secondsLeft, subscribeGuardLevel,
} from '../../../lib/guard/guardState';
import {
  EFFECT_MS, PREVIEW_REACT_MS, lookSnapshot, moveForExpression, publishReaction, reactionSnapshot,
  sentinelAvatar, shouldPlayMove, subscribeLook, subscribeReaction, subscribeVideo, videoSnapshot, waveDelayFor,
  type GuardLook, type GuardReaction,
} from '../../../lib/guard/guardReaction';
import SentinelLock from './SentinelLock';
import '../../widgets/avatarStudio/avatarStudio.css';
import './sentinelScreen.css';

/** The watch: the avatar looks around between these two delays, ms. */
const IDLE_MIN_MS = 9_000;
const IDLE_SPAN_MS = 7_000;
/** A reaction older than this when the screen opens is not played. */
const STALE_MS = 3_000;

interface Props {
  state: GuardState | null;
  settings: GuardSettings;
  /** The test of the Settings page: nothing is armed. */
  preview: boolean;
  onFold: () => void;
  onClosePreview: () => void;
}

/** The level bar: 0 at -80 dBFS, full at 0. */
function levelPct(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(0, Math.min(100, ((db + 80) / 80) * 100));
}

/** The Sentinel screen of one window: the watching avatar, its HUD, its reactions, its lock. */
export default function SentinelOverlay({ state, settings, preview, onFold, onClosePreview }: Props) {
  const { t, lang } = useI18n();
  // A Sentinel window of another screen has no board behind it: nothing to fold back to.
  const ownWindow = useRef(isSentinelWindow()).current;
  const rootRef = useRef<HTMLDivElement>(null);
  const [book] = useAvatarBook();
  const avatar = sentinelAvatar(book, settings.avatarId, getActiveDesktop()?.id ?? null);
  // A face turned off still needs a face to watch with.
  const face = avatar.face.face === 'none' ? { ...avatar.face, face: 'woman' as const } : avatar.face;
  const custom = useCustomFaceFigure(face.face);

  const [cue, setCue] = useState<StageCue | null>(null);
  const cueN = useRef(0);
  const play = (id: NonNullable<ReturnType<typeof moveForExpression>> | 'lookAround') => {
    cueN.current += 1;
    setCue({ kind: 'move', id, n: cueN.current });
  };

  // ── The gaze: the camera's motion, shared by every window ──
  const lookRef = useRef<GuardLook | null>(lookSnapshot());
  useEffect(() => subscribeLook(() => { lookRef.current = lookSnapshot(); }), []);

  // ── Reactions ──
  const [fx, setFx] = useState<GuardSettings['effect'] | null>(null);
  const [banner, setBanner] = useState<{ title: string; text: string; source: GuardReaction['source']; at: number } | null>(null);
  const lastMoveAt = useRef<number | null>(null);
  const lastReactionAt = useRef(0);
  const seen = useRef<number>(reactionSnapshot()?.n ?? 0);
  // The strip of screens, read when a reaction plays (§21.7).
  const screensRef = useRef(state?.screens);
  screensRef.current = state?.screens;
  useEffect(() => {
    let fxTimer: ReturnType<typeof setTimeout> | null = null;
    const waves = new Set<ReturnType<typeof setTimeout>>();
    const onReaction = () => {
      const r = reactionSnapshot();
      if (!r || r.n === seen.current) return;
      seen.current = r.n;
      if (Date.now() - r.at > STALE_MS) return;
      // The wave: each screen plays it a step after its left neighbour.
      const delay = r.source === 'test' ? 0 : waveDelayFor(screensRef.current, window.screenX + window.outerWidth / 2);
      if (delay > 0) {
        const id = setTimeout(() => { waves.delete(id); play1(r); }, delay);
        waves.add(id);
        return;
      }
      play1(r);
    };
    const play1 = (r: GuardReaction) => {
      lastReactionAt.current = r.at;
      if (r.look) lookRef.current = r.look;
      if (r.effect !== 'none') {
        setFx(r.effect);
        if (fxTimer) clearTimeout(fxTimer);
        fxTimer = setTimeout(() => setFx(null), EFFECT_MS);
      }
      const move = moveForExpression(r.expression);
      if (move && shouldPlayMove(r, lastMoveAt.current)) {
        lastMoveAt.current = r.at;
        play(move);
      }
      if (r.alert) setBanner({ ...r.alert, source: r.source, at: r.at });
    };
    const off = subscribeReaction(onReaction);
    return () => {
      off();
      if (fxTimer) clearTimeout(fxTimer);
      for (const id of waves) clearTimeout(id);
    };
  }, []);

  // ── The watch: she looks around now and then, unless she just reacted ──
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        if (Date.now() - lastReactionAt.current > IDLE_MIN_MS && !lookRef.current) play('lookAround');
        next();
      }, IDLE_MIN_MS + Math.random() * IDLE_SPAN_MS);
    };
    next();
    return () => clearTimeout(timer);
  }, []);

  // ── The test: one reaction, local to this window, the source to the side ──
  useEffect(() => {
    if (!preview) return;
    const id = setTimeout(() => {
      publishReaction({
        kind: 'open', source: 'test', effect: settings.effect, expression: settings.expression,
        look: { x: 0.65, y: 0.05 },
        alert: settings.alertModal ? alertWords(settings, t) : null,
        at: Date.now(),
      }, { local: true });
    }, PREVIEW_REACT_MS);
    return () => clearTimeout(id);
    // Once per test: the words are read when it plays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  // ── The clock and the countdown, ticking only while shown (rule 13) ──
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const level = useSyncExternalStore(subscribeGuardLevel, guardLevelSnapshot, guardLevelSnapshot);
  const eyes = useSyncExternalStore(subscribeVideo, videoSnapshot, videoSnapshot);

  // Escape closes the banner (the screen itself stays: it is the Guard's).
  useEffect(() => {
    if (!banner) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBanner(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [banner]);

  const phase = state?.phase ?? 'disarmed';
  const locked = state?.locked === true && !preview;

  // 🚨 Locked, the focus never leaves the screen: Tab from the pad would otherwise reach the
  // board's buttons and the title bar's × under it (doc 152 §22.1).
  useEffect(() => {
    if (!locked) return;
    const pull = (e: FocusEvent) => {
      const root = rootRef.current;
      if (!root || (e.target instanceof Node && root.contains(e.target))) return;
      const first = root.querySelector<HTMLElement>('input, button');
      first?.focus();
    };
    document.addEventListener('focusin', pull);
    rootRef.current?.querySelector<HTMLElement>('input, button')?.focus();
    return () => document.removeEventListener('focusin', pull);
  }, [locked]);
  const left = phase === 'exit' ? secondsLeft(state?.exitEndsAt ?? null, now) : null;
  const stateLine = preview
    ? t('guard.screen.preview')
    : phase === 'exit'
      ? t('guard.screen.exit', { s: left === null ? '—' : String(left) })
      : phase === 'disarmed'
        ? t('guard.lock.locked')
        : t('guard.screen.armed', { time: state?.since ? hhmm(Date.parse(state.since), lang) : '—' });

  return createPortal(
    <div
      ref={rootRef}
      className={`sn-root${fx ? ` fx-${fx}` : ''}${locked ? ' is-locked' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('guard.screen.title')}
      data-testid="sentinel-screen"
      data-fx={fx ?? 'none'}
    >
      <div className="sn-stage">
        <AvatarStage face={face} figure={custom.figure} cue={cue} lookRef={lookRef} />
      </div>
      <div className="sn-beacon" aria-hidden />
      <div className="sn-fx" aria-hidden />
      <div className="sn-sweep" aria-hidden />
      <span className="sn-bracket tl" aria-hidden /><span className="sn-bracket tr" aria-hidden />
      <span className="sn-bracket bl" aria-hidden /><span className="sn-bracket br" aria-hidden />

      <div className="sn-top">
        <div className="sn-title">{t('guard.screen.title')}</div>
        <div className="sn-state" data-testid="sentinel-state">{stateLine}</div>
        {state?.rehearsal && !preview && <div className="sn-tag">{t('guard.screen.rehearsal')}</div>}
      </div>

      <div className="sn-side left">
        <div><span className="sn-dot" aria-hidden />{t('guard.screen.watching')}</div>
        {level && (
          <>
            <div className="sn-meter" aria-hidden>
              <i style={{ width: `${levelPct(level.db)}%` }} />
              <b style={{ left: `${levelPct(level.thresholdDb)}%` }} />
            </div>
            <div className="sn-readout">
              {t('guard.screen.level', { db: Number.isFinite(level.db) ? level.db.toFixed(0) : '—', th: level.thresholdDb.toFixed(0) })}
            </div>
          </>
        )}
      </div>
      <div className="sn-side right">
        <div className="sn-readout">{hhmm(now, lang)}</div>
        {!preview && settings.video && (
          <div data-testid="sentinel-camera" data-state={eyes.state}>
            {eyes.state === 'on'
              ? <><span className="sn-dot" aria-hidden />{t('guard.video.screenOn')} · {t('guard.video.motion', { pct: (eyes.share * 100).toFixed(1) })}</>
              : eyes.state === 'refused' ? t('guard.video.screenRefused')
                : eyes.state === 'failed' ? t('guard.video.screenFailed') : null}
          </div>
        )}
        {!preview && <div>{t('guard.screen.incidents', { n: String(state?.incidents ?? 0) })}</div>}
      </div>

      {banner && (
        <div className="sn-banner" role="alert" data-testid="sentinel-banner">
          <small>{t(`guard.screen.source.${banner.source}`)} · {hhmm(banner.at, lang)}</small>
          {banner.title && <h1>{banner.title}</h1>}
          {banner.text && <p>{banner.text}</p>}
          <button type="button" className="sn-btn" onClick={() => setBanner(null)}>{t('guard.screen.closeAlert')}</button>
        </div>
      )}

      <div className="sn-bottom">
        {preview ? (
          <button type="button" className="sn-btn" onClick={onClosePreview} data-testid="sentinel-close-preview">{t('guard.screen.closePreview')}</button>
        ) : locked && state ? (
          <SentinelLock state={state} settings={settings} />
        ) : (
          <>
            <button
              type="button"
              className="sn-btn danger"
              data-testid="sentinel-disarm"
              onClick={() => { void requestDisarm('click'); }}
            >
              {t('guard.screen.disarm')}
            </button>
            {!ownWindow && (
              <>
                <button type="button" className="sn-btn" onClick={onFold} data-testid="sentinel-fold">{t('guard.screen.fold')}</button>
                <div className="sn-hint">{t('guard.screen.foldHint')}</div>
              </>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
