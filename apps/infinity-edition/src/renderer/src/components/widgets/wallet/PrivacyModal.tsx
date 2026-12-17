// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PrivacyModal — what leaves this machine, and what never does.
 *
 * Written as a LEDGER, not a reassurance. Every line is a statement someone
 * could check against the code, which is the only kind of privacy claim worth
 * making: "we collect nothing" is both unverifiable and false the moment a
 * sponsored inference call or a card payment happens. The contrast — your
 * memory never moves, these four things do — is stronger than an absolute, and
 * it survives contact with the network tab.
 *
 * Grounded in the code as of 2026-07-30:
 *   - no analytics SDK ships in this build (no PostHog/Mixpanel/Segment/
 *     Sentry/GA/Plausible/Matomo anywhere in src/)
 *   - BYOK and local rails never touch the gate: CloudRouter/cloudEmbed call
 *     the provider host directly from main
 *   - only the sponsored rail relays a prompt, via /api/credits/infer, which
 *     logs field paths and never values
 *   - the install counter is a READ of a public on-chain number, not a report
 *
 * If any of that stops being true, this file is the thing that must change
 * first — before the marketing copy.
 */

interface PrivacyModalProps {
  onClose: () => void;
  t: (key: string) => string;
}

/** Section id → the rows it lists. Locale keys mirror this shape exactly. */
const SECTIONS = [
  { id: 'never', rows: ['memory', 'files', 'key', 'chats'], tone: 'good' },
  { id: 'leaves', rows: ['gate', 'sponsored', 'byok', 'payment'], tone: 'plain' },
  { id: 'nope', rows: ['analytics', 'sold'], tone: 'good' },
] as const;

export function PrivacyModal({ onClose, t }: PrivacyModalProps) {
  return (
    <div role="dialog" aria-modal="true" aria-label={t('wallet.privacy.title')} style={{
      position: 'absolute',
      inset: 0,
      zIndex: 100,
      background: 'var(--bg-panel)',
      borderRadius: '12px',
      padding: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      boxShadow: 'var(--shadow-widget)',
      boxSizing: 'border-box',
      overflowY: 'auto',
    }}>
      {/* Header */}
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase' }}>
          🛡️ {t('wallet.privacy.title')}
        </span>
        <button
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', padding: '2px' }}
        >
          ✕
        </button>
      </div>

      <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {t('wallet.privacy.intro')}
      </span>

      {SECTIONS.map(section => (
        <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{
            fontSize: '8.5px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
            color: section.tone === 'good' ? 'var(--accent-success-text)' : 'var(--text-secondary)',
            fontFamily: 'var(--font-mono, monospace)',
          }}>
            {t(`wallet.privacy.${section.id}.title`)}
          </div>

          <div style={{
            display: 'flex', flexDirection: 'column', gap: '5px',
            paddingLeft: '8px',
            borderLeft: `1px solid ${section.tone === 'good' ? 'var(--accent-success-border)' : 'var(--border-subtle)'}`,
          }}>
            {section.rows.map(row => (
              <span key={row} style={{ fontSize: '9px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {t(`wallet.privacy.${section.id}.${row}`)}
              </span>
            ))}
          </div>
        </div>
      ))}

      {/* The one line here that is a promise rather than a property of the code. */}
      <span style={{
        fontSize: '8px', color: 'var(--text-muted)', lineHeight: 1.4,
        borderTop: '1px solid var(--border-subtle)', paddingTop: '8px', flexShrink: 0,
      }}>
        {t('wallet.privacy.footer')}
      </span>
    </div>
  );
}
