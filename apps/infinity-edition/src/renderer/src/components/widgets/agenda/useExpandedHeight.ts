// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useExpandedHeight — "is this element tall enough for the expanded layout?",
 * measured, and re-measured on the element that is actually mounted.
 *
 * Takes the ELEMENT (state), not a ref, for the reason TodoWidget's `listEl`
 * gives: the measured div is unmounted whenever the far view shows and mounted
 * again on the way back. An effect keyed on `[]` observed whatever the ref held
 * on the FIRST render — null when the widget opened far (nothing was ever
 * observed), or a div that no longer existed after one far/near round-trip —
 * so `expanded` simply stopped following the height. Keyed on the element, the
 * observer is torn down and rebuilt with it.
 *
 * `Observer` is a parameter with the global as its default so the hook can be
 * exercised against a capturing observer: the shared test setup pins
 * `window.ResizeObserver` as a non-configurable mock that records nothing.
 *
 * @module widgets/agenda/useExpandedHeight
 */
import { useEffect, useState } from 'react';

export function useExpandedHeight(
  el: HTMLElement | null,
  thresholdPx: number,
  Observer: typeof ResizeObserver = ResizeObserver,
): boolean {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!el) return;
    const observer = new Observer(entries => {
      const height = entries[0]?.contentRect.height ?? 0;
      setExpanded(height >= thresholdPx);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, thresholdPx, Observer]);
  return expanded;
}
