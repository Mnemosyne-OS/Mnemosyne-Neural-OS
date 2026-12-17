// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PeopleChips — the participants of an appointment, each a button that opens
 * their sheet (doc 154 lot 1). Shared by the Agenda row and the meeting card,
 * so both open the same sheet the same way.
 *
 * Shows the name, else the email. A participant who declined is drawn struck
 * through and says so on hover: they are invited, they are not coming.
 */
import { useI18n } from '../../../i18n/useI18n';
import { openPersonSheet } from '../../../lib/personDeepLink';
import type { AgendaAttendee } from './agendaShared';

/** The people to draw, and how many before « +N ». */
export interface PeopleChipsProps {
  people: ReadonlyArray<Pick<AgendaAttendee, 'name' | 'email' | 'response'>>;
  /** Chips drawn before « +N ». */
  max?: number;
}

/** Participant chips; each press opens that person's sheet. Draws nothing for nobody. */
export default function PeopleChips({ people, max = 6 }: PeopleChipsProps) {
  const { t } = useI18n();
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <div data-testid="people-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
      {shown.map((p, i) => {
        const label = p.name ?? p.email ?? '';
        const declined = p.response === 'declined';
        return (
          <button
            key={`${p.email ?? p.name ?? ''}#${i}`}
            type="button"
            data-testid="people-chip"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); openPersonSheet({ name: p.name, email: p.email }); }}
            title={declined ? t('person.declined') : t('person.open')}
            style={{
              fontSize: 9, padding: '1px 6px', borderRadius: 10, cursor: 'pointer',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: declined ? 'var(--text-muted)' : 'var(--text-secondary)',
              textDecoration: declined ? 'line-through' : 'none',
              maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}
          >
            {label}
          </button>
        );
      })}
      {more > 0 && (
        <span style={{ fontSize: 9, color: 'var(--text-muted)', alignSelf: 'center' }}>
          {t('person.more', { n: more })}
        </span>
      )}
    </div>
  );
}
