// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarFaceTile — one face to pick on the onboarding's last step (doc 192 §16):
 * around the brain on the stage, or in a grid in the step on a narrow window.
 * Picking writes the avatar book (useAiFace), so the board wears it after.
 *
 * @module components/onboarding/AvatarFaceTile
 */
import type { CSSProperties } from 'react';
import { FaceThumbById } from '../widgets/avatarStudio/FaceThumb';

interface Props {
  id: string;
  label: string;
  on: boolean;
  photo: boolean;
  onPick: (id: string) => void;
  w?: number;
  h?: number;
  style?: CSSProperties;
  className?: string;
}

export default function AvatarFaceTile({ id, label, on, photo, onPick, w = 48, h = 68, style, className }: Props) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={label}
      title={label}
      data-onb-face={id}
      className={className}
      onClick={() => onPick(id)}
      style={{
        padding: 2, borderRadius: 12, cursor: 'pointer', background: 'var(--bg-void)',
        border: `1.5px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
        boxShadow: on ? '0 0 18px color-mix(in srgb, var(--accent) 55%, transparent)' : 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'border-color 200ms ease, box-shadow 200ms ease',
        ...style,
      }}
    >
      <FaceThumbById face={id} photoColors={photo} w={w} h={h} />
    </button>
  );
}
