// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailFar — the Mail window seen from far away (doc 157, doc 59 §6): the
 * inbox's unread count, big, at the scale of the BOX (not of the screen), and
 * the three newest senders.
 *
 * 🎭 A count nobody read is « — », never 0: « aucun mail non lu » is a claim
 * about the person's inbox, and the window only makes it once the server said
 * so. The same for the senders: never read = nothing listed, said.
 *
 * @module widgets/mail/MailFar
 */
import { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';

interface Props {
  /** Null = not read (or the server did not say). */
  unread: number | null;
  senders: string[];
  /** The inbox has been read at least once (an empty sender list then means « none »). */
  read: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The far layout. Pure layout: the numbers come from useMailbox. */
export default function MailFar({ unread, senders, read, t }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // One unit off whichever dimension runs out first; before the first measure a size, never zero.
  const unit = Math.max(24, Math.min(80, Math.min(box.h * 0.2, box.w * 0.26) || 44));
  const numberSize = Math.round(unit * 2.1);
  const labelSize = Math.max(11, Math.round(unit * 0.32));
  const lineSize = Math.max(12, Math.round(unit * 0.34));

  return (
    <div ref={ref} data-testid="mail-far" style={{
      width: '100%', height: '100%', boxSizing: 'border-box', padding: unit >= 40 ? 14 : 10,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: Math.round(unit * 0.18),
      color: 'var(--text-primary)', overflow: 'hidden',
    }}>
      <Mail size={Math.round(unit * 0.7)} strokeWidth={1.6} style={{ color: 'var(--text-secondary)' }} />
      <span data-testid="mail-far-count" style={{ fontSize: numberSize, fontWeight: 300, lineHeight: 1 }}>
        {unread === null ? '—' : unread}
      </span>
      <span style={{ fontSize: labelSize, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
        {t('mailbox.far.unread')}
      </span>
      <div data-testid="mail-far-senders" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
        {senders.map((s, i) => (
          <span key={`${i}-${s}`} style={{ fontSize: lineSize, color: 'var(--text-secondary)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s}</span>
        ))}
        {senders.length === 0 && (
          <span style={{ fontSize: lineSize, color: 'var(--text-muted)' }}>{read ? t('mailbox.far.noSenders') : '—'}</span>
        )}
      </div>
    </div>
  );
}
