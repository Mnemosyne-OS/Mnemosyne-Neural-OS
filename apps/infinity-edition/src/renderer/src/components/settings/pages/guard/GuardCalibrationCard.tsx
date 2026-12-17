// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardCalibrationCard — measure the room before trusting a threshold
 * (doc 152 §4.1). 60 s of listening, the floor = p95 of the 50 ms windows,
 * the peak = the loudest. A measurement, never a chosen number: a silent or
 * too-short listen is refused with its reason, never saved.
 *
 * The microphone opens on the person's press and closes when the card says
 * so, on cancel, or when the page goes away (rule 10).
 *
 * @module settings/pages/guard/GuardCalibrationCard
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelBtn, panelCard } from '../../panelStyles';
import { GuardCaptureFailed, startGuardCapture, type GuardCapture } from '../../../../lib/guard/guardCapture';
import { LevelWindows, calibrationFrom } from '../../../../lib/guard/guardSignal';
import { guardErrorText } from '../../../../lib/guard/guardMessages';
import GuardSettingsLink from './GuardSettingsLink';

const CALIBRATION_SECONDS = 60;

type Phase =
  | { kind: 'idle' }
  | { kind: 'running'; left: number; db: number | null }
  | { kind: 'refused'; reason: 'too-short' | 'silent' | 'mic'; code?: string };

export default function GuardCalibrationCard({ settings, disabled, onMeasured }: {
  settings: GuardSettings;
  /** True while the Guard is armed: the threshold it uses must not move under it. */
  disabled: boolean;
  onMeasured: (c: GuardCalibration) => void;
}) {
  const { t, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const run = useRef<{ cap: GuardCapture | null; timer: ReturnType<typeof setInterval> | null; cancelled: boolean } | null>(null);

  const stop = (): void => {
    const r = run.current;
    run.current = null;
    if (!r) return;
    r.cancelled = true;
    if (r.timer !== null) clearInterval(r.timer);
    r.cap?.stop();
  };

  // Rule 10: the microphone never outlives the page.
  useEffect(() => stop, []);

  const start = async (): Promise<void> => {
    stop();
    const r = { cap: null as GuardCapture | null, timer: null as ReturnType<typeof setInterval> | null, cancelled: false };
    run.current = r;
    const windows = new LevelWindows();
    const levels: number[] = [];
    let last: number | null = null;
    setPhase({ kind: 'running', left: CALIBRATION_SECONDS, db: null });
    try {
      r.cap = await startGuardCapture({
        onSamples: s => {
          for (const w of windows.push(s)) {
            levels.push(w.db);
            last = w.db;
          }
        },
        onEnded: () => {
          if (r.cancelled) return;
          stop();
          setPhase({ kind: 'refused', reason: 'mic', code: 'MIC_ENDED' });
        },
      });
    } catch (err) {
      if (r.cancelled) return;
      run.current = null;
      setPhase({ kind: 'refused', reason: 'mic', code: err instanceof GuardCaptureFailed ? err.code : 'MIC_FAILED' });
      return;
    }
    if (r.cancelled) {
      r.cap.stop();
      return;
    }
    const device = r.cap.deviceLabel || null;
    const startedAt = Date.now();
    r.timer = setInterval(() => {
      const left = Math.max(0, CALIBRATION_SECONDS - Math.floor((Date.now() - startedAt) / 1000));
      setPhase({ kind: 'running', left, db: last });
      if (left > 0) return;
      stop();
      const res = calibrationFrom(levels);
      if (!res.ok) {
        setPhase({ kind: 'refused', reason: res.reason });
        return;
      }
      setPhase({ kind: 'idle' });
      onMeasured({ floorDb: res.floorDb, peakDb: res.peakDb, at: new Date().toISOString(), device });
    }, 250);
  };

  const cal = settings.calibration;
  const running = phase.kind === 'running';

  return (
    <div style={panelCard} data-testid="guard-calibration">
      <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 4 }}>{t('guard.cal.title')}</div>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.5 }}>{t('guard.cal.hint')}</p>

      {cal ? (
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 10px' }} data-testid="guard-cal-result">
          {t('guard.cal.result', {
            floor: cal.floorDb.toFixed(1),
            peak: cal.peakDb.toFixed(1),
            threshold: (cal.floorDb + settings.marginDb).toFixed(1),
          })}
          {' · '}
          {t('guard.cal.at', { date: new Date(cal.at).toLocaleString(lang) })}
        </p>
      ) : (
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 10px' }}>{t('guard.cal.none')}</p>
      )}

      {running && (
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 10px' }} data-testid="guard-cal-running">
          {t('guard.cal.running', { s: String(phase.left) })}
          {' · '}
          {t('guard.cal.level', { db: phase.db === null || !Number.isFinite(phase.db) ? '—' : phase.db.toFixed(1) })}
        </p>
      )}
      {phase.kind === 'refused' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '0 0 10px' }}>
          <p role="alert" style={{ fontSize: 12, color: 'var(--accent-warning)', margin: 0 }}>
            {phase.reason === 'mic'
              ? t('guard.cal.micError', { error: guardErrorText(phase.code ?? 'MIC_FAILED', t) })
              : t(phase.reason === 'silent' ? 'guard.cal.silent' : 'guard.cal.tooShort')}
          </p>
          {/* 2026-11-14 (renvois-sans-lien): silence means the wrong microphone
              is chosen; the sentence names Settings › Voice, the button opens
              its Listening tab, where the microphone is picked and tested. */}
          {phase.reason === 'silent' && (
            <GuardSettingsLink to={{ page: 'voice', tab: 'listen' }} label={t('nav.voice')} testId="guard-cal-open-voice" />
          )}
        </div>
      )}

      {disabled ? (
        <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.cal.busyArmed')}</p>
      ) : running ? (
        <button type="button" style={panelBtn} onClick={() => { stop(); setPhase({ kind: 'idle' }); }}>
          {t('guard.cal.cancel')}
        </button>
      ) : (
        <button type="button" style={panelBtn} onClick={() => { void start(); }} data-testid="guard-cal-start">
          {t('guard.cal.start', { s: String(CALIBRATION_SECONDS) })}
        </button>
      )}
    </div>
  );
}
