// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OffCatalogNotice — what pressing on an announced cartridge costs, said once,
 * above the grid, before any press.
 *
 * It sits here rather than on each card for the same reason a shop puts one
 * sign over a shelf: four copies of the same sentence, one per tile, is how a
 * warning becomes wallpaper.
 *
 * The line has FOUR wordings and not two. `slotVerdict` explains why: an unread
 * quota is not a free slot, and a limit lifted by a license is not one either.
 * The license button appears only under the one failure whose way out is not
 * "try again".
 *
 * @module mnemohub/OffCatalogNotice
 */
import { slotVerdict, slotLineKey, type ExternalSlotStatus } from './offCatalog';

interface Props {
  t: (key: string, params?: Record<string, string | number>) => string;
  /** What main answered; null = not read, which is its own sentence. */
  status: ExternalSlotStatus | null;
  /** How many announced cartridges are on screen right now. */
  count: number;
  /** The way out of a spent slot. */
  onGetLicense: () => void;
}

export function OffCatalogNotice({ t, status, count, onGetLicense }: Props) {
  // Nothing announced on screen (all installed, or filtered out) → no sign.
  // A standing warning about tiles nobody can see is noise.
  if (count <= 0) return null;

  const verdict = slotVerdict(status);
  const warn = verdict === 'taken';

  return (
    <div
      role="note"
      style={{
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
        marginBottom: '14px', padding: '9px 13px', borderRadius: '10px',
        background: warn ? 'var(--accent-warning-bg, rgba(245,158,11,0.08))' : 'var(--bg-surface)',
        border: `1px solid ${warn ? 'var(--accent-warning-border)' : 'var(--border-subtle)'}`,
      }}
    >
      <span style={{ fontSize: '0.9rem', flexShrink: 0 }} aria-hidden="true">🔗</span>
      <span style={{
        fontSize: '0.76rem', lineHeight: 1.45, flex: 1, minWidth: '180px',
        color: warn ? 'var(--accent-warning-text)' : 'var(--text-secondary)',
      }}>
        <strong style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('hub.offCatalog.noticeTitle', { n: count })}
        </strong>{' '}
        {verdict === 'lifted' || verdict === 'taken'
          ? t(slotLineKey(verdict), { n: status?.count ?? 0 })
          : t(slotLineKey(verdict))}
      </span>
      {warn && (
        <button
          className="hub-action-btn"
          onClick={onGetLicense}
          style={{
            flexShrink: 0, background: 'transparent', border: '1px solid var(--accent-warning-border)',
            borderRadius: '999px', color: 'var(--accent-warning-text)', fontSize: '0.74rem',
            fontWeight: 600, padding: '5px 12px', cursor: 'pointer', outline: 'none',
          }}
        >
          {t('hub.dev.licenseGate.cta')}
        </button>
      )}
    </div>
  );
}
