// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsCard — one card of a settings page: a short title, an optional
 * status or control on the right of it, and the block's controls.
 *
 * The Settings house style (panelCard, hairline borders, violet accent), not
 * the cartridges' glass: these pages sit among twenty others and must look
 * like them. What they take from the cartridge rules is the layout: a title of
 * one or two words, no paragraph under it, cards side by side when the column
 * is wide enough (settingsCardGrid).
 *
 * Born as VoiceCard (Settings › Voice, 2026-10-22), shared once Images,
 * Profile and Appearance took the same shape.
 *
 * @module settings/SettingsCard
 */
import type { ReactNode } from 'react';
import { panelCard } from './panelStyles';

interface SettingsCardProps {
  title: string;
  /** A status chip or a small control, on the title's line. */
  aside?: ReactNode;
  /** Takes the whole row: for a card whose content is a long list. */
  wide?: boolean;
  children: ReactNode;
}

export function SettingsCard({ title, aside, wide = false, children }: SettingsCardProps) {
  return (
    <section
      aria-label={title}
      style={{
        ...panelCard,
        gridColumn: wide ? '1 / -1' : undefined,
        display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0,
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 22 }}>
        <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}
