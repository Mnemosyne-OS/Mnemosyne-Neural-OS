// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FeedbackNudge — the one time the app asks what you think of it.
 *
 * Anchored on the RIGHT, small, and above the widgets without being over the
 * shell chrome. The beta quest HUD holds the bottom LEFT, which is why this one
 * is on the other side: two panels stacked in the same corner is the defect
 * ShellCardStack was built to end, and repeating it here would undo that.
 *
 * ⚠️ IT DOES NOT SIT IN THE CORNER, and {@link BOTTOM_PX} is why. The bottom
 * right already holds two things: `CanvasViewControls` (a 34 px row at
 * `bottom: 16`, z 9500, so ABOVE this panel and permanently there) and the two
 * shell toasts in `App.tsx` (`bottom: 24`, ~85 px tall, z 99999). Placed at
 * `bottom: 16` this panel was under both of them, which is the same defect in a
 * different corner. Anything moved into that lane has to move this too.
 *
 * It carries three things, in the order they cost the reader:
 *  - a rating, one click, which is the whole ask for most people;
 *  - words, optional, appearing once a rating is given;
 *  - two doors out to the community: Discord, and the GitHub star.
 *
 * ⚠️ CONSENT TO BE QUOTED IS ITS OWN BOX, DEFAULT OFF. The founder collects
 * these to put some of them on the website, and a message written to one person
 * is not a testimonial. The box is what separates the two, so it is never
 * pre-ticked and the Console shows which answer each message carries.
 *
 * ⚠️ IT NEVER COMES BACK. Sent or closed, it retires (see feedbackNudgeModel):
 * no "later", because a nudge with a schedule is a nag. A licence retires it
 * too, without ever showing it.
 *
 * @module components/feedback/FeedbackNudge
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Star, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { openMessagesWidget } from '../../lib/founderMessages';
import { readLicenseVerdict } from '../widgets/wallet/walletShared';
import { DiscordIcon } from '../widgets/wallet/BrandIcons';
import { useDevMode, useDevFlag, DEV_FLAG_FEEDBACK_NUDGE } from '../../lib/devMode';
import {
  decideNudge, isRetired, retire, recordLaunch, DISCORD_URL, GITHUB_URL, BOTTOM_PX,
} from './feedbackNudgeModel';

/** How long the thank-you stays before the panel retires for good. */
const CELEBRATION_MS = 5_000;

const MESSAGE_MAX = 600;

type SendState = 'idle' | 'sending' | 'sent' | 'queued' | 'cooldown' | 'error';

function openExternal(url: string): void {
  try {
    void window.mnemo?.openExternal?.(url);
  } catch (err) {
    // A dead bridge is not a reason to take the panel down.
    console.error('[FeedbackNudge] openExternal failed:', err);
  }
}

/**
 * The discreet ask for an avis, bottom-right of the primary window, shown once
 * and retired for good whether it is answered or closed (doc 101 §3.1).
 */
export default function FeedbackNudge(): React.JSX.Element | null {
  const { t, lang } = useI18n();

  /**
   * Counted once per mount of the app shell, which is once per launch.
   *
   * In an effect rather than during render: `recordLaunch` WRITES, and a write
   * in the render phase is a side effect React is allowed to run twice. Under a
   * future StrictMode that would count every launch as two, and the ask would
   * arrive a third earlier than it was meant to. Until it lands, the decision
   * sees no launches and the panel is simply absent for one frame.
   */
  const [launch, setLaunch] = useState<{ firstSeenAt: string; launches: number } | null>(null);
  useEffect(() => { setLaunch(recordLaunch(new Date().toISOString())); }, []);

  /**
   * Dev preview: the panel appears once, late, and never to a licence holder, so
   * every machine it was built on is disqualified. Both hooks run
   * unconditionally, because `&&` on the calls would skip one.
   */
  const devMode = useDevMode();
  const nudgeForced = useDevFlag(DEV_FLAG_FEEDBACK_NUDGE);
  const forced = devMode && nudgeForced;

  const [verdict, setVerdict] = useState(readLicenseVerdict);
  const [retired, setRetired] = useState(isRetired);
  /**
   * A close or a send in THIS session, kept apart from the persisted flag.
   *
   * The preview exists to ignore what localStorage REMEMBERS. It must not
   * ignore what the human just did: a panel that cannot be dismissed while
   * being previewed is the exact trap the beta quest HUD paid for.
   */
  const [dismissedNow, setDismissedNow] = useState(false);
  const [stars, setStars] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  /**
   * The founder may answer in the app (doc 101 §14). OFF by default: the
   * promise this panel makes is "signed by your wallet, nothing else", and
   * being written back to is something the author asks for, never discovers.
   */
  const [replyOk, setReplyOk] = useState(false);
  const [state, setState] = useState<SendState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [retryAfterMs, setRetryAfterMs] = useState(0);
  /** The celebration is over. Separate from the retirement, which is on disk. */
  const [hidden, setHidden] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The verdict is written by the wallet widget, which may open at any moment.
  // Re-reading on the storage event means a licence bought in this very session
  // takes the panel down rather than waiting for the next launch.
  useEffect(() => {
    const sync = (): void => setVerdict(readLicenseVerdict());
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const decision = forced
    ? { show: true, retire: false, reason: 'show' as const }
    : launch
      ? decideNudge({
        retired,
        verdict,
        firstSeenAt: launch.firstSeenAt,
        launches: launch.launches,
        nowMs: Date.now(),
      })
      : { show: false, retire: false, reason: 'too-new' as const };

  // A licence ends the ask for good, and the flag is written even though nothing
  // was ever shown: the verdict can go quiet later, and the ask must not return.
  useEffect(() => {
    if (decision.retire && !retired) { retire(); setRetired(true); }
  }, [decision.retire, retired]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  /**
   * Close for good. No question asked: someone who closes this has decided.
   *
   * Under the dev preview the flag is NOT written, so the toggle can bring the
   * panel back; the press still hides it, because it was a real press.
   */
  const dismiss = useCallback(() => {
    if (!forced) { retire(); setRetired(true); }
    setDismissedNow(true);
  }, [forced]);

  const send = useCallback(async () => {
    setState('sending');
    setError(null);
    try {
      const res = await window.mnemo.feedback.submit({
        kind: 'praise',
        message: message.trim().slice(0, MESSAGE_MAX),
        stars: stars > 0 ? stars : undefined,
        consentPublic: consent,
        replyOk,
        language: lang,
      });
      if (!res?.success) {
        setError(res?.error ?? 'UNKNOWN');
        setState('error');
        return;
      }
      const status = res.data?.status ?? 'sent';
      if (status === 'cooldown') {
        setRetryAfterMs(res.data?.retryAfterMs ?? 0);
        setState('cooldown');
      } else {
        setState(status === 'queued' ? 'queued' : 'sent');
      }
      // ⚠️ THE FLAG IS WRITTEN NOW, not when the celebration ends. It used to be
      // written by the timer, and the cleanup cancels that timer on unmount: a
      // reload inside those five seconds lost the retirement, and the next
      // launch asked again someone who had already answered.
      // The dev preview writes nothing: the message really went out, the
      // retirement it would have earned is what the toggle exists to replay.
      if (!forced) retire();
      timer.current = setTimeout(() => setHidden(true), CELEBRATION_MS);
    } catch (err) {
      console.error('[FeedbackNudge] send failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      setState('error');
    }
  }, [message, stars, consent, lang, forced, replyOk]);

  const done = state === 'sent' || state === 'queued' || state === 'cooldown';
  // `dismissedNow` is first and unconditional: the dev flag may override what
  // was REMEMBERED, never what the human just clicked. `done` keeps the panel
  // on screen through the thank-you even though the retirement is already on
  // disk.
  if (dismissedNow || hidden || (!decision.show && !done)) return null;
  const canSend = (stars > 0 || message.trim() !== '') && state !== 'sending';

  return (
    <motion.aside
      data-testid="feedback-nudge"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      aria-label={t('feedback.nudge.title')}
      style={{
        position: 'absolute', right: '16px', bottom: `${BOTTOM_PX}px`, width: '252px',
        // Above every widget (ceiling 9000), below the shell chrome (NavBar 11000).
        // Same band as the beta quest HUD, which sits in the opposite corner.
        zIndex: 9200,
        display: 'flex', flexDirection: 'column', gap: '8px',
        padding: '11px 12px', borderRadius: '10px', boxSizing: 'border-box',
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-panel, 0 8px 28px -14px rgba(0,0,0,0.6))',
      }}
    >
      <AnimatePresence mode="wait">
        {done ? <Thanks key="thanks" state={state} retryAfterMs={retryAfterMs} replyOk={replyOk} /> : (
          <motion.div
            key="ask"
            exit={{ opacity: 0 }}
            style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase',
                  letterSpacing: '0.06em', fontFamily: 'var(--font-mono, monospace)',
                }}>
                  {t('feedback.nudge.title')}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '3px', lineHeight: 1.35 }}>
                  {t('feedback.nudge.subtitle')}
                </div>
              </div>
              <button
                onClick={dismiss}
                aria-label={t('feedback.nudge.dismiss')}
                title={t('feedback.nudge.dismiss')}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer', padding: '2px',
                  color: 'var(--text-muted)', display: 'flex', flexShrink: 0,
                }}
              ><X size={12} /></button>
            </div>

            {/* The rating. One click is the whole ask for most people. */}
            <div
              style={{ display: 'flex', gap: '3px' }}
              onMouseLeave={() => setHovered(0)}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => setStars(n)}
                  onMouseEnter={() => setHovered(n)}
                  aria-label={t('feedback.nudge.starAria', { n })}
                  aria-pressed={stars === n}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: '2px',
                    display: 'flex', lineHeight: 0,
                    color: n <= (hovered || stars) ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
                    transition: 'color 120ms ease',
                  }}
                >
                  <Star size={16} fill={n <= (hovered || stars) ? 'currentColor' : 'none'} />
                </button>
              ))}
            </div>

            {/* Words, once a rating exists. Asking for prose first is how a
                one-click ask becomes a form nobody fills. */}
            {stars > 0 && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                style={{ display: 'flex', flexDirection: 'column', gap: '7px', overflow: 'hidden' }}
              >
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
                  placeholder={t('feedback.nudge.placeholder')}
                  rows={3}
                  style={{
                    width: '100%', boxSizing: 'border-box', padding: '7px 9px', borderRadius: '8px',
                    border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
                    color: 'var(--text-primary)', fontSize: '11px', outline: 'none',
                    resize: 'vertical', fontFamily: 'var(--font-family)',
                  }}
                />
                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: '6px', cursor: 'pointer',
                  fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.35,
                }}>
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    style={{ marginTop: '1px', accentColor: 'var(--accent-violet, #7c4dff)' }}
                  />
                  {t('feedback.nudge.consent')}
                </label>
                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: '6px', cursor: 'pointer',
                  fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.35,
                }}>
                  <input
                    type="checkbox"
                    checked={replyOk}
                    onChange={(e) => setReplyOk(e.target.checked)}
                    style={{ marginTop: '1px', accentColor: 'var(--success, #3fa66a)' }}
                  />
                  {t('feedback.replyOk')}
                </label>
              </motion.div>
            )}

            {state === 'error' && (
              <div style={{ fontSize: '10px', color: 'var(--text-danger, #ff6b6b)', lineHeight: 1.35 }}>
                {t('feedback.nudge.error', { error: error ?? '' })}
              </div>
            )}

            <button
              onClick={() => { void send(); }}
              disabled={!canSend}
              style={{
                padding: '6px 10px', borderRadius: '8px', cursor: canSend ? 'pointer' : 'default',
                border: '1px solid var(--border-subtle)',
                background: canSend ? 'var(--accent-violet, #7c4dff)' : 'var(--bg-surface)',
                color: canSend ? 'var(--text-on-accent, #fff)' : 'var(--text-muted)',
                fontSize: '11px', fontFamily: 'var(--font-family)',
                opacity: state === 'sending' ? 0.7 : 1,
              }}
            >
              {state === 'sending' ? t('feedback.nudge.sending') : t('feedback.nudge.send')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* The two doors out. They stay visible after sending: someone who just
          said something nice is exactly who joins a Discord. */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: '4px',
        borderTop: '1px solid var(--border-subtle)', paddingTop: '7px',
      }}>
        <LinkRow
          icon={<DiscordIcon size={11} />}
          label={t('feedback.nudge.discord')}
          onClick={() => openExternal(DISCORD_URL)}
        />
        <LinkRow
          icon={<Star size={11} />}
          label={t('feedback.nudge.github')}
          onClick={() => openExternal(GITHUB_URL)}
        />
      </div>
    </motion.aside>
  );
}

function LinkRow({ icon, label, onClick }: {
  icon: React.ReactNode; label: string; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
        background: 'none', border: 'none', cursor: 'pointer', padding: '3px 0',
        color: 'var(--text-muted)', fontSize: '10.5px', textAlign: 'left',
        fontFamily: 'var(--font-family)',
      }}
      onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
      onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
    >
      <span style={{ display: 'flex', flexShrink: 0 }}>{icon}</span>
      {label}
    </button>
  );
}

/**
 * The thank-you.
 *
 * Small, and it says what actually happened: a queued message has not reached
 * anyone yet, and telling someone it did would be a lie with a party around it.
 */
function Thanks({ state, retryAfterMs, replyOk }: { state: SendState; retryAfterMs: number; replyOk: boolean }) {
  const { t } = useI18n();
  const body = state === 'queued'
    ? t('feedback.nudge.thanksQueued')
    : state === 'cooldown'
      ? t('feedback.nudge.cooldown', { seconds: Math.ceil(retryAfterMs / 1000) })
      : t('feedback.nudge.thanksBody');

  return (
    <motion.div
      key="thanks"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      style={{ display: 'flex', flexDirection: 'column', gap: '6px', position: 'relative' }}
    >
      {/* A short burst, entirely in the accent. No emoji in the chrome (doc 59). */}
      <div aria-hidden style={{
        position: 'absolute', inset: '-6px -6px auto -6px', height: '34px',
        pointerEvents: 'none', overflow: 'hidden',
      }}>
        {SPARK_ANGLES.map((angle, i) => (
          <motion.span
            key={angle}
            initial={{ opacity: 0.9, x: 0, y: 0, scale: 1 }}
            animate={{
              opacity: 0,
              x: Math.cos((angle * Math.PI) / 180) * 46,
              y: Math.sin((angle * Math.PI) / 180) * 26,
              scale: 0.4,
            }}
            transition={{ duration: 1.1, delay: i * 0.03, ease: 'easeOut' }}
            style={{
              position: 'absolute', left: '50%', top: '14px',
              width: '4px', height: '4px', borderRadius: '50%',
              background: 'var(--accent-violet, #7c4dff)',
            }}
          />
        ))}
      </div>

      <div style={{
        fontSize: '9px', color: 'var(--accent-violet, #7c4dff)', textTransform: 'uppercase',
        letterSpacing: '0.06em', fontFamily: 'var(--font-mono, monospace)',
      }}>
        {t('feedback.nudge.badge')}
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 500 }}>
        {t('feedback.nudge.thanksTitle')}
      </div>
      <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
        {body}
      </div>
      {/* Same promise as the bug modal: whoever asked to be answered is told
          where the answer lands, and given the door to it. */}
      {replyOk && state !== 'cooldown' && (
        <button
          type="button"
          onClick={() => openMessagesWidget()}
          style={{
            alignSelf: 'flex-start', padding: 0, border: 'none', background: 'none', cursor: 'pointer',
            fontSize: '10.5px', color: 'var(--success, #3fa66a)', fontFamily: 'var(--font-family)',
          }}
        >
          {t('feedback.bug.replyWhere')} →
        </button>
      )}
    </motion.div>
  );
}

/** Twelve directions, biased upward so the burst reads as rising. */
const SPARK_ANGLES = [200, 215, 230, 245, 260, 275, 290, 305, 320, 335, 350, 185];
