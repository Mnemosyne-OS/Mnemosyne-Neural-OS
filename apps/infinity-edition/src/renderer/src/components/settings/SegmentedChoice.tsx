// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SegmentedChoice — one row of mutually exclusive options, shown all at once.
 *
 * Written for Settings → Gestures, where a checkbox was doing the job of a
 * selector: *"mettre un selecteur d'activation plutot qu'une case a cocher"*.
 * A checkbox states one thing and leaves its opposite to be inferred from the
 * absence of a tick, which is precisely the wrong shape for a control whose
 * OFF position is a promise (the camera cannot be opened). Both positions are
 * named here, and the one in force is the one that is lit.
 *
 * ♿ `radiogroup`/`radio`, not a row of pressed buttons: these options are
 * mutually exclusive and that is what the role says. Roving tabindex plus
 * arrow keys, the standard pattern — a keyboard user reaches the group once
 * and moves inside it, instead of tabbing through every option.
 *
 * ⚠️ Exports ONE component and nothing else. A module exporting both a
 * component and a value is the pair React Fast Refresh refuses, and every
 * save above it would reload the whole Settings tree (doc 59's vault-tile
 * lesson, paid twice already).
 *
 * @module settings/SegmentedChoice
 */
import { useRef } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  /** One line under the label. Omit rather than pass an empty string — a
   *  blank line reserves height for nothing. */
  hint?: string;
  icon?: React.ReactNode;
}

export interface SegmentedChoiceProps<T extends string> {
  /** Names the group for a screen reader. Required: a selector nobody can
   *  name is a selector nobody can operate without seeing it. */
  label: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (next: T) => void;
  disabled?: boolean;
  /** Stack the options instead of laying them side by side — for options
   *  whose hints are sentences rather than words. */
  vertical?: boolean;
}

const ACCENT = 'var(--accent-violet, #7c4dff)';

export default function SegmentedChoice<T extends string>({
  label, value, options, onChange, disabled = false, vertical = false,
}: SegmentedChoiceProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  /**
   * 🚨 Pressing the position ALREADY in force is not a change, and must not be
   * announced as one. Callers here write to disk on every change: without this
   * guard, clicking "blocked" while blocked spent an IPC round trip and a
   * rewrite of the settings file to store what was already stored — and, worse,
   * cleared the error banner from a save that had genuinely failed.
   */
  const choose = (next: T) => {
    if (disabled || next === value) return;
    onChange(next);
  };

  const move = (from: number, step: number) => {
    if (disabled || options.length === 0) return;
    const to = (from + step + options.length) % options.length;
    const option = options[to];
    if (!option) return;
    choose(option.id);
    // Selection follows focus inside a radiogroup, so the focus has to follow
    // it back — otherwise the next arrow press moves from where the finger
    // was, not from what is now chosen.
    refs.current[to]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: 'flex',
        flexDirection: vertical ? 'column' : 'row',
        gap: '8px',
        flexWrap: vertical ? 'nowrap' : 'wrap',
      }}
    >
      {options.map((option, i) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            ref={el => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.label}
            disabled={disabled}
            // Roving: exactly one option is in the tab order, the chosen one.
            tabIndex={active ? 0 : -1}
            onClick={() => choose(option.id)}
            onKeyDown={e => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(i, 1); }
              if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(i, -1); }
            }}
            style={{
              flex: vertical ? '0 0 auto' : '1 1 0',
              minWidth: 0,
              display: 'flex', alignItems: 'center', gap: '8px',
              textAlign: 'left',
              padding: '9px 11px',
              borderRadius: '9px',
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.5 : 1,
              background: active
                ? `color-mix(in srgb, ${ACCENT} 14%, var(--bg-panel))`
                : 'var(--bg-panel)',
              border: `1px solid ${active ? ACCENT : 'var(--border-subtle)'}`,
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontFamily: 'inherit',
            }}
          >
            {option.icon && (
              <span style={{ display: 'flex', flexShrink: 0, color: active ? ACCENT : 'var(--text-muted)' }}>
                {option.icon}
              </span>
            )}
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '12px', fontWeight: active ? 600 : 400 }}>
                {option.label}
              </span>
              {option.hint && (
                <span style={{
                  display: 'block', marginTop: '2px', fontSize: '10.5px',
                  lineHeight: 1.4, color: 'var(--text-muted)',
                }}>
                  {option.hint}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
