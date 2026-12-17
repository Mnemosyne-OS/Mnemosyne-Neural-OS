// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AnnouncementCard — "a message from Mnemosyne" (doc 101 §15).
 *
 * The founder's announcements reach every install; this is how someone who
 * never opens Messages learns one arrived. Once per announcement, in the stack
 * under the header, never an OS notification and never a stolen focus.
 * Pressing it opens Messages on the announcements; × hides it until a NEWER one.
 *
 * Only VERIFIED announcements ever reach the renderer (main drops the rest).
 *
 * @module components/shell/AnnouncementCard
 */
import { useState } from 'react';
import { Megaphone } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useBroadcasts, broadcastText, plainOf, titleOf } from '../../hooks/useBroadcasts';
import { ANNOUNCEMENTS_ID, openMessagesWidget } from '../../lib/founderMessages';
import { useAfterFirstBoard } from '../../lib/firstBoardClock';

/** How much of the announcement the card quotes. */
const QUOTE_CHARS = 180;
/** A new install meets it 5 minutes after its first board, not on top of the rest (Tony, 30/10). */
const FIRST_LAUNCH_DELAY_MS = 5 * 60_000;

/** The card under the header when the founder announced something. */
export default function AnnouncementCard(): JSX.Element | null {
  const { t, lang } = useI18n();
  const { view } = useBroadcasts();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const due = useAfterFirstBoard(FIRST_LAUNCH_DELAY_MS);

  if (!due || !view || view.unread === 0) return null;
  const unread = view.items.filter((b) => b.unread);
  const key = unread.map((b) => b.id).join('|');
  if (key === dismissedKey) return null;
  const latest = unread[0];
  if (!latest) return null;
  const { text } = broadcastText(latest, lang);
  // Written in Markdown: the card shows its heading and one plain line.
  const heading = titleOf(text);
  const plain = plainOf(text);
  const quote = plain.length > QUOTE_CHARS ? `${plain.slice(0, QUOTE_CHARS)}…` : plain;
  const open = (): void => openMessagesWidget(ANNOUNCEMENTS_ID);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('founderMessages.arrival.openAnnouncements')}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
      style={{
        pointerEvents: 'auto',
        width: 340, maxWidth: '86vw',
        background: 'var(--bg-menu)',
        border: '1px solid color-mix(in srgb, var(--success, #3fa66a) 55%, transparent)',
        borderRadius: 12, padding: '13px 14px',
        boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
        display: 'flex', flexDirection: 'column', gap: 6,
        cursor: 'pointer', textAlign: 'left',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Megaphone size={15} style={{ color: 'var(--success, #3fa66a)', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('founderMessages.arrival.announcement')}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); setDismissedKey(key); }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
          aria-label={t('founderMessages.arrival.dismiss')}
        >×</button>
      </div>
      {heading && (
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.35 }}>{heading}</span>
      )}
      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.4, wordBreak: 'break-word' }}>
        {quote}
      </span>
      <span style={{ fontSize: 11, color: 'var(--success, #3fa66a)', fontWeight: 600 }}>
        {t('founderMessages.arrival.read')}
      </span>
    </div>
  );
}
