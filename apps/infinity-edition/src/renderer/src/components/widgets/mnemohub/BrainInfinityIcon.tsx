// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Brain } from 'lucide-react';

/**
 * Memory Packs hero glyph — the clean lucide brain, tinted, with a soft glow and a
 * gentle "breathing" loading motion (keeps the alive/loading feel without a busy
 * overlay). Self-contained keyframes so no global CSS is required.
 */
export function BrainInfinityIcon({ size = 64 }: { size?: number }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        color: 'var(--hub-orchid)',
        filter: 'drop-shadow(0 0 12px color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent))',
        animation: 'mnemoBrainPulse 2.6s ease-in-out infinite',
      }}
    >
      <style>{'@keyframes mnemoBrainPulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.06);opacity:1}}'}</style>
      <Brain size={size} strokeWidth={1.6} aria-hidden="true" />
    </span>
  );
}
