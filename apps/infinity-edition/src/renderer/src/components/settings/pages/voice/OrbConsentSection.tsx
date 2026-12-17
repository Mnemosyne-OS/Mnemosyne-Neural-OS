// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbConsentSection — the orb's consent in Settings › Voice › Orb (doc 184):
 * when it was accepted, and the text, read again in the same dialog.
 *
 * Live in every window (useOrbConsent): an acceptance given in the pinned orb
 * shows here without reopening Settings.
 *
 * It also reads main's journal (`consent:list`, doc 184 §8) once at mount. A
 * journal that cannot be read refuses every new acceptance, and nothing else
 * on screen would say so: here one line does. While it is read, and when it
 * reads, nothing is added: the date above is the acceptance.
 *
 * @module components/settings/pages/voice/OrbConsentSection
 */
import { useEffect, useState } from 'react';
import OrbConsentModal from '../../../shell/voice/OrbConsentModal';
import { formatConsentDate } from '../../../shell/voice/orbConsentModel';
import { useOrbConsent } from '../../../shell/voice/useOrbConsent';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** What main's journal answered. `unreadable`: it refuses new entries. `silent`: no answer, which says nothing about the file. */
type JournalState = 'loading' | 'ok' | 'unreadable' | 'silent';

/** The consent card of Settings › Voice › Orb: the date of the acceptance and « Read the message ». */
export function OrbConsentSection({ t, lang }: { t: T; lang: string | undefined }) {
  const { due, consent } = useOrbConsent();
  const [reading, setReading] = useState(false);
  const [journal, setJournal] = useState<JournalState>('loading');
  const accepted = !due && consent;

  useEffect(() => {
    let alive = true;
    const list = window.mnemo?.consent?.list;
    if (!list) { setJournal('silent'); return; }
    withIpcTimeout(list(), 'consent:list')
      .then(r => {
        if (!alive) return;
        if (r?.success) setJournal('ok');
        else if (r?.error === 'JOURNAL_UNREADABLE') setJournal('unreadable');
        else { console.warn('[OrbConsentSection] the consent journal refused the read:', r?.error); setJournal('silent'); }
      })
      .catch((err: unknown) => {
        console.warn('[OrbConsentSection] the consent journal did not answer:', err);
        if (alive) setJournal('silent');
      });
    return () => { alive = false; };
  }, []);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span
        data-testid="orb-consent-status"
        style={{ flex: 1, minWidth: 180, fontSize: 12.5, color: accepted ? 'var(--accent-success-text)' : 'var(--text-muted)' }}
      >
        {accepted
          ? t('voice.consent.acceptedOn', { date: formatConsentDate(consent.acceptedAt, lang ?? 'en') })
          : t('voice.consent.notYet')}
      </span>
      <button
        type="button"
        onClick={() => setReading(true)}
        data-testid="orb-consent-read"
        style={{
          padding: '7px 14px', borderRadius: 9, cursor: 'pointer', fontSize: 12.5,
          fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
          background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
          border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
          boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 18%, transparent)',
          backdropFilter: 'blur(16px) saturate(170%)',
        }}
      >
        {t('voice.consent.settingsRead')}
      </button>
      {(journal === 'unreadable' || journal === 'silent') && (
        <span
          role="status"
          data-testid="orb-consent-journal"
          style={{ flexBasis: '100%', fontSize: 12, lineHeight: 1.45, color: 'var(--accent-warning-text)' }}
        >
          {t(journal === 'unreadable' ? 'voice.consent.journalUnreadable' : 'voice.consent.journalSilent')}
        </span>
      )}
      {reading && <OrbConsentModal mode="read" consent={accepted ? consent : null} onDismiss={() => setReading(false)} />}
    </div>
  );
}
