// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RenameField — the one gesture that renames a sub-spine or a topic.
 *
 * 2026-11-14 (audit SPINE-1): `spineStudio.setLabel` was wired from the core to
 * the preload and no screen called it, so a typo in a topic's name, or a name
 * the model made up, could only be "fixed" by removing the topic and making a
 * new one, which the notes did not follow. The taxonomy card and the dashboard
 * chips now open this field in place of the name.
 *
 * Enter or leaving the field keeps the new name (as a file manager does), Escape
 * keeps the old one. An empty name is refused here and the old one stays: the
 * main handler writes whatever it receives.
 *
 * @module settings/pages/spine/RenameField
 */
import { useRef, useState, type CSSProperties } from 'react';

/**
 * The longest name `spine:topics:create` keeps: a rename is held to the same
 * length. Not exported: a component module exporting a value loses Fast Refresh.
 */
const MAX_SPINE_LABEL = 60;

/**
 * The inline field that renames a sub-spine or a topic.
 * Enter or leaving the field keeps the new name, Escape keeps the old one, and an empty name is refused.
 */
export function RenameField({ initial, label, onSave, onCancel, className, style }: {
  /** The name shown before the rename: the field opens on it. */
  initial: string;
  /** The field's accessible name. */
  label: string;
  /** Called once, with the trimmed new name, only when it differs from `initial`. */
  onSave: (name: string) => void;
  onCancel: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  const [value, setValue] = useState(initial);
  // Enter unmounts the field, and a blur may follow: the first answer is the only one.
  const settled = useRef(false);
  const finish = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const name = value.trim().slice(0, MAX_SPINE_LABEL);
    if (save && name && name !== initial) onSave(name);
    else onCancel();
  };
  return (
    <input
      autoFocus
      value={value}
      maxLength={MAX_SPINE_LABEL}
      aria-label={label}
      className={className}
      style={style}
      onChange={e => setValue(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        // Escape belongs to the field here, never to the window behind it.
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      }}
      onBlur={() => finish(true)}
    />
  );
}
