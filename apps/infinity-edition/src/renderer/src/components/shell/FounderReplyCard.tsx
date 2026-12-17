// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FounderReplyCard — "the founder answered you" (doc 101 §14).
 *
 * The answer arrives while the person is elsewhere, so it needs a card the way
 * an agent's filing does (TodoArrivalCard): once, in the stack under the
 * header, never an OS notification and never a window that takes the focus.
 *
 * ⚖️ Pressing it opens the conversation; it does not mark it read. Reading is
 * opening the thread in Messages, which is what `threadSeen` records.
 *
 * ⚖️ × hides it until something NEW arrives: the key is the set of unread
 * entries, so the next answer brings the card back and the same one does not.
 *
 * 🚨 "The founder" only over a SIGNED answer. An unread entry whose signature
 * did not check out gets the unverified wording, never the founder's name.
 *
 * @module components/shell/FounderReplyCard
 */
import { useState } from 'react';
import { Mail } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useFounderThreads } from '../../hooks/useFounderThreads';
import { openMessagesWidget } from '../../lib/founderMessages';

/** How much of the answer the card quotes. The window is where it is read. */
const QUOTE_CHARS = 140;

/** The card under the header when the founder answered (doc 101 §14). */
export default function FounderReplyCard(): JSX.Element | null {
  const { t } = useI18n();
  const { view } = useFounderThreads();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  if (!view || view.unread === 0) return null;
  const waiting = view.threads.filter((th) => th.unread > 0);
  const key = waiting.map((th) => `${th.id}#${th.entries.length}`).join('|');
  if (key === dismissedKey) return null;

  const first = waiting[0];
  if (!first) return null;
  const founderEntries = first.entries.filter((e) => e.from === 'founder');
  const latest = founderEntries[founderEntries.length - 1];
  const signed = latest?.verified === true;
  const quote = latest ? (latest.text.length > QUOTE_CHARS ? `${latest.text.slice(0, QUOTE_CHARS)}…` : latest.text) : '';
  const open = (): void => openMessagesWidget(first.id);
  // The founder wrote FIRST (doc 101 §18): "wrote to you", not "replied", with
  // the subject when its signature checked out. An unverified one is left out
  // here rather than printed on a card that says "the founder".
  // "Wrote" as long as the person has not said a word in it: two founder
  // messages before they look are still the founder writing, not replying.
  const opened = first.openedBy === 'founder' && !first.entries.some((e) => e.from === 'author');
  const title = !signed ? t('founderMessages.arrival.titleUnverified')
    : opened ? t('founderMessages.arrival.titleWrote') : t('founderMessages.arrival.title');
  // The subject only over a FIRST entry the founder signed too.
  const firstSigned = first.entries[0]?.from === 'founder' && first.entries[0].verified === true;
  const subject = opened && signed && firstSigned && first.subjectVerified === true ? first.subject : undefined;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('founderMessages.arrival.open')}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
      style={{
        pointerEvents: 'auto',
        width: 340, maxWidth: '86vw',
        background: 'var(--bg-menu)',
        border: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)',
        borderRadius: 12, padding: '13px 14px',
        boxShadow: 'var(--shadow-panel)',
        display: 'flex', flexDirection: 'column', gap: 6,
        cursor: 'pointer', textAlign: 'left',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Mail size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {title}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); setDismissedKey(key); }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
          aria-label={t('founderMessages.arrival.dismiss')}
        >×</button>
      </div>
      {subject && (
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{subject}</span>
      )}
      {quote && (
        <span style={{ fontSize: 12.5, color: 'var(--text-primary)', lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {quote}
        </span>
      )}
      <span style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600 }}>
        {view.unread > 1
          ? t('founderMessages.arrival.readMany', { n: view.unread })
          : t('founderMessages.arrival.read')}
      </span>
    </div>
  );
}
