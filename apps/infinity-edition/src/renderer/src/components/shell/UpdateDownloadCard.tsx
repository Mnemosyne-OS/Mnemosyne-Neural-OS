// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UpdateDownloadCard — where the update actually IS while it comes down.
 *
 * Accepting an update used to close the dialog onto nothing: ~160 MB of silence
 * on the way, and on a slow line that is minutes of an app that looks like it
 * ignored the button. Main streams `update:progress`; this is that stream, read
 * out loud.
 *
 * Two refusals it exists to keep:
 *  - an unknown total draws an INDETERMINATE bar, never 0 % (doc: absent ≠ zero);
 *  - a failure takes the card down and says nothing, because the native dialog
 *    raised by main owns that sentence — two accounts of one failure is worse
 *    than one.
 */
import { useEffect, useRef, useState } from 'react';
import { Download, CheckCircle2 } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { barWidth, formatBytes, formatDuration } from './updateDownloadFormat';

/** How long the "downloaded" state stays up before the card retires itself. */
const DONE_LINGER_MS = 10_000;

export default function UpdateDownloadCard() {
  const { t } = useI18n();
  const [snap, setSnap] = useState<UpdateDownload | null>(null);
  const [hidden, setHidden] = useState(false);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A renderer reload during the transfer has no other way back in: ask once.
  // Only a download IN FLIGHT reopens the card — a finished one would otherwise
  // pop up again on every reload for the rest of the session.
  useEffect(() => {
    let alive = true;
    window.mnemo.update.state()
      .then((res) => {
        if (alive && res?.success && res.data?.phase === 'downloading') setSnap(res.data);
      })
      .catch((e) => console.warn('[UPDATE-CARD] could not read the download state:', e));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const off = window.mnemo.update.onProgress((p) => {
      if (doneTimer.current) { clearTimeout(doneTimer.current); doneTimer.current = null; }
      // main already opened a dialog explaining the failure; a second, quieter
      // account of it next to a stalled bar helps nobody.
      if (p.phase === 'failed') { setSnap(null); return; }
      setHidden(false);
      setSnap(p);
      if (p.phase === 'downloaded') {
        doneTimer.current = setTimeout(() => setSnap(null), DONE_LINGER_MS);
      }
    });
    return () => { off(); };
  }, []);

  useEffect(() => () => { if (doneTimer.current) clearTimeout(doneTimer.current); }, []);

  if (!snap || hidden) return null;

  const done = snap.phase === 'downloaded';
  const pct = snap.pct;
  const width = barWidth(pct);
  const accent = done ? 'var(--accent-success-text, #7dd3a0)' : 'hsla(258,85%,78%,1)';

  // What the second line says depends on what was actually reported. A missing
  // total means the size line drops the "of X" half rather than inventing it.
  const size = snap.total !== null
    ? t('appUpdate.ofTotal')
      .replace('{done}', formatBytes(snap.transferred))
      .replace('{total}', formatBytes(snap.total))
    : t('appUpdate.received').replace('{done}', formatBytes(snap.transferred));
  const parts = [size];
  if (!done && snap.bytesPerSecond !== null) {
    parts.push(t('appUpdate.rate').replace('{rate}', formatBytes(snap.bytesPerSecond)));
  }
  if (!done && snap.etaSeconds !== null) {
    parts.push(t('appUpdate.eta').replace('{time}', formatDuration(snap.etaSeconds)));
  }

  return (
    <div style={{
      // Placement belongs to ShellCardStack; this card only knows its own
      // shape. `pointerEvents` opts back in over the stack's `none`.
      pointerEvents: 'auto',
      width: 300, maxWidth: '86vw',
      background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
      borderRadius: 12, padding: '12px 13px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {done
          ? <CheckCircle2 size={14} style={{ color: accent, flexShrink: 0 }} />
          : <Download size={14} style={{ color: accent, flexShrink: 0 }} />}
        <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t(done ? 'appUpdate.ready' : 'appUpdate.downloading').replace('{version}', snap.version)}
        </span>
        {pct !== null && !done && (
          <span style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>
            {Math.round(pct)}%
          </span>
        )}
        <button
          onClick={() => setHidden(true)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2, lineHeight: 1 }}
          aria-label={t('appUpdate.hide')}
        >×</button>
      </div>

      <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
        {pct === null && !done ? (
          // Size unknown: the bar sweeps instead of claiming a position.
          <div
            className="mnemo-indeterminate"
            style={{ height: '100%', width: '35%', borderRadius: 3, background: accent }}
          />
        ) : (
          <div style={{ height: '100%', width: `${done ? 100 : width}%`, borderRadius: 3, background: accent, transition: 'width 0.35s ease' }} />
        )}
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {parts.join(' · ')}
      </div>

      {done && (
        <div style={{ fontSize: 10.5, lineHeight: 1.45, color: 'var(--text-muted)' }}>
          {t('appUpdate.readyHint')}
        </div>
      )}
    </div>
  );
}
