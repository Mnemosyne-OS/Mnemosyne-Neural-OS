// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image gallery's shapes and shared looks (doc 86 §13), read by
 * ImageGalleryWidget and the panels it draws (imageGallery/*).
 */
import type { CSSProperties } from 'react';

export interface GalleryVault { workspaceId: string; name: string; count: number; pending?: number | null }
export interface GalleryImage {
  chronicleId: number; filePath: string | null; fileName: string; thumbDataUrl: string | null;
  createdAt: string | null; rating: number | null; pinned: boolean;
}
export interface GalleryCategory { spine: string; count: number }
/** The server-side listing filters — one object, one truth per reload. */
export interface GalleryFilter { spine: string | null; pinned: boolean; stars: number | null }
export const NO_FILTER: GalleryFilter = { spine: null, pinned: false, stars: null };

/** The one-shot « add an image folder » flow — a discriminated phase, so
 *  impossible combinations (busy AND done…) stop being representable. */
export interface AddState {
  folder: string;
  name: string;
  /** form → busy → done (poll running) → gone, or → needsSetup / slow. */
  phase: 'form' | 'busy' | 'needsSetup' | 'done' | 'slow';
  err: string | null;
}

/** The context menu's place: widget-local up close, screen-space far away. */
export interface GalleryMenuState { x: number; y: number; moveOpen: boolean }

/** One day's run of pictures; `idx` is the flat index the shift-range and the viewer use. */
export interface DayGroup { key: string; createdAt: string | null; items: Array<{ img: GalleryImage; idx: number }> }

/** The surface-button look, shared by the toolbar/pill-row controls. */
export const surfaceBtn: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

/** The near menu's row look. */
export const menuBtnStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7, width: '100%', padding: '7px 12px',
  fontSize: 11.5, textAlign: 'left', cursor: 'pointer', borderRadius: 7,
  background: 'transparent', border: 'none', color: 'var(--text-primary)',
};
