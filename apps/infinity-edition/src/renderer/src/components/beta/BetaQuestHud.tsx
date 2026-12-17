// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BetaQuestHud — the beta quest, out of the wallet and onto the canvas.
 *
 * It used to live as an encart inside the wallet widget: the one surface a new
 * tester has no reason to open. The steps that unblock people the most were
 * therefore the least visible ones, and the screenshots showed exactly that —
 * people stuck at 2/5 with the list they needed folded inside a closed window.
 *
 * So it is anchored, not floating: it retires ITSELF once every milestone is
 * crossed, and never comes back. Nothing to lose, nothing to rediscover. Each
 * unfinished step is a DOOR, not a label — clicking it opens the surface where
 * that step actually happens (see BETA_MILESTONE_TARGETS).
 *
 * The way out is "don't show this again", and it hides on the first click — no
 * check, no argument. It briefly verified the intelligence route first and
 * refused to hide when nothing answered; in the field that check sat spinning,
 * which made the guaranteed exit from an unclosable panel itself unclosable.
 * Someone who ticks the box has decided. The prerequisites are still named under
 * the steps (DocumentPrereqNotice), which is where that warning belongs.
 *
 * What it deliberately does NOT do: promise a reward. See betaReward — while the
 * claim seam is dormant, no reward is rendered at all, because a progress bar that
 * fills to 5/5 next to an amount is a promise, and the promise had no payer.
 *
 * @module components/beta/BetaQuestHud
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { useCreditOptOut } from '../../lib/creditPreference';
import { useDevMode, useDevFlag, DEV_FLAG_BETA_QUEST } from '../../lib/devMode';
import { useBetaJourney } from './useBetaJourney';
import { ByokDeclaration } from './ByokDeclaration';
import { DocumentPrereqNotice } from './DocumentPrereqNotice';
import type { BetaMilestone, QuestTarget } from './betaJourney';

/** Set once the quest is over — the HUD is a one-time onboarding surface. */
const RETIRED_KEY = 'mnemo:beta_quest_retired';
/** The wallet encart's old dismiss flag: a tester who closed it there stays done. */
const LEGACY_DISMISSED_KEY = 'mnemo:beta_journey_dismissed';

/** How long the 5/5 celebration stays on screen before the HUD retires for good. */
const CELEBRATION_MS = 6_000;

function isRetired(): boolean {
  try {
    return localStorage.getItem(RETIRED_KEY) === '1'
      || localStorage.getItem(LEGACY_DISMISSED_KEY) === 'true';
  } catch (err) {
    console.error('[BetaQuestHud] retirement flag unreadable:', err);
    return false;
  }
}

function retire(): void {
  try {
    localStorage.setItem(RETIRED_KEY, '1');
  } catch (err) {
    console.error('[BetaQuestHud] could not persist retirement:', err);
  }
}

interface Props {
  /** Open (or front) a canvas widget by id — the shell owns widget visibility. */
  onOpenWidget: (widgetId: string) => void;
  /** Spawn a chat widget — the last milestone's destination. */
  onOpenChat: () => void;
}

export default function BetaQuestHud({ onOpenWidget, onOpenChat }: Props) {
  const { t } = useI18n();
  const [byokDeclared] = useCreditOptOut();
  // Dev-mode preview: every dev machine is already finished, so the panel would
  // retire silently before anyone could look at it. See DEV_FLAG_BETA_QUEST.
  // Both hooks run unconditionally — `&&` on the calls would skip one.
  const devMode = useDevMode();
  const questForced = useDevFlag(DEV_FLAG_BETA_QUEST);
  const forced = devMode && questForced;

  // Retirement is decided once per mount and then latched: flipping it mid-session
  // must hide the HUD immediately, not wait for the next boot.
  const [retired, setRetired] = useState<boolean>(isRetired);
  // Read AFTER the retirement flag: a retired HUD shows nothing, so it has no
  // business polling the main process for a count nobody will see. The dev
  // preview overrides the flag here exactly as it does for the render below.
  const { journey, loading, error } = useBetaJourney({ enabled: forced || !retired });
  /**
   * An explicit "don't show this again" in THIS session, kept apart from the
   * persisted flag on purpose.
   *
   * The dev preview (`forced`) exists to ignore a past retirement so the panel
   * can be looked at — but it was ignoring the click too, so the box did
   * nothing while previewing. A preview that cannot be dismissed is the same
   * trap as an unclosable panel. The rule is now unambiguous: the dev flag
   * overrides what localStorage REMEMBERS, never what the human just did.
   */
  const [dismissedNow, setDismissedNow] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  // A tester who was ALREADY at 5/5 when this shipped never saw the quest — they
  // get no celebration, just a silent retirement on the first successful read.
  const firstReadRef = useRef(true);
  const celebrationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * "Don't show this again" — hides, full stop.
   *
   * It used to run a route check first and refuse to hide when nothing could
   * answer, on the theory that hiding the guide and then finding a mute app
   * lets someone down twice. In the field the check sat spinning on
   * "Vérification de ta config…", so the one guaranteed way out of an
   * unclosable panel was itself unclosable — a far worse failure than the one
   * it was insuring against.
   *
   * And Tony's call is the better product answer anyway: someone who ticks the
   * box has decided, and the app owes them the exit, not an argument. The
   * prerequisites are still named right there under the steps
   * (DocumentPrereqNotice), which is where that warning belongs.
   *
   * `forced` is the dev preview: the click still hides the panel for this
   * session, it just does not write the real flag, so turning the toggle off
   * and on brings it back.
   */
  const dismiss = useCallback(() => {
    if (!forced) retire();
    setDismissedNow(true);
  }, [forced]);

  useEffect(() => {
    if (!journey || forced) return; // forced preview: never celebrate, never retire
    const wasFirstRead = firstReadRef.current;
    firstReadRef.current = false;
    if (!journey.allComplete) return;

    if (wasFirstRead) { retire(); setRetired(true); return; }
    if (celebrationTimer.current) return; // celebration already running

    setCelebrating(true);
    celebrationTimer.current = setTimeout(() => {
      retire();
      setRetired(true);
      setCelebrating(false);
    }, CELEBRATION_MS);
  }, [journey, forced]);

  useEffect(() => () => {
    if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
  }, []);

  // Loading: say nothing rather than flash an empty 0/5 — an unread journey is not
  // a beginner's journey. Same for a failed read (surfaced in the console; the HUD
  // is not the place to shout at a tester about an IPC hiccup).
  // `dismissedNow` is first and unconditional: the dev flag may override what was
  // REMEMBERED, never what the human just clicked.
  if (dismissedNow || (retired && !forced) || loading || error || !journey) return null;

  const go = (target: QuestTarget) => {
    if (target.kind === 'settings') { openSettingsAt({ page: target.page, ...(target.tab ? { tab: target.tab } : {}) }); return; }
    if (target.kind === 'chat') { onOpenChat(); return; }
    onOpenWidget(target.widgetId);
  };

  /** BYOK testers are pushed to wire THEIR key, not to take the sponsored rail. */
  const labelOf = (m: BetaMilestone): string =>
    m.id === 'model' && byokDeclared && !m.done
      ? t('betaQuest.steps.modelByok')
      : t((`betaQuest.steps.${m.id}`) as Parameters<typeof t>[0]);

  const pct = Math.round((journey.completedCount / journey.total) * 100);

  /**
   * "I have my own APIs" — hung under the intelligence step, because that is the
   * step it answers. Shown while that step is open OR while the box is ticked, so
   * whoever ticks it can always untick it.
   */
  const byokRow = (!journey.milestones.find(m => m.id === 'model')?.done || byokDeclared) && (
    <div style={{ padding: '2px 6px 4px 24px' }}>
      <ByokDeclaration compact />
    </div>
  );

  return (
    <motion.aside
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      aria-label={t('betaQuest.title')}
      style={{
        position: 'absolute', left: '16px', bottom: '16px', width: '236px',
        // Above every widget (ceiling 9000), below the shell chrome (NavBar 11000).
        zIndex: 9200,
        display: 'flex', flexDirection: 'column', gap: '8px',
        padding: '10px 11px', borderRadius: '10px', boxSizing: 'border-box',
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 8px 28px -14px rgba(0,0,0,0.6)',
      }}
    >
      {/* Header — title + count. No close button: it retires itself at 5/5. */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{
          fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase',
          letterSpacing: '0.06em', fontFamily: 'var(--font-mono, monospace)',
          display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0,
        }}>
          <span style={{ color: 'var(--accent)' }}>∞</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('betaQuest.title')}
          </span>
        </span>
        <span style={{
          fontSize: '9px', fontWeight: 700, flexShrink: 0,
          color: journey.allComplete ? 'var(--accent)' : 'var(--text-secondary)',
          fontFamily: 'var(--font-mono, monospace)',
        }}>
          {journey.completedCount} / {journey.total}
        </span>
      </div>

      {/* Progress */}
      <div style={{ height: '3px', borderRadius: '2px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
        <div style={{
          width: `${pct}%`, height: '100%', background: 'var(--accent)',
          transition: 'width 400ms cubic-bezier(0.16, 1, 0.3, 1)',
        }} />
      </div>

      <AnimatePresence mode="wait">
        {celebrating ? (
          <motion.div
            key="done"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}
          >
            <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--accent)', lineHeight: 1.35 }}>
              {t('betaQuest.completeTitle')}
            </span>
            <span style={{ fontSize: '9.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              {t('betaQuest.completeBody')}
            </span>
          </motion.div>
        ) : (
          <motion.div
            key="steps"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}
          >
            {journey.milestones.map(m => {
              const isNext = journey.next?.id === m.id;
              if (m.done) {
                return (
                  <div key={m.id} style={{ display: 'flex', flexDirection: 'column' }}>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '7px',
                      padding: '4px 6px', boxSizing: 'border-box',
                    }}>
                      <span style={{ fontSize: '10px', width: '11px', textAlign: 'center', color: 'var(--accent)' }}>✓</span>
                      <span style={{
                        fontSize: '9.5px', color: 'var(--text-muted)', lineHeight: 1.3,
                        textDecoration: 'line-through', textDecorationColor: 'var(--border-subtle)',
                      }}>
                        {labelOf(m)}
                      </span>
                    </div>
                    {m.id === 'model' && byokRow}
                    {m.id === 'notes' && <DocumentPrereqNotice />}
                  </div>
                );
              }
              return (
                <div key={m.id} style={{ display: 'flex', flexDirection: 'column' }}>
                <button
                  onClick={() => go(m.target)}
                  title={t('betaQuest.openHint')}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '7px', width: '100%',
                    padding: '4px 6px', borderRadius: '6px', boxSizing: 'border-box',
                    background: isNext ? 'var(--active-bg)' : 'transparent',
                    border: `1px solid ${isNext ? 'var(--border-focus)' : 'transparent'}`,
                    color: 'inherit', cursor: 'pointer', textAlign: 'left',
                    transition: 'background 160ms ease-out, border-color 160ms ease-out',
                  }}
                  onMouseEnter={e => { if (!isNext) e.currentTarget.style.background = 'var(--bg-surface)'; }}
                  onMouseLeave={e => { if (!isNext) e.currentTarget.style.background = 'transparent'; }}
                >
                  <span style={{
                    fontSize: '10px', width: '11px', textAlign: 'center', flexShrink: 0,
                    color: isNext ? 'var(--accent)' : 'var(--text-muted)',
                  }}>○</span>
                  <span style={{
                    flex: 1, minWidth: 0, fontSize: '9.5px', lineHeight: 1.3,
                    color: isNext ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: isNext ? 600 : 400,
                  }}>
                    {labelOf(m)}
                  </span>
                  <span style={{
                    fontSize: '10px', flexShrink: 0,
                    color: isNext ? 'var(--accent)' : 'var(--text-muted)',
                  }}>→</span>
                </button>
                {m.id === 'model' && byokRow}
                {m.id === 'notes' && <DocumentPrereqNotice />}
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* The way out. Hidden during the celebration — there is nothing left to
          dismiss, the HUD is already leaving on its own. */}
      {!celebrating && (
        <div style={{ paddingTop: '7px', borderTop: '1px solid var(--border-subtle)' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={false}
              onChange={dismiss}
              style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
            />
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
              {t('betaQuest.dismiss')}
            </span>
          </label>
        </div>
      )}
    </motion.aside>
  );
}
