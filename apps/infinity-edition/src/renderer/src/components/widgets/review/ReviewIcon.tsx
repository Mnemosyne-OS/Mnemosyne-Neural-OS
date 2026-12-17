// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewIcon — the review panel's line icons (skill style-cartouche §3): drawn
 * in the text colour, 18 px, an `aria-label` on the button that holds them.
 *
 * @module widgets/review/ReviewIcon
 */

export type ReviewIconName =
  | 'fold' | 'unfold' | 'star' | 'pin'
  | 'folder' | 'copy' | 'drag' | 'trash' | 'shrink' | 'pencil' | 'close' | 'plus' | 'play'
  | 'open' | 'expand' | 'collapse'
  | 'back' | 'more' | 'archive' | 'settings' | 'hourglass' | 'image';

const PATHS: Record<ReviewIconName, string> = {
  fold: 'M14 6l-6 6 6 6M19 6l-6 6 6 6',
  unfold: 'M5 6l6 6-6 6M10 6l6 6-6 6',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  pin: 'M9 3h6l-1 6 4 3v2h-5v7l-1 1-1-1v-7H6v-2l4-3z',
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  drag: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  shrink: 'M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7',
  pencil: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  play: 'M8 5l11 7-11 7z',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  collapse: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  back: 'M19 12H5M11 6l-6 6 6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  hourglass: 'M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
};

/** One icon of the panel. */
export function ReviewIcon({ name }: { name: ReviewIconName }) {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
