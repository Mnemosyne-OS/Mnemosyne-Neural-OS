// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TowerRail — who is writing to the journal, one tile each.
 *
 * Only sources that HAVE lines are here. A tile carries counts, never a green
 * light: a cartridge's own console reaches nothing (logSource), so "no error
 * seen" is all this screen can know about anyone, and it is not "healthy".
 *
 * A tile moves for one reason: its source failed in the last two minutes.
 *
 * @module components/widgets/dev/logTower/TowerRail
 */
import { Layers } from 'lucide-react';
import type { IconPackId } from '../../../../theme/iconPacks';
import { compactCount } from '../../../../lib/logTower/sourceFace';
import { heatOf, type SourceStat } from '../../../../lib/logTower/towerState';
import SourceIcon from './SourceIcon';
import type { FaceLookup, Translate } from './towerTypes';

/** The size the « All » tile draws its icon at, the same as every tile's (SourceIcon's default). */
const ALL_ICON = { '--lt-icon': '18px' } as React.CSSProperties;

interface TowerRailProps {
  /** Sources in the order to show them (rankSources). */
  ranked: readonly SourceStat[];
  lines: number;
  errors: number;
  warnings: number;
  /** Whether the journal has answered: before that the total is unread, not zero. */
  loaded: boolean;
  faceOf: FaceLookup;
  pack: IconPackId;
  now: number;
  selected: string | null;
  onSelect: (sourceId: string | null) => void;
  /** A column beside the panels, or a strip above them. */
  column: boolean;
  t: Translate;
}

function Counts({ errors, warnings, lines }: { errors: number; warnings: number; lines: number | null }) {
  return (
    <span className="lt-tile-counts">
      {/* Keyed on the count: a new failure remounts the badge, and the remount
          is the one-shot bump (CSS, and only under a hot tile). */}
      {errors > 0 && <span key={`e${errors}`} className="lt-badge" data-level="error">{compactCount(errors)}</span>}
      {warnings > 0 && <span key={`w${warnings}`} className="lt-badge" data-level="warn">{compactCount(warnings)}</span>}
      {/* "—" while unread, never a 0 nobody measured (the header's rule). */}
      <span className="lt-tile-lines">{lines === null ? '—' : compactCount(lines)}</span>
    </span>
  );
}

export default function TowerRail({
  ranked, lines, errors, warnings, loaded, faceOf, pack, now, selected, onSelect, column, t,
}: TowerRailProps) {
  return (
    <nav className="lt-rail" data-column={column || undefined} aria-label={t('devLogs.map.apps')}>
      <button
        type="button"
        className="lt-tile"
        data-chosen={selected === null || undefined}
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
      >
        <span className="lt-face" data-face="all" style={ALL_ICON}>
          <Layers size={18} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <span className="lt-tile-name">{t('devLogs.allSources')}</span>
        <Counts errors={errors} warnings={warnings} lines={loaded ? lines : null} />
      </button>
      {ranked.map(stat => {
        const { face, name } = faceOf(stat.source.id);
        const chosen = selected === stat.source.id;
        return (
          <button
            key={stat.source.id}
            type="button"
            className="lt-tile"
            data-heat={heatOf(stat, now)}
            data-kind={stat.source.kind}
            data-chosen={chosen || undefined}
            aria-pressed={chosen}
            title={name}
            // A second click on the chosen tile lets go of it.
            onClick={() => onSelect(chosen ? null : stat.source.id)}
          >
            <SourceIcon face={face} pack={pack} />
            <span className="lt-tile-name">{name}</span>
            <Counts errors={stat.errors} warnings={stat.warnings} lines={stat.lines} />
          </button>
        );
      })}
    </nav>
  );
}
