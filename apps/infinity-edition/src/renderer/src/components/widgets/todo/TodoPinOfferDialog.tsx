// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoPinOfferDialog — "that one is done: do you still want its card?"
 *
 * Anchored to the SCREEN, under the alert rail, because the completion it
 * follows can come from a widget row, a pinned card or the rail itself, and the
 * card it is about may be off the edge of a panned board.
 *
 * ⚖️ It is the opposite of the alert rail on purpose: that one has no close
 * button because a reminder the user asked for must be answered, this one has
 * two equal answers and closing it means "keep the card" — the state the board
 * is already in. Nothing here is destructive: removing a card unpins the task,
 * which the pin button puts back.
 *
 * 🚨 THE CHECKBOX BINDS TO ONE BUTTON. It says "always remove", so it is read
 * when REMOVE is pressed and ignored when KEEP is — a checkbox that quietly
 * stored the opposite of its own label would leave the person with a standing
 * choice they never made. The line under it names where that choice can be
 * changed back.
 */
import { useState } from 'react';
import { CheckCircle2, PinOff, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { PinOffer } from './todoPinOffer';

/** Just under the alert rail (9700): a ringing alarm outranks a tidy-up. */
const OFFER_Z = 9650;

export interface TodoPinOfferDialogProps {
  offer: PinOffer;
  /** How many are waiting behind this one, so a batch of completions says so
   *  instead of looking like one question that keeps coming back. */
  queued: number;
  /** Take the card off the board. `always` = remember it for every next time. */
  onRemove: (always: boolean) => void;
  /** Leave the card where it is. */
  onKeep: () => void;
}

export default function TodoPinOfferDialog({
  offer, queued, onRemove, onKeep,
}: TodoPinOfferDialogProps) {
  const { t } = useI18n();
  const [always, setAlways] = useState(false);

  return (
    <div
      role="dialog"
      aria-label={t('todo.pinOffer.title')}
      className="todo-alert-in"
      style={{
        position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        zIndex: OFFER_Z,
        width: 'min(380px, calc(100vw - 32px))',
        display: 'flex', flexDirection: 'column', gap: 10,
        padding: '12px 14px',
        borderRadius: 14,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <span style={{ display: 'flex', color: 'var(--accent)', marginTop: 1 }}>
          <CheckCircle2 size={18} strokeWidth={2} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
            textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 3,
          }}>
            {t('todo.pinOffer.title')}
            {queued > 0 && ` · ${t('todo.pinOffer.queued', { count: queued })}`}
          </div>
          <div style={{
            fontSize: 12, fontWeight: 600, lineHeight: 1.35,
            color: 'var(--text-primary)', wordBreak: 'break-word',
          }}>
            {offer.text}
          </div>
          <div style={{
            fontSize: 11, lineHeight: 1.4, marginTop: 4, color: 'var(--text-secondary)',
          }}>
            {t('todo.pinOffer.question')}
          </div>
        </div>
        <button
          type="button"
          onClick={onKeep}
          title={t('todo.pinOffer.keep')}
          aria-label={t('todo.pinOffer.keep')}
          style={{
            background: 'transparent', border: 'none', padding: 2,
            color: 'var(--text-muted)', cursor: 'pointer', display: 'flex',
          }}
        >
          <X size={14} />
        </button>
      </div>

      <label style={{
        display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer',
        fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)',
      }}>
        <input
          type="checkbox"
          checked={always}
          onChange={e => setAlways(e.target.checked)}
          style={{ accentColor: 'var(--accent)', cursor: 'pointer', margin: 0 }}
        />
        {t('todo.pinOffer.always')}
      </label>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          onClick={() => onRemove(always)}
          style={{
            flex: 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
            border: '1px solid var(--accent)',
            color: 'var(--accent)',
            fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
            padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
          }}
        >
          <PinOff size={12} />
          {t('todo.pinOffer.remove').toUpperCase()}
        </button>
        <button
          type="button"
          onClick={onKeep}
          style={{
            background: 'transparent',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
            padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
          }}
        >
          {t('todo.pinOffer.keep').toUpperCase()}
        </button>
      </div>

      {/* Where the standing choice lives, said before it is made — otherwise the
          checkbox is a one-way door as far as the person can tell. */}
      <div style={{ fontSize: 9, lineHeight: 1.4, color: 'var(--text-muted)' }}>
        {t('todo.pinOffer.note')}
      </div>
    </div>
  );
}
