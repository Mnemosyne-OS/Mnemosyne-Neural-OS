// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardBadge — « Garde armée depuis 22:14 », in the title bar, beside the
 * microphone light (doc 152 §3.2). Visible in every window while the Guard is
 * anything but disarmed; nothing at all otherwise.
 *
 * One click disarms — in the PRIMARY window, the one whose engine holds the
 * microphone and can report an incident still capturing before the disarm.
 * Other displays show the same badge without the lever.
 *
 * One click disarms. 🚨 From the armed state that click is TOLD on Telegram
 * (main does it): a badge anyone in the room can press is not a silent off
 * switch.
 *
 * @module components/shell/GuardBadge
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Camera, Shield } from 'lucide-react';
import { isPrimaryShellWindow } from '../../lib/shellWindow';
import { useI18n } from '../../i18n/useI18n';
import { guardSnapshot, lastPhotoAt, requestDisarm, secondsLeft, subscribeGuard, subscribePhoto } from '../../lib/guard/guardState';

/** How long the badge says a photo was just taken (there is no camera light in the shell). */
const PHOTO_SHOWN_MS = 10_000;

function hhmm(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    console.warn('[guard] locale clock failed, using UTC:', err);
    return d.toISOString().slice(11, 16);
  }
}

/** The title-bar badge: armed since when, the exit countdown, one click disarms. */
/** @param compact Icons mode (titleBarMode): a shield, the sentence and the disarm in the tooltip. */
export default function GuardBadge({ compact = false }: { compact?: boolean } = {}) {
  const { t, lang } = useI18n();
  const state = useSyncExternalStore(subscribeGuard, guardSnapshot, guardSnapshot);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const primary = useMemo(() => isPrimaryShellWindow(), []);
  const exit = state?.phase === 'exit';
  const photoAt = useSyncExternalStore(subscribePhoto, lastPhotoAt, lastPhotoAt);
  const [photoShown, setPhotoShown] = useState(false);

  // « photo » for 10 s after each one, then gone (rule 13: the timer is cleared).
  useEffect(() => {
    if (photoAt === null) return;
    const left = PHOTO_SHOWN_MS - (Date.now() - photoAt);
    if (left <= 0) return;
    setPhotoShown(true);
    const id = setTimeout(() => setPhotoShown(false), left);
    return () => clearTimeout(id);
  }, [photoAt]);

  // The countdown ticks only while there is one (rule 13).
  useEffect(() => {
    if (!exit) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [exit]);

  if (!state || state.phase === 'disarmed') return null;

  const left = secondsLeft(state.exitEndsAt, now);
  const label = exit
    ? t('guard.badge.exit', { s: left === null ? '—' : String(left) })
    : t('guard.badge.armed', { time: state.since ? hhmm(state.since, lang) : '—' });
  const failed = state.lastSend !== null && !state.lastSend.ok;
  const color = failed ? 'var(--accent-warning)' : 'var(--accent)';

  return (
    <button
      type="button"
      data-testid="guard-badge"
      disabled={busy || !primary}
      title={[
        compact ? label : null,
        compact && state.rehearsal ? t('guard.badge.rehearsal') : null,
        failed ? t('guard.badge.sendFailed', { error: state.lastSend?.error ?? '—' }) : t('guard.badge.disarm'),
      ].filter(Boolean).join('\n')}
      aria-label={compact ? label : undefined}
      onClick={() => {
        setBusy(true);
        void requestDisarm('click').finally(() => setBusy(false));
      }}
      style={{
        display: 'flex', alignItems: 'center', gap: 5, marginLeft: 10,
        WebkitAppRegion: 'no-drag', cursor: !primary ? 'default' : busy ? 'wait' : 'pointer', borderRadius: 6,
        padding: compact ? '2px 6px' : '2px 8px', fontSize: 11, border: `1px solid ${color}`,
        background: 'none', color,
      } as React.CSSProperties}
    >
      {compact ? (
        <>
          <Shield size={13} aria-hidden data-testid="guard-badge-icon" />
          {/* The exit countdown is a number, and it is the point of the badge then. */}
          {exit && left !== null && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{left}</span>}
          {photoShown && <Camera size={12} aria-hidden data-testid="guard-badge-photo" />}
        </>
      ) : (
        <>
          <span style={{ width: 6, height: 6, borderRadius: 3, background: color }} />
          {label}
          {state.rehearsal && <span style={{ opacity: 0.7 }}>· {t('guard.badge.rehearsal')}</span>}
          {photoShown && <span data-testid="guard-badge-photo">· {t('guard.badge.photo')}</span>}
        </>
      )}
    </button>
  );
}
