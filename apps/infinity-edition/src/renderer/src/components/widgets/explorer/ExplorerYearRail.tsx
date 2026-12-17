// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerYearRail — the years of the timeline, down the right edge (doc 174
 * §10, lot 4).
 *
 * The years come from main's histogram of every file the listing matches (the
 * kind filter and the name search applied), not from the files paged in so
 * far: a year still unloaded is a year the rail offers, and a click on it
 * loads pages until that year arrives.
 *
 * @module components/widgets/explorer/ExplorerYearRail
 */
import { Loader2 } from 'lucide-react';
import { CHOSEN } from './explorerStyles';

interface Props {
  years: Array<{ year: number; count: number }>;
  pending: number | null;
  t: (key: string, params?: Record<string, string | number>) => string;
  onPick: (year: number) => void;
}

export default function ExplorerYearRail({ years, pending, t, onPick }: Props) {
  if (years.length < 2) return null;
  return (
    <nav
      aria-label={t('explorer.years')}
      style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 2px', overflowY: 'auto', minHeight: 0 }}
    >
      {years.map(y => (
        <button
          key={y.year}
          type="button"
          title={t('explorer.fileCount', { count: y.count })}
          onClick={() => onPick(y.year)}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4,
            height: 24, padding: '0 6px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5,
            fontVariantNumeric: 'tabular-nums', background: 'transparent',
            border: `1px solid ${pending === y.year ? `color-mix(in srgb, ${CHOSEN} 60%, transparent)` : 'transparent'}`,
            color: pending === y.year ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          {pending === y.year && <Loader2 size={10} className="mnemo-spin" />}
          {y.year}
        </button>
      ))}
    </nav>
  );
}
