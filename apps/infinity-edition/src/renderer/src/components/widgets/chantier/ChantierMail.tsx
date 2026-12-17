// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierMail — the agent mailbox as a list, in the IDE Timeline's right
 * panel (doc 158 §20): the whole box from the stats chip, or one session's
 * mail under its robot.
 *
 * A row says who wrote to whom, when, and whether it reached its reader:
 * « delivered » means the hook put it in front of that session (the mailbox
 * records delivery, never reading, doc 99 §5c). A broadcast says how many
 * sessions got it. The body opens under the row.
 *
 * @module widgets/chantier/ChantierMail
 */
import { addressedTo, deliveredTo, isBroadcast, type MailItem, type MailRobot } from './devTimelineMail';

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface MailListProps {
  items: readonly MailItem[];
  robots: readonly MailRobot[];
  ago: (at: number | null) => string;
  /** A session's name: its title on the board, else the label the message carries. */
  nameOf: (session: string) => string;
  t: T;
  /** Shown when the list is empty. */
  empty: string;
}

/** Who a message is for, in words, and whether it reached them. */
function statusOf(m: MailItem, robots: readonly MailRobot[], nameOf: (s: string) => string, t: T): { to: string; state: 'delivered' | 'pending' | 'broadcast'; n: number } {
  if (isBroadcast(m)) return { to: t('chantier.mail.everyone'), state: 'broadcast', n: m.deliveredTo.length };
  const robot = robots.find(r => addressedTo(m, r));
  const target = robot?.session ?? m.to;
  return { to: robot ? nameOf(robot.session) : m.to, state: deliveredTo(m, target) ? 'delivered' : 'pending', n: 0 };
}

export function MailList({ items, robots, ago, nameOf, t, empty }: MailListProps) {
  if (items.length === 0) return <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{empty}</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {items.map(m => {
        const st = statusOf(m, robots, nameOf, t);
        return (
          <details key={m.id} data-testid="chantier-mail-row" data-mail-state={st.state}
            style={{ border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '6px 8px' }}>
            {/* Who, when and whether it arrived stay visible closed; only the body opens. */}
            <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-primary)' }}>
              {m.subject}
              <span style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>
                {t('chantier.mail.fromTo', { from: m.from || '—', to: st.to })} · {ago(m.at)} ·{' '}
                <span style={{ color: st.state === 'pending' ? 'var(--accent-warning-text)' : 'var(--text-muted)' }}>
                  {st.state === 'broadcast'
                    ? t(st.n === 1 ? 'chantier.mail.deliveredCountOne' : 'chantier.mail.deliveredCount', { n: st.n })
                    : t(st.state === 'pending' ? 'chantier.mail.pending' : 'chantier.mail.delivered')}
                </span>
              </span>
            </summary>
            <div style={{ fontSize: 11.5, whiteSpace: 'pre-wrap', marginTop: 6, color: 'var(--text-primary)' }}>{m.body}</div>
          </details>
        );
      })}
    </div>
  );
}
