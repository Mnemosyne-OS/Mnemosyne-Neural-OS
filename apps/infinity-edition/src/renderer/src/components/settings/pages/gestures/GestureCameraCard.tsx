// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureCameraCard — the permission, the device, and the proof.
 *
 * 🚨 THE SELECTOR IS THE PERMISSION, NOT A PREFERENCE ABOUT ONE. Main's
 * `cameraGate` answers every `getUserMedia`, and this control is the only
 * thing that opens it. That is why it reads "blocked / allowed" rather than
 * "gestures off / on": it says what it actually does, and both positions are
 * NAMED. A checkbox states one thing and leaves its opposite to be inferred
 * from the absence of a tick — the wrong shape for a control whose off
 * position is a promise about who can see you.
 *
 * 🎭 AND IT IS PROVABLE. A control whose only effect is invisible reads as a
 * dead control, so the card carries a live test: allow it, press test, see
 * yourself. Block it and the same press cannot be made. Nothing is recorded —
 * the preview is a live stream and the tracks are stopped on every exit path.
 *
 * 🚨 THREE REFUSALS, THREE SENTENCES (the doc 90 lesson): the OS refusing, no
 * camera on the machine, and a camera another app is holding are three
 * different next steps. Folded into "camera error", two people out of three
 * are sent to do the one thing that cannot help them.
 *
 * Split out of `GestureSettings.tsx` when the page had grown to eight inline
 * cards — this one owns a MediaStream and its teardown, which is the part of
 * the page nobody should have to scroll past to read anything else.
 *
 * @module settings/pages/gestures/GestureCameraCard
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Play, Square } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelCard, panelBtn, panelField } from '../../panelStyles';
import SegmentedChoice from '../../SegmentedChoice';
import { cameraErrorKey } from '../../../canvas/gesture/cameraErrors';
import { withDeadline } from '../../../../../../shared/lib/withDeadline';

/** How long the OS gets to hand over the camera for the preview. */
const CAMERA_TEST_MS = 15_000;

export interface GestureCameraCardProps {
  enabled: boolean;
  cameraId: string | null;
  onEnabledChange: (next: boolean) => void;
  onCameraChange: (next: string | null) => void;
  /** What the last save failed with, or null. Rendered here because this is
   *  where the control that triggered it lives. */
  saveErr: string | null;
}

/**
 * The camera permission selector, the device picker and the live camera
 * test. The selector IS the permission (gesture:set), never a preference.
 */
export default function GestureCameraCard({
  enabled, cameraId, onEnabledChange, onCameraChange, saveErr,
}: GestureCameraCardProps) {
  const { t } = useI18n();

  /** null = not enumerated yet. [] = enumerated and there are none. */
  const [cameras, setCameras] = useState<MediaDeviceInfo[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [testing, setTesting] = useState(false);
  /** A getUserMedia call is in flight: the button is held until it answers. */
  const [pending, setPending] = useState(false);
  const [testErr, setTestErr] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** False once the card is gone, so a late stream can stop itself. */
  const aliveRef = useRef(true);
  /**
   * 🚨 Which test a stream still on its way belongs to. getUserMedia takes as
   * long as the OS takes, and `testing` only became true AFTER it answered —
   * so a second press, "Blocked", or another device picked while it pended all
   * ran `stopTest()` against a stream that did not exist yet, and the one that
   * then arrived was kept: a preview under "Blocked", the wrong device, or two
   * streams with the first orphaned and the camera light on until quit. Every
   * stop bumps the generation; a stream that arrives for an older one is
   * closed on the spot.
   */
  const genRef = useRef(0);
  const pendingRef = useRef(false);

  const stopTest = useCallback(() => {
    genRef.current += 1;
    pendingRef.current = false;
    streamRef.current?.getTracks().forEach(tr => tr.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setTesting(false);
    setPending(false);
  }, []);

  // Rule 10: a live camera must not survive the page being left — including a
  // camera still being handed to us when the page goes (see startTest).
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; stopTest(); };
  }, [stopTest]);

  // Blocking the camera must also close what is open right now, or the
  // control says "blocked" over a running preview.
  useEffect(() => { if (!enabled) stopTest(); }, [enabled, stopTest]);

  const listCameras = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setCameras(all.filter(d => d.kind === 'videoinput'));
      setListFailed(false);
    } catch (err) {
      // 🎭 Could not ask ≠ there are none. The page must not tell someone with
      // a camera that they have none.
      console.error('[GESTURES] could not enumerate devices:', err);
      setListFailed(true);
      setCameras(null);
    }
  }, []);

  useEffect(() => { void listCameras(); }, [listCameras]);

  const startTest = useCallback(async () => {
    // One call at a time: a second press while the OS is still answering the
    // first would open a second stream. The button is disabled meanwhile, but
    // two clicks can land before React redraws it.
    if (pendingRef.current) return;
    const gen = ++genRef.current;
    pendingRef.current = true;
    setPending(true);
    setTestErr(null);
    try {
      const opening = navigator.mediaDevices.getUserMedia({
        video: cameraId ? { deviceId: { exact: cameraId } } : true,
      });
      // Reported by withDeadline below; this only keeps the promise from
      // being flagged unhandled when the deadline wins.
      opening.catch(() => undefined);
      // Rule 9: an open that never answers kept the button greyed until the
      // page was left. A stream arriving after we gave up is stopped at once.
      const stream = await withDeadline('camera test', CAMERA_TEST_MS, opening).catch((err: unknown) => {
        void opening.then(late => late.getTracks().forEach(tr => tr.stop()), () => undefined);
        throw err;
      });
      // 🚨 The card may be gone by now, or this test may have been stopped
      // while the OS was still answering (Blocked pressed, another device
      // picked, Settings left). Every one of those bumped the generation, and
      // a stream kept past that point is a camera nobody can close: the light
      // stayed on until the app quit.
      if (!aliveRef.current || gen !== genRef.current) {
        stream.getTracks().forEach(tr => tr.stop());
        return;
      }
      streamRef.current = stream;
      setTesting(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        // 🚨 Playback trouble is NOT camera trouble, and must not be reported
        // as it: the stream is already open here, so letting a refused
        // autoplay fall into the catch below would print "the camera could not
        // be opened" over a camera that is working. Its own try, on its own.
        //
        // 🪤 A try/catch rather than `.catch()`: `play()` returns a promise in
        // Chromium but not everywhere, and `undefined.catch` is a TypeError
        // that would land in exactly the branch this exists to avoid.
        //
        // Rule 7: never swallowed in silence — the first frame still paints,
        // so it is a log and not a banner.
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.warn('[GESTURES] preview autoplay refused (the frame still shows):', playErr);
        }
      }
      // Labels only exist once access was granted: re-read them now.
      void listCameras();
    } catch (err) {
      // A refusal for a test that was already stopped is not this card's
      // error to show: a newer test may be running, and stopping it here would
      // close the stream the human is looking at.
      if (gen !== genRef.current) {
        console.warn('[GESTURES] camera test failed after it was stopped:', err);
        return;
      }
      console.error('[GESTURES] camera test failed:', err);
      setTestErr(cameraErrorKey(err));
      stopTest();
    } finally {
      if (gen === genRef.current) {
        pendingRef.current = false;
        if (aliveRef.current) setPending(false);
      }
    }
  }, [cameraId, listCameras, stopTest]);

  const hint: React.CSSProperties = {
    fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0,
  };

  return (
    <div style={panelCard}>
      <h3 style={{
        fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)',
        margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '6px',
      }}>
        <Camera size={13} />{t('gestures.camera.title')}
      </h3>

      <p style={{ ...hint, marginBottom: '10px' }}>{t('gestures.camera.switchHint')}</p>

      <SegmentedChoice<'off' | 'on'>
        label={t('gestures.camera.switch')}
        value={enabled ? 'on' : 'off'}
        onChange={next => onEnabledChange(next === 'on')}
        options={[
          {
            id: 'off',
            label: t('gestures.camera.stateOff'),
            hint: t('gestures.camera.stateOffHint'),
            icon: <CameraOff size={15} />,
          },
          {
            id: 'on',
            label: t('gestures.camera.stateOn'),
            hint: t('gestures.camera.stateOnHint'),
            icon: <Camera size={15} />,
          },
        ]}
      />

      {saveErr && (
        <p style={{ ...hint, color: 'var(--accent-red, #e5484d)', margin: '10px 0 0' }}>
          {t('gestures.saveFailed')} {saveErr}
        </p>
      )}

      {/* Device picker. 🎭 Three different things to say, not one. */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
        marginTop: '14px', marginBottom: '10px',
      }}>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          {t('gestures.camera.device')}
        </span>
        {listFailed ? (
          <span style={hint}>{t('gestures.camera.listFailed')}</span>
        ) : cameras === null ? (
          <span style={hint}>…</span>
        ) : cameras.length === 0 ? (
          <span style={hint}>{t('gestures.camera.noneFound')}</span>
        ) : (
          <select
            aria-label={t('gestures.camera.device')}
            value={cameraId ?? ''}
            onChange={e => {
              // 🎭 A live preview belongs to the camera it was opened with.
              // Leaving it running under a changed selection shows device A
              // while the control says B — a picture of the wrong thing is
              // worse than no picture.
              stopTest();
              onCameraChange(e.target.value || null);
            }}
            style={{ ...panelField, maxWidth: '260px' }}
          >
            <option value="">{t('gestures.camera.deviceDefault')}</option>
            {cameras.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {/* A label is empty until access has been granted once. */}
                {d.label || `${t('gestures.camera.device')} ${i + 1}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => (testing ? stopTest() : void startTest())}
          // Held while the OS is still answering: a second press during that
          // wait would open a second stream (see genRef).
          disabled={!enabled || pending}
          style={{
            ...panelBtn,
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            opacity: enabled && !pending ? 1 : 0.5,
            cursor: enabled && !pending ? 'pointer' : 'not-allowed',
          }}
        >
          {testing ? <Square size={12} /> : <Play size={12} />}
          {testing ? t('gestures.camera.stop') : t('gestures.camera.test')}
        </button>
        {!enabled && <span style={hint}>{t('gestures.camera.offHint')}</span>}
        {testErr && (
          <span style={{ ...hint, color: 'var(--accent-red, #e5484d)' }}>{t(testErr)}</span>
        )}
      </div>

      {/* The preview stays mounted so the stream has somewhere to land the
          instant it arrives; it is only given height while it is live. */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        style={{
          display: testing ? 'block' : 'none',
          width: '100%', maxWidth: '320px', marginTop: '10px',
          borderRadius: '8px', border: '1px solid var(--border-subtle)',
          // Mirrored: a preview of yourself that moves the wrong way is the
          // single most disorienting thing a camera panel can do.
          transform: 'scaleX(-1)',
        }}
      />
    </div>
  );
}
