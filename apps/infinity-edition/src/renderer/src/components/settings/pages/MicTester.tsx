// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MicTester — live microphone level meter for Settings → Voice.
 *
 * The #1 cause of bad/garbage transcriptions ("you") is a silent mic. This lets
 * the user SEE the input level move as they speak, and re-request access. No
 * recording is kept — it's a pure live meter via an AnalyserNode.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import CustomSelect from '../../ui/CustomSelect';
import { Mic, Square } from 'lucide-react';
import { listMicrophones, openMic, readMicDeviceId, writeMicDeviceId } from '../../widgets/chat/micDevice';

interface MicTesterProps {
  t: (key: string) => string;
}

export function MicTester({ t }: MicTesterProps) {
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);      // 0..100
  const [peak, setPeak] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>(readMicDeviceId);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  /** Set once the component is gone. A `getUserMedia` that resolves AFTER the
   *  page left must hang up on itself: the cleanup already ran, so nothing else
   *  will ever stop that stream and the recording light stays on for the life
   *  of the app. */
  const goneRef = useRef(false);
  /** The device-switch restart. Untracked, it survived unmount and opened a
   *  microphone nobody could close — the leak above, through the one path that
   *  reaches `start()` without a click. */
  const restartRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (restartRef.current) { clearTimeout(restartRef.current); restartRef.current = null; }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach(tr => tr.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(err => console.warn('[MicTester] audio context close failed:', err));
    ctxRef.current = null;
    setTesting(false);
    setLevel(0);
  }, []);

  // Re-armed on SETUP, not only flipped on teardown: React remounts an effect
  // after its cleanup (StrictMode does it on every mount), and a `goneRef` that
  // only ever goes true would make `start()` bail forever on the second life of
  // this component.
  useEffect(() => {
    goneRef.current = false;
    return () => { goneRef.current = true; stop(); };
  }, [stop]);

  // Enumerate microphones on mount (labels appear once permission is granted).
  useEffect(() => {
    let alive = true;
    listMicrophones()
      .then(list => { if (alive) setDevices(list); })
      .catch(err => console.warn('[MicTester] could not list microphones:', err));
    return () => { alive = false; };
  }, []);

  const start = useCallback(async () => {
    setError(null); setPeak(0);
    try {
      const stream = await openMic('mic test');
      if (goneRef.current) { stream.getTracks().forEach(tr => tr.stop()); return; }
      streamRef.current = stream;
      // Labels are now available — refresh the device list.
      listMicrophones()
        .then(list => { if (!goneRef.current) setDevices(list); })
        .catch(err => console.warn('[MicTester] could not list microphones:', err));
      const AudioCtx: typeof AudioContext =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      setTesting(true);

      const loop = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const x = ((data[i] ?? 128) - 128) / 128; sum += x * x; }
        const rms = Math.sqrt(sum / data.length);
        const pct = Math.min(100, Math.round(rms * 320));
        setLevel(pct);
        setPeak(p => Math.max(p, pct));
        rafRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setError(name === 'NotAllowedError'
        ? t('voice.micDenied')
        : t('voice.micError'));
      stop();
    }
  }, [stop, t]);

  const changeDevice = (id: string) => {
    setDeviceId(id);
    writeMicDeviceId(id);
    // Restart on the new device. The handle is kept so `stop()` — which the
    // unmount cleanup calls — can cancel a restart that has not fired yet.
    if (testing) {
      stop();
      restartRef.current = setTimeout(() => { restartRef.current = null; void start(); }, 60);
    }
  };

  // Color the bar: red (too low), green (good).
  const barColor = level < 6 ? 'var(--text-muted)' : level < 20 ? 'var(--accent-warning-text, #e0a030)' : 'var(--accent-success-text, #5fd49a)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Input device picker */}
      {devices.length > 0 && (
        <CustomSelect
          value={deviceId}
          onChange={changeDevice}
          options={[
            { value: '', label: t('voice.micDefault') },
            ...devices.map((d, i) => ({
              value: d.deviceId,
              label: d.label || `${t('voice.micDevice')} ${i + 1}`,
            })),
          ]}
        />
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button
          onClick={() => (testing ? stop() : start())}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 9, cursor: 'pointer',
            fontSize: 12.5, fontWeight: 500,
            background: testing ? 'rgba(255,68,81,0.12)' : 'var(--bg-surface)',
            border: `1px solid ${testing ? 'rgba(255,68,81,0.4)' : 'var(--border-subtle)'}`,
            color: testing ? 'hsla(0,75%,65%,1)' : 'var(--text-secondary)',
          }}
        >
          {testing ? <Square size={14} /> : <Mic size={15} />}
          {testing ? t('voice.micTestStop') : t('voice.micTest')}
        </button>
        {testing && (
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('voice.micSpeak')}</span>
        )}
      </div>

      {/* Level meter */}
      <div style={{ height: 10, borderRadius: 5, background: 'var(--bg-void, rgba(0,0,0,0.3))', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
        <div style={{ height: '100%', width: `${level}%`, background: barColor, transition: 'width 60ms linear, background 200ms' }} />
      </div>

      {/* 2026-11-14 (voix-texte-10px): « No signal » is the diagnosis of a dead
          microphone, the #1 cause of bad transcriptions. 12 px, not 10.5. */}
      {testing && (
        <div style={{ fontSize: 12, color: peak < 6 ? 'var(--accent-danger-hover, #ff6666)' : 'var(--text-secondary)' }}>
          {peak < 6
            ? t('voice.micNoSignal')
            : `${t('voice.micPeak')}: ${peak}%`}
        </div>
      )}

      {error && <div style={{ fontSize: 12, color: 'var(--accent-danger-hover, #ff6666)' }}>⚠ {error}</div>}
    </div>
  );
}
