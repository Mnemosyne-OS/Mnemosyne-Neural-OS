// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LiveToggle — « Suivre en direct » in the Recorder, while a recording runs
 * (doc 154 lot 9).
 *
 * The live view loads a Whisper model for the length of the meeting, so it is
 * a gesture, never a default. Its state comes from main (`recorder.onLive`,
 * and `recorder.list` once at mount for a window opened mid-meeting); the
 * line under the button is the same sentence the card says (`liveStatus`).
 * The card itself is raised by the canvas, not here.
 *
 * The view is asked for with the Whisper model chosen in Settings › Voice
 * when it is one the sidecar runs, and with the app's language — the same two
 * the orb listens with, so the live view and the orb share one loaded model.
 * A view that stopped on its own (failed, no engine) offers « Suivre en
 * direct » again: one click starts it over.
 */
import { useEffect, useState } from 'react';
import { Radio, Square } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { liveStatus } from './meetingLiveCard';
import { liveStartRequest } from './liveStartRequest';

/** The toggle and its one status line. Mounted only while a recording runs. */
export default function LiveToggle({ sessionId }: { sessionId: string }) {
  const { t, lang } = useI18n();
  const [live, setLive] = useState<MeetingLiveState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let pushed = false;
    const off = window.mnemo.recorder.onLive((s) => { pushed = true; if (alive) setLive(s); });
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.recorder.list(), 'recorder.list');
        if (alive && !pushed && res?.success && res.data) setLive(res.data.live ?? null);
      } catch (err) {
        console.warn('[LiveToggle] could not read the live view:', err instanceof Error ? err.message : err);
      }
    })();
    return () => { alive = false; off(); };
  }, []);

  // A view about another recording is not this recording's.
  const mine = live && live.sessionId === sessionId ? live : null;
  /** Running, as opposed to stopped on its own: only a running view offers « Arrêter ». */
  const running = mine !== null && mine.phase !== 'failed' && mine.phase !== 'unavailable';

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (running) {
        const res = await withIpcTimeout(window.mnemo.recorder.liveStop(), 'recorder.liveStop');
        if (res?.success) setLive(null);
        else setError(res?.error ?? 'NO_ANSWER');
      } else {
        const res = await withIpcTimeout(window.mnemo.recorder.liveStart(liveStartRequest(lang)), 'recorder.liveStart');
        if (res?.success && res.data) setLive(res.data);
        else setError(res?.error ?? 'NO_ANSWER');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'FAILED');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button
        type="button"
        data-testid="recorder-live-toggle"
        aria-pressed={running}
        disabled={busy}
        title={t('meetingLive.toggleHint')}
        onClick={() => { void toggle(); }}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
          fontSize: 11, padding: '4px 10px', borderRadius: 6, cursor: busy ? 'wait' : 'pointer',
          background: 'none', border: `1px solid ${running ? 'var(--accent)' : 'var(--border-subtle)'}`,
          color: running ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        {running ? <Square size={11} /> : <Radio size={11} />}
        {running ? t('meetingLive.toggleOff') : t('meetingLive.toggleOn')}
      </button>
      {mine && (
        <span data-testid="recorder-live-status" style={{ fontSize: 10, color: mine.phase === 'failed' || mine.phase === 'unavailable' || mine.behind ? 'var(--accent-danger)' : 'var(--text-muted)' }}>
          {liveStatus(mine, t)}
        </span>
      )}
      {error && (
        <span role="alert" style={{ fontSize: 10, color: 'var(--accent-danger)' }}>{t('meetingLive.toggleError', { code: error })}</span>
      )}
    </div>
  );
}
