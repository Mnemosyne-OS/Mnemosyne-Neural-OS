// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StarterChips — « Qu'est-ce que je peux faire pour toi ? » and the buttons
 * under it (lib/starterChips decides which). Shown by the orb until the first
 * question of an opening; the chat shows the same chips in an empty chat.
 */
import { Brain, CalendarCheck, CloudSun, ImagePlus, ListPlus, type LucideIcon } from 'lucide-react';
import type { StarterChip, StarterChipId } from '../../../lib/starterChips';

const ICONS: Record<StarterChipId, LucideIcon> = {
  weather: CloudSun,
  day: CalendarCheck,
  memory: Brain,
  task: ListPlus,
  image: ImagePlus,
};

export interface StarterChipsProps {
  title: string;
  chips: StarterChip[];
  onPick: (chip: StarterChip) => void;
  /** While the assistant speaks or thinks, a pick would be dropped: say so by greying. */
  disabled?: boolean;
}

export function StarterChips({ title, chips, onPick, disabled }: StarterChipsProps) {
  if (chips.length === 0) return null;
  return (
    <div data-testid="starter-chips" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, pointerEvents: 'auto', maxWidth: 520 }}>
      <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', textAlign: 'center' }}>{title}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        {chips.map(chip => {
          const Icon = ICONS[chip.id];
          return (
            <button
              key={chip.id}
              type="button"
              disabled={disabled}
              onClick={() => onPick(chip)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 14px', borderRadius: 999,
                border: '1px solid var(--border-subtle)', background: 'var(--bg-panel)', color: 'var(--text-secondary)',
                fontSize: 13, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1,
              }}
            >
              <Icon size={15} strokeWidth={1.7} color="var(--accent)" />
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
