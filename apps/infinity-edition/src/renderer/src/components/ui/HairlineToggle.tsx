// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HairlineToggle — the shell's on/off switch (hairline design language, doc 59).
 *
 * The active state is an accent WASH + inset accent ring — never a saturated
 * fill; the knob carries the accent (soft glow when on) and slides on the
 * shell ease curve. Off = hairline track, muted knob.
 *
 * Two exports:
 *  - HairlineToggle       — interactive `role="switch"` button (feature rows).
 *  - HairlineToggleVisual — the SAME look as a decorative aria-hidden span,
 *    for rows that are themselves the click target (e.g. Dream categories);
 *    nesting a button inside a button is invalid HTML, so those rows embed
 *    the visual and keep their own onClick.
 *
 * Use for FEATURE on/off rows. Inline options inside a larger form keep
 * native checkboxes (doc 59 §3.3).
 */

export function HairlineToggleVisual({ on, disabled = false }: {
  on: boolean;
  disabled?: boolean;
}): JSX.Element {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 36, height: 18, borderRadius: 9, position: 'relative', flexShrink: 0,
        opacity: disabled ? 0.5 : 1,
        background: on
          ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)'
          : 'var(--bg-void, rgba(0,0,0,0.25))',
        boxShadow: on
          ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)'
          : 'inset 0 0 0 1px var(--border-subtle)',
        transition: 'background 150ms, box-shadow 150ms, opacity 150ms',
      }}
    >
      <span style={{
        position: 'absolute', top: 3, left: on ? 21 : 3,
        width: 12, height: 12, borderRadius: '50%',
        background: on ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
        boxShadow: on ? '0 0 7px color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)' : 'none',
        transition: 'left 180ms cubic-bezier(0.16,1,0.3,1), background 150ms, box-shadow 150ms',
      }} />
    </span>
  );
}

export function HairlineToggle({ on, disabled = false, onToggle, label }: {
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
  /** Accessible name, when the visible label is not the button's own text. */
  label?: string;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={(e) => {
        // A switch owns its click: never let it bubble into a clickable row
        // wrapper, which would re-toggle and visually cancel the change.
        e.stopPropagation();
        if (!disabled) onToggle();
      }}
      style={{
        border: 'none', padding: 0, background: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'inline-flex', flexShrink: 0,
      }}
    >
      <HairlineToggleVisual on={on} disabled={disabled} />
    </button>
  );
}
