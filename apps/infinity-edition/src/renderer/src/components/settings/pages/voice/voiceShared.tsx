// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceShared — the `Toggle` row reused across the Voice settings sections
 * (barge-in, fillers, eyes, local replies).
 *
 * The VALUES this file used to export (`sectionLabel`, `voiceTestText`) live
 * in voiceSharedValues.ts: a component file that also exports values is a
 * Fast Refresh boundary ([[fast-refresh-mixed-exports]], sweep G16), and
 * fastRefreshSafety.test.ts (pages/) now refuses one.
 */
import { Loader2 } from 'lucide-react';
import { HairlineToggleVisual } from '../../../ui/HairlineToggle';
import { settingsSub } from '../../settingsLayout';

interface ToggleProps {
  label: string;
  sub: string;
  on: boolean;
  onToggle: () => void;
  /**
   * A call is setting the switch right now: the row says so (`aria-busy`, a
   * spinner, the visual dimmed) and a click waits for it to end. Without it a
   * slow call showed nothing on the switch itself (review, 2026-11-14).
   */
  busy?: boolean;
}

/**
 * A labelled on/off switch row. The whole row is the click target, so it embeds
 * the DECORATIVE hairline visual — a button inside a button is invalid HTML.
 */
export function Toggle({ label, sub, on, onToggle, busy = false }: ToggleProps) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-busy={busy || undefined}
      onClick={() => { if (!busy) onToggle(); }}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        padding: '10px 14px', borderRadius: 8, cursor: busy ? 'progress' : 'pointer', textAlign: 'left',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      }}
    >
      <span>
        <span style={{ display: 'block', fontSize: 13, color: 'var(--text-primary)' }}>{label}</span>
        {/* 2026-11-14 (settings-toggle-10px): the line that says what the switch
            does was the smallest and greyest text of the screen, 10 px muted,
            on every page that reuses this row. It is read before deciding, so
            it gets the shared Settings sub-line (settingsLayout.settingsSub). */}
        <span style={{ ...settingsSub, display: 'block', marginTop: 2 }}>{sub}</span>
      </span>
      {busy && <Loader2 size={14} className="mnemo-spin" aria-hidden style={{ marginLeft: 'auto', flexShrink: 0, color: 'var(--text-secondary)' }} />}
      <HairlineToggleVisual on={on} disabled={busy} />
    </button>
  );
}
