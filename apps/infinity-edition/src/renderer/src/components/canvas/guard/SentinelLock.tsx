// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SentinelLock — the unlock of the locked Sentinel screen (doc 152 §21.6).
 *
 *  - Any touch (a key, a press, the pointer moving a fair way) opens the pad.
 *    Once armed, the FIRST touch is a trigger at once (source `touch`): the
 *    photos are taken while the hand is on the computer, not half a minute
 *    later. The send waits for the entry delay in main, and a verified unlock
 *    in that time cancels it, so the delay is counted once. The pad shows the
 *    time left before the send. Touches during the next
 *    {@link TOUCH_QUIET_S} s (typing the code) are not new triggers.
 *    During the exit delay a touch only opens the pad: it is the person
 *    leaving, and the ears do not judge yet either.
 *  - The code is checked by main; a wrong code says so, and the third one in
 *    a row is an intrusion main names: it becomes a trigger here.
 *  - Windows Hello / Touch ID when this machine has one: main shows the
 *    system's box and lowers the locked windows for it.
 *  - Leaving the app (Alt+Tab, the Windows key) and closing a locked window
 *    are seen by main, which tells the primary window's engine (guard:escape).
 *
 * Every text Telegram receives at the disarm is written here, in the app's
 * language, like every other disarm line.
 *
 * @module components/canvas/guard/SentinelLock
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withGuardDeadline } from '../../../lib/guard/guardState';
import { requestTrigger } from '../../../lib/guard/guardReaction';
import { guardClock } from '../../../lib/guard/guardClock';

/** After a touch's trigger, the touches of this long (typing the code) open nothing new. */
const TOUCH_QUIET_S = 15;
/** The pointer moving this far (px, summed) is a touch; a hair's breath is not. */
const MOVE_PX = 40;
/** A Windows Hello box waits up to a minute for the person (main's own deadline). */
const BIOMETRIC_MS = 65_000;

/** The unlock pad of the locked Sentinel screen, and the watch on every touch. */
export default function SentinelLock({ state, settings }: { state: GuardState; settings: GuardSettings }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState<GuardLockInfo['biometric']>(null);
  /** When the last touch was made a trigger; null = none watched now. */
  const [touchAt, setTouchAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  // Which biometric this machine has (main asks once per session).
  useEffect(() => {
    const api = window.mnemo?.guard;
    if (!api?.lockInfo) return;
    let cancelled = false;
    void withGuardDeadline('guard:lockInfo', api.lockInfo())
      .then(r => { if (!cancelled && r.success && r.data) setBio(r.data.biometric); })
      .catch(err => console.warn('[guard] lock info unreadable, the code alone:', err));
    return () => { cancelled = true; };
  }, []);

  // A touch opens the pad; armed, the first one is a trigger at once.
  const touchRef = useRef<number | null>(null);
  touchRef.current = touchAt;
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  useEffect(() => {
    let moved = 0;
    let last: { x: number; y: number } | null = null;
    const touched = () => {
      setOpen(true);
      if (phaseRef.current !== 'armed' || touchRef.current !== null) return;
      const at = Date.now();
      touchRef.current = at;
      setTouchAt(at);
      requestTrigger('touch');
    };
    const onMove = (e: PointerEvent) => {
      if (last) moved += Math.abs(e.clientX - last.x) + Math.abs(e.clientY - last.y);
      last = { x: e.clientX, y: e.clientY };
      if (moved > MOVE_PX) { moved = 0; touched(); }
    };
    window.addEventListener('keydown', touched);
    window.addEventListener('pointerdown', touched);
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('keydown', touched);
      window.removeEventListener('pointerdown', touched);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  // The quiet after a touch ends: the next touch is a trigger again.
  const quietS = Math.max(TOUCH_QUIET_S, settings.entryDelayS);
  useEffect(() => {
    if (touchAt === null) return;
    const id = setTimeout(() => { touchRef.current = null; setTouchAt(null); }, Math.max(0, touchAt + quietS * 1000 - Date.now()));
    return () => clearTimeout(id);
  }, [touchAt, quietS]);

  // The countdowns tick only while one shows (rule 13).
  const blockedUntil = state.unlockBlockedUntil ? Date.parse(state.unlockBlockedUntil) : null;
  const sendAt = touchAt !== null && settings.entryDelayS > 0 ? touchAt + settings.entryDelayS * 1000 : null;
  const ticking = (sendAt !== null && sendAt > now) || (blockedUntil !== null && blockedUntil > now);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [ticking]);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const disarmLine = (cause: 'causeCode' | 'causeBiometric') => t('guard.tg.disarmed', { time: guardClock(Date.now(), lang), cause: t(`guard.lock.${cause}`) });

  const tryCode = async () => {
    const api = window.mnemo?.guard;
    if (!api?.unlock || !code || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await withGuardDeadline('guard:unlock', api.unlock({ method: 'code', code, text: disarmLine('causeCode') }));
      setCode('');
      if (r.success) return;
      if (r.data?.intrusion) requestTrigger('touch');
      setMsg(r.error === 'WAIT' || r.data?.waitUntil ? null : t('guard.lock.wrong'));
    } catch (err) {
      console.error('[guard] unlock failed:', err);
      setMsg(t('guard.lock.bioRefused', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const tryBiometric = async () => {
    const api = window.mnemo?.guard;
    if (!api?.unlock || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await withGuardDeadline('guard:unlock', api.unlock({
        method: 'biometric', reason: t('guard.lock.helloReason'), text: disarmLine('causeBiometric'),
      }), BIOMETRIC_MS);
      if (!r.success) setMsg(t('guard.lock.bioRefused', { error: r.error ?? '—' }));
    } catch (err) {
      console.error('[guard] biometric unlock failed:', err);
      setMsg(t('guard.lock.bioRefused', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const waitS = blockedUntil !== null && blockedUntil > now ? Math.ceil((blockedUntil - now) / 1000) : null;
  // The time left before the touch's incident leaves for Telegram (the entry delay, main holds it).
  const watchS = sendAt !== null && sendAt > now ? Math.ceil((sendAt - now) / 1000) : null;
  // Under the lock a lost microphone keeps Sentinel armed without sound (Tony, 2026-11-06).
  const micLost = state.earless === true || state.phase === 'disarmed';

  return (
    <div className="sn-lock" data-testid="sentinel-lock">
      <div className="sn-lock-title"><span aria-hidden>🔒</span> {t('guard.lock.locked')}</div>
      {micLost && <div className="sn-hint" role="status" data-testid="sentinel-mic-lost">{t('guard.lock.micLost')}</div>}
      {watchS !== null && <div className="sn-lock-watch" role="status" data-testid="sentinel-watch">{t('guard.lock.watched', { s: String(watchS) })}</div>}
      {!open ? (
        <button type="button" className="sn-btn" onClick={() => setOpen(true)} data-testid="sentinel-unlock-open">{t('guard.lock.unlock')}</button>
      ) : (
        <form
          className="sn-lock-pad"
          onSubmit={e => { e.preventDefault(); void tryCode(); }}
        >
          <input
            ref={inputRef}
            type="password"
            autoComplete="off"
            aria-label={t('guard.lock.enterCode')}
            placeholder={t('guard.lock.enterCode')}
            className="sn-lock-input"
            value={code}
            maxLength={32}
            disabled={busy || waitS !== null}
            onChange={e => setCode(e.target.value)}
            data-testid="sentinel-code"
          />
          <button type="submit" className="sn-btn" disabled={busy || waitS !== null || !code}>{t('guard.lock.submit')}</button>
          {bio && (
            <button type="button" className="sn-btn" disabled={busy} onClick={() => { void tryBiometric(); }} data-testid="sentinel-biometric">
              {t(bio === 'touch-id' ? 'guard.lock.withTouchId' : 'guard.lock.withHello')}
            </button>
          )}
        </form>
      )}
      {waitS !== null && <div className="sn-lock-msg" role="alert">{t('guard.lock.wait', { s: String(waitS) })}</div>}
      {msg && <div className="sn-lock-msg" role="alert" data-testid="sentinel-lock-msg">{msg}</div>}
    </div>
  );
}
