// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatActionBar — the three things a conversation can be TURNED INTO, one click
 * above the composer: remember its facts, make tasks of it, carry out the last
 * request in the To-do and the Agenda.
 *
 * They used to sit at the bottom of the settings panel, behind the cog and below
 * the retrieval mechanics: three of the most useful gestures of the chat, found
 * only by someone who opened the panel AND scrolled it. Field report: « these
 * three buttons should be easier to reach ».
 *
 * Why here and not in the quick rail: the rail already stacks 12 buttons and
 * cannot scroll (it would clip the panels that open sideways out of it), so the
 * widget's minimum height is tied to it. A panel above the composer costs one or
 * two lines of conversation instead, and carries WORDS — an icon was exactly
 * what the same report said nobody could read.
 *
 * A titled panel that folds, with one colour family per action: plain grey chips
 * were « not visible » (second field report). Folded, it keeps its title line, so
 * the way back is always on screen.
 *
 * Rendered only once the conversation has something to act on: every one of the
 * three reads the exchange, and a row of controls that can do nothing on an
 * empty chat is a row of dead buttons.
 *
 * Presentational: the handlers and busy flags live in ChatWidget.
 */
import { useState, type ReactNode } from 'react';
import { useHoverTip } from './useHoverTip';

/** Folded or not, remembered per machine: a convenience, never state that must survive. */
const FOLDED_KEY = 'mnemo:chat_actions_folded';

type ActionId = 'facts' | 'tasks' | 'ops';

/**
 * One theme family per action, so the three read apart at a glance. Teal writes
 * MEMORY, green writes TASKS, blue reads the last request into To-do and Agenda
 * changes.
 */
const TONE: Record<ActionId, { bg: string; border: string; text: string }> = {
  facts: { bg: 'var(--accent-teal-bg)', border: 'var(--accent-teal-border)', text: 'var(--accent-teal-text)' },
  tasks: { bg: 'var(--accent-success-bg)', border: 'var(--accent-success-border)', text: 'var(--accent-success-text)' },
  ops: { bg: 'var(--accent-info-bg)', border: 'var(--accent-info-border)', text: 'var(--accent-info-text)' },
};

export interface ChatActionBarProps {
  t: (key: string) => string;
  /** Absent = memory is off for this conversation, so there is nothing to write facts into. */
  onExtractFacts?: () => void;
  isExtractingFacts?: boolean;
  onPlanTasks?: () => void;
  isPlanningTasks?: boolean;
  onAskOps?: () => void;
  isPlanningOps?: boolean;
  /** An answer is still arriving: the conversation is not finished yet. */
  disabled?: boolean;
  /** Drawn at the end of the chip line: the whole conversation into Obsidian (doc 174 §20). */
  extra?: ReactNode;
}

function readFolded(): boolean {
  try { return localStorage.getItem(FOLDED_KEY) === '1'; } catch (err) {
    console.warn('[chat] action panel fold state unreadable, shown open:', err);
    return false;
  }
}

export function ChatActionBar(props: ChatActionBarProps): JSX.Element | null {
  const { t } = props;
  const tip = useHoverTip();
  const [folded, setFolded] = useState<boolean>(readFolded);

  const toggleFolded = (): void => {
    const next = !folded;
    setFolded(next);
    try { localStorage.setItem(FOLDED_KEY, next ? '1' : '0'); } catch (err) {
      console.warn('[chat] action panel fold state not saved, it resets on reload:', err);
    }
  };

  const actions = [
    props.onExtractFacts && {
      id: 'facts' as const, run: props.onExtractFacts, busy: !!props.isExtractingFacts,
      label: t('chat.actions.facts'), busyLabel: t('chat.extractingFacts'), hint: t('chat.extractFactsHint'),
    },
    props.onPlanTasks && {
      id: 'tasks' as const, run: props.onPlanTasks, busy: !!props.isPlanningTasks,
      label: t('chat.actions.tasks'), busyLabel: t('chat.planningTasks'), hint: t('chat.planTasksHint'),
    },
    props.onAskOps && {
      id: 'ops' as const, run: props.onAskOps, busy: !!props.isPlanningOps,
      label: t('chat.actions.ops'), busyLabel: t('chat.ops.buttonBusy'), hint: t('chat.ops.buttonHint'),
    },
  ].filter((a): a is NonNullable<typeof a> => !!a);

  if (actions.length === 0 && !props.extra) return null;

  return (
    <div
      data-testid="chat-action-bar"
      onPointerDown={e => e.stopPropagation()}
      style={{
        margin: '0 12px 6px', padding: folded ? '4px 10px' : '6px 10px 8px',
        borderRadius: 10, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
      }}
    >
      <button
        type="button"
        data-testid="chat-action-fold"
        aria-expanded={!folded}
        onClick={toggleFolded}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: 0,
          background: 'transparent', border: 'none', cursor: 'pointer',
          fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
          color: 'var(--text-muted)',
        }}
      >
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"
          style={{ transform: folded ? 'rotate(-90deg)' : 'none', transition: 'transform 150ms ease' }}>
          <path d="M1 2.5L4 5.5L7 2.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t('chat.actions.title')}
      </button>

      {/* ONE line at any width (field report: two lines on a narrow chat ate the
          conversation). Each chip takes a third and truncates; its tooltip
          carries the full name above the explanation. */}
      {!folded && (
        <div style={{ display: 'flex', flexWrap: 'nowrap', gap: 5, marginTop: 6 }}>
          {actions.map(a => {
            const off = a.busy || !!props.disabled;
            const tone = TONE[a.id];
            return (
              <button
                key={a.id}
                type="button"
                data-testid={`chat-action-${a.id}`}
                onClick={() => { tip.hide(); a.run(); }}
                disabled={off}
                aria-label={a.busy ? a.busyLabel : a.label}
                onMouseEnter={e => tip.show(e, `${a.busy ? a.busyLabel : a.label}
${a.hint}`, 'top')}
                onMouseLeave={tip.hide}
                style={{
                  flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  padding: '3px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 600, lineHeight: 1.4,
                  cursor: off ? 'default' : 'pointer',
                  background: tone.bg, border: `1px solid ${tone.border}`, color: tone.text,
                  opacity: off ? 0.55 : 1,
                  transition: 'opacity 150ms',
                }}
              >
                {a.busy ? a.busyLabel : a.label}
              </button>
            );
          })}
          {props.extra}
        </div>
      )}
      {tip.node}
    </div>
  );
}
