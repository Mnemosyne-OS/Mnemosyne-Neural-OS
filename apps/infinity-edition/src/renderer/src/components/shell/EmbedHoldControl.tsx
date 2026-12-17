// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedHoldControl — the title bar's vectorisation pause (main/models/embedHold).
 *
 * - Something is being vectorised: a ⏸ button offers 30 min / 1 h / 2 h /
 *   until the next restart.
 * - A pause is on: the chip says so with the time left, and "Resume" ends it
 *   (the owed vectors are then caught up by main).
 * - The app was closed during a pause (`carried`): the menu opens by itself and
 *   asks — catch up now, or later (= held until the next restart).
 *
 * While paused, the bulk work waits (folder catch-ups, git history, document
 * images: DocWatch's `holdIngest`), and a file saved by hand still enters as
 * words with its vector owed. The chip also shows while the folder line runs,
 * since a words-only vault never embeds and would never light it otherwise.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { useDismissOnOutside } from '../../hooks/useDismissOnOutside';
import {
  HOLD_PRESETS_MIN, holdMinutesLeft, splitMinutes, type EmbedPauseView,
} from './embedHoldModel';

type HoldRequest = { minutes: number } | { untilRestart: true } | null;

/** @param compact Icons mode (titleBarMode): ⏸ alone, warning-coloured while held; the sentence in the tooltip. */
export default function EmbedHoldControl({ state, compact = false }: { state: EmbedPauseView; compact?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busyReq, setBusyReq] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [owed, setOwed] = useState<number | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hold = state.hold ?? null;
  const carried = state.carried === true;

  useDismissOnOutside(open && !carried, () => setOpen(false), [buttonRef, menuRef]);

  // The carried question opens by itself: it is the one thing main waits on.
  useEffect(() => {
    if (carried) setOpen(true);
  }, [carried]);

  // How much is owed, read when the question is on screen.
  useEffect(() => {
    if (!carried) return;
    let alive = true;
    setOwed(undefined);
    window.mnemo?.model?.embedDebt?.()
      .then((r) => {
        if (!alive) return;
        if (r?.success) setOwed(r.data.owed);
        else {
          console.warn('[EmbedHold] could not count the owed vectors:', r?.error);
          setOwed(null);
        }
      })
      .catch((err: unknown) => {
        console.warn('[EmbedHold] could not count the owed vectors:', err);
        if (alive) setOwed(null);
      });
    return () => { alive = false; };
  }, [carried]);

  // The countdown ticks only while there is one.
  useEffect(() => {
    if (!hold || hold.kind !== 'timed') return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [hold]);

  const send = (req: HoldRequest) => {
    const api = window.mnemo?.model?.setEmbedHold;
    if (!api) {
      setError(t('embedHold.failed'));
      return;
    }
    setBusyReq(true);
    setError(null);
    let timer: ReturnType<typeof setTimeout> | null = null;
    Promise.race([
      api(req),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('TIMEOUT')), 15_000); }),
    ])
      .then((r) => {
        if (r?.success) setOpen(false);
        else {
          console.warn('[EmbedHold] the pause could not be changed:', r?.error);
          setError(t('embedHold.failed'));
        }
      })
      .catch((err: unknown) => {
        console.warn('[EmbedHold] the pause could not be changed:', err);
        setError(t('embedHold.failed'));
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
        setBusyReq(false);
      });
  };

  const left = holdMinutesLeft(hold, now);
  const leftText = left === null
    ? null
    : left >= 60
      ? t('embedHold.leftHours', { h: String(splitMinutes(left).h), m: String(splitMinutes(left).m).padStart(2, '0') })
      : t('embedHold.leftMinutes', { m: String(left) });
  const chipLabel = !hold
    ? t('embedHold.pause')
    : hold.kind === 'restart'
      ? t('embedHold.pausedRestart')
      : t('embedHold.pausedFor', { time: leftText ?? '' });

  const rect = open ? buttonRef.current?.getBoundingClientRect() : undefined;
  const menuStyle: React.CSSProperties = {
    position: 'fixed',
    top: (rect?.bottom ?? 36) + 6,
    right: Math.max(8, window.innerWidth - (rect?.right ?? window.innerWidth - 8)),
    zIndex: 100000,
    minWidth: 240, maxWidth: 320,
    padding: 10, borderRadius: 10,
    background: 'var(--bg-panel)',
    border: '1px solid var(--border-subtle)',
    boxShadow: 'var(--shadow-widget)',
    color: 'var(--text-primary)', fontSize: 12,
    display: 'flex', flexDirection: 'column', gap: 6,
  };
  const itemStyle: React.CSSProperties = {
    textAlign: 'left', padding: '6px 8px', borderRadius: 6, cursor: 'pointer',
    border: '1px solid var(--border-subtle)', background: 'none',
    color: 'var(--text-primary)', fontSize: 12,
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid="embed-hold-chip"
        title={compact
          ? `${chipLabel}\n${hold ? t('embedHold.chipTitlePaused') : t('embedHold.chipTitle')}`
          : (hold ? t('embedHold.chipTitlePaused') : t('embedHold.chipTitle'))}
        aria-label={compact ? chipLabel : undefined}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 5,
          WebkitAppRegion: 'no-drag', cursor: 'pointer', borderRadius: 6,
          padding: compact ? '2px 6px' : '2px 8px', fontSize: 11, whiteSpace: 'nowrap',
          border: `1px solid ${hold ? 'var(--accent-warning)' : 'var(--border-subtle)'}`,
          background: 'none',
          color: hold ? 'var(--accent-warning)' : 'var(--text-muted)',
        } as React.CSSProperties}
      >
        <span aria-hidden>⏸</span>
        {!compact && chipLabel}
      </button>

      {open && createPortal(
        <div ref={menuRef} role="dialog" data-testid="embed-hold-menu" style={menuStyle}>
          {carried ? (
            <>
              <div style={{ fontWeight: 600 }}>{t('embedHold.carriedTitle')}</div>
              <div style={{ color: 'var(--text-muted)' }}>
                {owed === undefined
                  ? t('embedHold.counting')
                  : owed === null
                    ? t('embedHold.owedUnknown')
                    : t('embedHold.owed', { count: String(owed) })}
              </div>
              <button type="button" data-testid="embed-hold-catchup" disabled={busyReq} style={itemStyle} onClick={() => send(null)}>
                {t('embedHold.catchUpNow')}
              </button>
              <button type="button" data-testid="embed-hold-later" disabled={busyReq} style={itemStyle} onClick={() => send({ untilRestart: true })}>
                {t('embedHold.later')}
              </button>
            </>
          ) : (
            <>
              <div style={{ color: 'var(--text-muted)' }}>{t('embedHold.menuTitle')}</div>
              {HOLD_PRESETS_MIN.map((m) => (
                <button key={m} type="button" data-testid={`embed-hold-${m}`} disabled={busyReq} style={itemStyle} onClick={() => send({ minutes: m })}>
                  {m >= 60 ? t('embedHold.forHours', { h: String(m / 60) }) : t('embedHold.forMinutes', { m: String(m) })}
                </button>
              ))}
              <button type="button" data-testid="embed-hold-restart" disabled={busyReq} style={itemStyle} onClick={() => send({ untilRestart: true })}>
                {t('embedHold.untilRestart')}
              </button>
              {hold && (
                <button type="button" data-testid="embed-hold-resume" disabled={busyReq} style={{ ...itemStyle, fontWeight: 600 }} onClick={() => send(null)}>
                  {t('embedHold.resume')}
                </button>
              )}
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t('embedHold.note')}</div>
            </>
          )}
          {error && <div role="alert" style={{ color: 'var(--accent-danger)' }}>{error}</div>}
        </div>,
        document.body,
      )}
    </>
  );
}
