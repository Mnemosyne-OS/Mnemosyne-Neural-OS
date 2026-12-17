// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardEngine — Sentinel's ears, mounted on the canvas of the PRIMARY window
 * only (doc 152 §10). Renders nothing but the alert window.
 *
 * It follows the state main holds: from the arming gesture to the disarm it
 * keeps one {@link GuardSession} open (exit delay = the ring fills; armed =
 * the detector listens), and reports each incident to main, which decides
 * whether it leaves the machine. A secondary display never opens a second
 * microphone, and a disarm asked there is relayed here (guardState).
 *
 * When an incident opens it publishes the Sentinel screen's reaction (effect,
 * move, gaze: rehearsal too, it is how it is tuned, §21.4). Armed for real
 * (never in a rehearsal) it also speaks the chosen sentence in the watching
 * avatar's voice (§21.3), shows the alert (the screen's banner, or the alert
 * window when the screen is off) and sounds the siren when chosen.
 *
 * The detector is deaf to the app's own sound (§4.4): its own announcement,
 * and ANY sound a window of the app makes (main watches every window's
 * audible state: the To-do chime, a cartridge, a detached window), plus the
 * shared TTS output level and the system voice, which answer faster. A voice that never reports its end gives the ears back within 3 s
 * of silence, and at most {@link SPEAK_MAX_MS} after.
 *
 * Photos (§5.2): one at +1 s and one at +8 s after the incident opens, in
 * rehearsal too (it proves the camera works). Whether the camera is allowed
 * is asked to main AT the photo, never read from an old state. A disarm
 * cancels the photos not yet taken: the camera never opens after the gesture.
 * The report waits for the photos taken, at most {@link PHOTOS_WAIT_MS}.
 *
 * At the arming gesture MnemoPlayer is asked to pause (§4.4), through the same
 * agent door a routine uses. A player that is not open answers NOT_SERVED.
 *
 * @module components/canvas/guard/GuardEngine
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { useI18n } from '../../../i18n/useI18n';
import { GuardCaptureFailed, startGuardCapture } from '../../../lib/guard/guardCapture';
import { GuardSession } from '../../../lib/guard/guardSession';
import { alertWords, announceSentence, type GuardAlertWords } from '../../../lib/guard/guardMessages';
import { useTextToSpeech } from '../../widgets/chat/useTextToSpeech';
import { getTtsLevel } from '../../widgets/chat/ttsAudio';
import GuardAlertModal from './GuardAlertModal';
import { takeGuardPhoto } from '../../../lib/guard/guardPhoto';
import { callLocalAgentClient } from '../../widgets/cartridgeAgentClients';
import { withAvatarVoice } from '../../widgets/chat/avatarVoice';
import { readAvatarBook } from '../../../theme/useAvatars';
import { getActiveDesktop } from '../../../lib/activeDesktop';
import { lookSnapshot, publishLook, publishReaction, publishVideoStatus, registerTriggerSink, sentinelAvatar } from '../../../lib/guard/guardReaction';
import { startVideoWatch, VideoWatchFailed, type VideoClip, type VideoWatch } from '../../../lib/guard/guardVideo';
import { guardClock as clock } from '../../../lib/guard/guardClock';
import type { TriggerSource } from '../../../lib/guard/guardDetector';
import { startSiren, type SirenHandle } from '../../../lib/guard/guardSiren';
import { ROUTINE_PLAYLIST_CARTRIDGE } from '../../../../../shared/plugins/routinePlaylist';
import {
  acceptGuardState, guardSettingsSnapshot, guardSnapshot, notePhotoTaken, publishGuardEngineError, publishGuardLevel,
  registerGuardEngine, requestDisarm, subscribeGuard, subscribeGuardSettings, withGuardDeadline,
} from '../../../lib/guard/guardState';

/** How often the live level and the app's own sound are read while listening. */
const LEVEL_MS = 250;
/** The ears come back after this even if the voice never reports its end. */
const SPEAK_MAX_MS = 30_000;
/** A started announcement that produced no sound for this long has ended. */
const SPEAK_GRACE_MS = 3_000;
/** Above this TTS output level, the app is speaking. */
const APP_SOUND_LEVEL = 0.02;
const SPEAK_KEY = 'guard';
/** When the two photos of an incident are taken, after it opens. */
const PHOTO_AT_MS = [1_000, 8_000] as const;
/** The report never waits longer than this for its photos. */
const PHOTOS_WAIT_MS = 10_000;
/** While the eyes are open, the camera gate is asked again this often. */
const CAMERA_RECHECK_MS = 5_000;

/** One scheduled photo: its promise ALWAYS settles, null when not taken. */
interface ScheduledPhoto {
  promise: Promise<Uint8Array | null>;
  /** Not taken yet: cancelled (resolves null). Already shooting: no effect. */
  cancel: () => void;
}


/** Sentinel's engine: one microphone session per armed period, in the primary window. */
export default function GuardEngine() {
  const { t, lang } = useI18n();
  const state = useSyncExternalStore(subscribeGuard, guardSnapshot, guardSnapshot);
  const sessionRef = useRef<GuardSession | null>(null);
  // The texts are read at the moment they are used.
  const live = useRef({ t, lang });
  live.current = { t, lang };

  const tts = useTextToSpeech();
  const [alert, setAlert] = useState<GuardAlertWords | null>(null);
  const settingsRef = useRef<GuardSettings | null>(null);
  const ttsRef = useRef(tts);
  ttsRef.current = tts;

  // ── Photos ────────────────────────────────────────────────────────────
  const photosRef = useRef<ScheduledPhoto[]>([]);
  /** Why the incident has no photo: the camera was not allowed, or failed. */
  const cameraRefusedRef = useRef(false);

  const cancelPhotos = useCallback(() => {
    for (const p of photosRef.current) p.cancel();
  }, []);
  useEffect(() => cancelPhotos, [cancelPhotos]);

  const schedulePhoto = useCallback((delayMs: number): ScheduledPhoto => {
    let settle: (v: Uint8Array | null) => void = () => {};
    let timer: ReturnType<typeof setTimeout> | null = null;
    const promise = new Promise<Uint8Array | null>(resolve => { settle = resolve; });
    timer = setTimeout(() => {
      timer = null;
      void (async () => {
        // Asked NOW: the camera switch may have moved since the arming.
        const api = window.mnemo?.guard;
        let allowed = false;
        try {
          const res = api ? await withGuardDeadline('guard:getState', api.getState()) : null;
          allowed = res?.data?.cameraAllowed === true;
        } catch (err) {
          console.warn('[guard] camera state unreadable, no photo:', err);
        }
        if (!allowed) {
          cameraRefusedRef.current = true;
          settle(null);
          return;
        }
        const r = await takeGuardPhoto();
        if (r.ok) notePhotoTaken();
        settle(r.ok ? r.jpeg : null);
      })();
    }, delayMs);
    return {
      promise,
      cancel: () => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        settle(null);
      },
    };
  }, []);

  const collectPhotos = useCallback(async (): Promise<Uint8Array[]> => {
    const pending = photosRef.current.map(p => p.promise);
    photosRef.current = [];
    if (!pending.length) return [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Rule 9: a camera that hangs never holds the report.
    const done = await Promise.race([
      Promise.all(pending),
      new Promise<(Uint8Array | null)[]>(resolve => { timer = setTimeout(() => resolve([]), PHOTOS_WAIT_MS); }),
    ]);
    if (timer !== null) clearTimeout(timer);
    return done.filter((p): p is Uint8Array => p !== null);
  }, []);

  // ── Quiet while the app makes sound ───────────────────────────────────
  const quietRef = useRef<{ own: boolean; ownSince: number; app: boolean }>({ own: false, ownSince: 0, app: false });
  const speakTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyQuiet = useCallback(() => {
    const q = quietRef.current;
    sessionRef.current?.setQuiet(q.own || q.app);
  }, []);

  const endOwnSpeech = useCallback(() => {
    if (speakTimer.current) clearTimeout(speakTimer.current);
    speakTimer.current = null;
    if (!quietRef.current.own) return;
    quietRef.current.own = false;
    applyQuiet();
  }, [applyQuiet]);

  const speaking = tts.activeKey === SPEAK_KEY || tts.loadingKey === SPEAK_KEY;
  const wasSpeaking = useRef(false);
  useEffect(() => {
    if (speaking) wasSpeaking.current = true;
    else if (wasSpeaking.current) {
      wasSpeaking.current = false;
      endOwnSpeech();
    }
  }, [speaking, endOwnSpeech]);
  useEffect(() => () => {
    if (speakTimer.current) clearTimeout(speakTimer.current);
  }, []);

  const sirenRef = useRef<SirenHandle | null>(null);
  const stopSiren = useCallback(() => {
    sirenRef.current?.stop();
    sirenRef.current = null;
  }, []);
  useEffect(() => stopSiren, [stopSiren]);

  /**
   * An incident opened: photos and the screen's reaction (rehearsal too: it is
   * how the reaction is tuned), then speak, alert and sound the siren (armed
   * for real only). With the Sentinel screen, the alert is its banner, never a
   * modal over the face (§21.2).
   */
  // ── Sentinel's eyes (§21.5) ──
  const watchRef = useRef<VideoWatch | null>(null);
  const clipRef = useRef<{ promise: Promise<VideoClip | null>; maxMs: number } | null>(null);

  const collectVideo = useCallback(async (): Promise<VideoClip | null> => {
    const c = clipRef.current;
    clipRef.current = null;
    if (!c) return null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Rule 9: a recorder that hangs never holds the report.
    const clip = await Promise.race([c.promise, new Promise<null>(r => {
      timer = setTimeout(() => { console.warn('[guard] the video clip did not finish in time: the incident leaves without it'); r(null); }, c.maxMs);
    })]);
    if (timer !== null) clearTimeout(timer);
    return clip;
  }, []);

  const onIncidentOpen = useCallback((source: TriggerSource) => {
    const s = settingsRef.current;
    if (!s) return;
    cancelPhotos();
    cameraRefusedRef.current = false;
    photosRef.current = PHOTO_AT_MS.map(ms => schedulePhoto(ms));
    const watch = watchRef.current;
    if (watch) {
      const ms = s.videoClipS * 1000;
      clipRef.current = { promise: watch.recordClip(ms), maxMs: ms + 5_000 };
    }
    const real = guardSnapshot()?.rehearsal === false;
    const { t: tt, lang: l } = live.current;
    const words = real && s.alertModal ? alertWords(s, tt) : null;
    publishReaction({
      kind: 'open', source, effect: s.effect, expression: s.expression,
      // The lock shows the screen whatever Settings say (§21.6): the alert goes to it then.
      look: lookSnapshot(), alert: s.screen || guardSnapshot()?.locked ? words : null, at: Date.now(),
    });
    if (!real) return;
    if (s.announce) {
      quietRef.current.own = true;
      quietRef.current.ownSince = Date.now();
      applyQuiet();
      if (speakTimer.current) clearTimeout(speakTimer.current);
      speakTimer.current = setTimeout(endOwnSpeech, SPEAK_MAX_MS);
      // The watching avatar's voice (§21.3); the sentence is in the app's language, so is the reading.
      const avatar = sentinelAvatar(readAvatarBook(), s.avatarId, getActiveDesktop()?.id ?? null);
      withAvatarVoice(avatar, () => ttsRef.current.speak(SPEAK_KEY, announceSentence(s, tt), l));
    }
    if (words && !s.screen && !guardSnapshot()?.locked) setAlert(words);
    if (s.siren) {
      stopSiren();
      sirenRef.current = startSiren();
    }
  }, [cancelPhotos, schedulePhoto, applyQuiet, endOwnSpeech, stopSiren]);

  /** A later trigger of the same incident: the screen reacts again (it throttles the move itself). */
  const onTrigger = useCallback((source: TriggerSource) => {
    const s = settingsRef.current;
    if (!s) return;
    publishReaction({
      kind: 'again', source, effect: s.effect, expression: s.expression,
      look: lookSnapshot(), alert: null, at: Date.now(),
    });
  }, []);

  // The Settings page saved: new words count from the next incident on.
  useEffect(() => subscribeGuardSettings(() => {
    const next = guardSettingsSnapshot();
    if (next && settingsRef.current) settingsRef.current = next;
  }), []);

  // 🚨 One microphone for the whole app: a secondary display never opens one.
  const primary = useMemo(() => isPrimaryShellWindow(), []);
  const phase = state?.phase ?? 'disarmed';
  const active = primary && (phase === 'exit' || phase === 'armed');

  // The disarm lever: cancel the photos not taken, report what is capturing,
  // then say how it ended.
  useEffect(() => (!primary ? undefined : registerGuardEngine(
    async () => {
      cancelPhotos();
      // A disarm never waits for the rest of a clip: what was recorded leaves now.
      watchRef.current?.finishClip();
      await sessionRef.current?.flush();
    },
    cause => {
      const { t: tt, lang: l } = live.current;
      return tt('guard.tg.disarmed', { time: clock(Date.now(), l), cause: tt(`guard.cause.${cause}`) });
    },
  )), [primary, cancelPhotos]);

  // Main saw the locked app lose the focus, or a locked window asked to close (§21.6).
  useEffect(() => {
    if (!primary) return;
    const off = window.mnemo?.guard?.onEscape?.(({ why }) => {
      if (!sessionRef.current?.trigger('touch')) console.info(`[guard] escape (${why}) not counted: not armed, or within a second of the last trigger`);
    });
    return () => off?.();
  }, [primary]);

  // A hand on the locked screen, the locked window left (§21.6): from any window, into this session.
  useEffect(() => (!primary ? undefined : registerTriggerSink(source => {
    if (!sessionRef.current?.trigger(source)) console.info(`[guard] ${source} trigger not counted (not armed, or within a second of the last)`);
  })), [primary]);

  // One session from the arming gesture to the disarm.
  useEffect(() => {
    if (!active) return;
    const api = window.mnemo?.guard;
    if (!api) return;
    let cancelled = false;
    let session: GuardSession | null = null;
    let cameraTimer: ReturnType<typeof setInterval> | null = null;
    const closeEyes = (state: 'refused' | 'failed', why: string): void => {
      if (cameraTimer !== null) clearInterval(cameraTimer);
      cameraTimer = null;
      if (!watchRef.current) return;
      console.warn(`[guard] the eyes close: ${why}; sound only from now on`);
      watchRef.current.stop();
      watchRef.current = null;
      clipRef.current = null;
      publishVideoStatus({ state, share: 0 });
      publishLook(null);
    };
    /**
     * The microphone is gone. Under the lock it is not a disarm (Tony, 2026-11-06): the session
     * goes on without sound, the eyes and the touches keep watching, and main says it once on
     * Telegram. Without the lock: a disarm, said, as before (§3.3).
     */
    const failed = (code: string): void => {
      publishGuardEngineError(code);
      if (guardSnapshot()?.locked && session) {
        session.continueWithoutSound();
        const { t: tt, lang: l } = live.current;
        void withGuardDeadline('guard:disarm', api.disarm({ cause: 'mic', text: tt('guard.tg.earless', { time: clock(Date.now(), l) }) }))
          .then(r => acceptGuardState(r.data))
          .catch(err => console.error('[guard] main could not be told the microphone is lost:', err));
        return;
      }
      void requestDisarm('mic');
    };
    // The live level and the app's own sound, only while a session listens (rule 13).
    const levelTimer = setInterval(() => {
      const s = sessionRef.current;
      publishGuardLevel(s ? s.level() : null);
      // Main sees every window's sound (chime, cartridges, detached windows);
      // the TTS level and the system voice answer faster for the voice itself.
      const sounding = guardSnapshot()?.appAudible === true
        || getTtsLevel() > APP_SOUND_LEVEL || window.speechSynthesis?.speaking === true;
      const q = quietRef.current;
      if (sounding !== q.app) {
        q.app = sounding;
        applyQuiet();
      }
      // An announcement that never made a sound (no voice on this machine) ends now.
      if (q.own && !sounding && !wasSpeaking.current && Date.now() - q.ownSince > SPEAK_GRACE_MS) endOwnSpeech();
    }, LEVEL_MS);

    void (async () => {
      try {
        const res = await withGuardDeadline('guard:getSettings', api.getSettings());
        const s = res.data;
        if (cancelled) return;
        if (!res.success || !s?.calibration) {
          console.error('[guard] armed without a readable calibration, disarming:', res.error);
          failed('NOT_CALIBRATED');
          return;
        }
        settingsRef.current = s;
        session = new GuardSession({
          startCapture: h => startGuardCapture(h),
          report: async input => {
            const r = await withGuardDeadline('guard:incident', api.incident(input));
            if (!r.success) console.error('[guard] incident refused by main:', r.error);
          },
          onMicLost: () => {
            console.warn('[guard] the microphone ended');
            failed('MIC_ENDED');
          },
          now: () => Date.now(),
          caption: (at, peakDb, aboveMs, source) => {
            const { t: tt, lang: l } = live.current;
            if (source === 'touch') return tt('guard.lock.captionTouch', { time: clock(at, l) });
            if (source === 'motion') return tt('guard.video.captionMotion', { time: clock(at, l) });
            return tt('guard.tg.caption', { time: clock(at, l), db: String(Math.round(peakDb)), seconds: (aboveMs / 1000).toFixed(1) });
          },
          photoNote: count => {
            if (count > 0) return null;
            return live.current.t(cameraRefusedRef.current ? 'guard.tg.noPhotoCamera' : 'guard.tg.noPhotoFailed');
          },
          collectPhotos,
          collectVideo,
          onIncidentOpen,
          onTrigger,
        }, { thresholdDb: s.calibration.floorDb + s.marginDb, minAboveMs: s.minAboveMs });
        sessionRef.current = session;
        // The phase may have moved on while the settings were read.
        session.setArmed(guardSnapshot()?.phase === 'armed');
        try {
          const device = await session.start();
          publishGuardEngineError(null);
          console.info(`[guard] listening on "${device}"`);
        } catch (err) {
          if (cancelled) return;
          console.error('[guard] could not open the microphone:', err);
          failed(err instanceof GuardCaptureFailed ? err.code : 'MIC_FAILED');
          // Without the lock that is a disarm; under it, the eyes still open.
          if (!guardSnapshot()?.locked) return;
        }
        // The eyes, when chosen and when the camera gate says yes NOW (§21.5).
        if (s.video && !cancelled) {
          let allowed = false;
          try {
            allowed = (await withGuardDeadline('guard:getState', api.getState())).data?.cameraAllowed === true;
          } catch (err) {
            console.warn('[guard] camera state unreadable, sound only:', err);
          }
          if (!allowed) publishVideoStatus({ state: 'refused', share: 0 });
          else {
            try {
              let lookSent = false;
              const watch = await startVideoWatch({
                sensitivity: s.motionSensitivity,
                onFrame: v => {
                  if (v.look) { publishLook(v.look); lookSent = true; } else if (lookSent) { publishLook(null); lookSent = false; }
                  publishVideoStatus({ state: 'on', share: v.share });
                  if (v.triggered && !sessionRef.current?.trigger('motion')) console.info('[guard] motion not counted (not armed yet, or within a second of the last)');
                },
                onEnded: () => closeEyes('failed', 'the camera track ended'),
              });
              if (cancelled) watch.stop();
              else {
                watchRef.current = watch;
                publishVideoStatus({ state: 'on', share: 0 });
                console.info('[guard] watching with the camera');
                // The camera switch of Settings › Gestures can move while armed: asked again every 5 s.
                cameraTimer = setInterval(() => {
                  void withGuardDeadline('guard:getState', api.getState())
                    .then(r => { if (r.data?.cameraAllowed === false) closeEyes('refused', 'the camera was turned off in Settings'); })
                    .catch(err => console.warn('[guard] camera state unreadable, the eyes stay as they are:', err));
                }, CAMERA_RECHECK_MS);
              }
            } catch (err) {
              console.warn('[guard] the camera did not open, sound only:', err);
              publishVideoStatus({ state: err instanceof VideoWatchFailed && err.code === 'CAMERA_REFUSED' ? 'refused' : 'failed', share: 0 });
            }
          }
        }
      } catch (err) {
        if (cancelled) return;
        console.error('[guard] the session could not start, disarming:', err);
        failed('MIC_FAILED');
      }
    })();

    return () => {
      cancelled = true;
      clearInterval(levelTimer);
      if (cameraTimer !== null) clearInterval(cameraTimer);
      publishGuardLevel(null);
      // An incident still capturing when the armed period ends (a verified unlock, which
      // main decides alone) is reported now: main keeps it, never sends it (§21.6).
      watchRef.current?.finishClip();
      if (session) void session.flush().catch(err => console.error('[guard] the incident still capturing could not be reported:', err));
      session?.stop();
      cancelPhotos(); // a disarm never opens the camera afterwards
      stopSiren();
      watchRef.current?.stop();
      watchRef.current = null;
      clipRef.current = null;
      publishVideoStatus({ state: 'off', share: 0 });
      publishLook(null);
      quietRef.current = { own: false, ownSince: 0, app: false };
      if (sessionRef.current === session) sessionRef.current = null;
      settingsRef.current = null;
    };
  }, [active, onIncidentOpen, onTrigger, collectPhotos, collectVideo, cancelPhotos, applyQuiet, endOwnSpeech, stopSiren]);

  // At the arming gesture, the music stops (§4.4). Once per arming.
  useEffect(() => {
    if (!active) return;
    void callLocalAgentClient(ROUTINE_PLAYLIST_CARTRIDGE, 'pause', {}).then(r => {
      if (!r.ok && !String(r.error).startsWith('NOT_SERVED')) console.warn('[guard] could not pause the player:', r.error);
    });
  }, [active]);

  // The exit delay ends: the same session starts judging.
  useEffect(() => {
    sessionRef.current?.setArmed(phase === 'armed');
  }, [phase, state]);

  // The alert does not outlive the Guard: a disarm takes it down.
  useEffect(() => {
    if (!active) setAlert(null);
  }, [active]);

  return alert ? <GuardAlertModal title={alert.title} text={alert.text} onClose={() => setAlert(null)} /> : null;
}
