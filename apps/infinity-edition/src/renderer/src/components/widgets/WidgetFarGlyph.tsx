// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetFarGlyph — which window this is, from across the board.
 *
 * The title bar is 36 world pixels tall. At 22% zoom that is eight pixels on
 * screen, so no amount of care spent on the header can make a window
 * identifiable from a distance: the identity has to be drawn in the BODY,
 * which is the only part of a widget with real size.
 *
 * So it is the widget's own glyph, big, washed over its content. Not the name:
 * a board you arranged yourself is a place you know, and the glyph is what you
 * recognise in it — the name would need to be legible to help, which is the
 * whole problem being solved here.
 *
 * It sits ON TOP rather than behind, because half the widgets paint an opaque
 * body of their own and would swallow a watermark underneath. Pointer-events
 * are off, so it never intercepts a click on what it is washed over.
 */
import { useState, useEffect, useRef } from 'react';

/** Share of the widget's smaller side the glyph takes. */
const GLYPH_SHARE = 0.5;
/** Fallback until the box is measured — one frame at most. */
const GLYPH_FALLBACK = 64;

export default function WidgetFarGlyph({ icon }: { icon: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize(Math.min(el.clientWidth, el.clientHeight) * GLYPH_SHARE);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className="mnemo-widget-glyph"
      aria-hidden="true"
      style={{ fontSize: size || GLYPH_FALLBACK }}
    >
      {icon}
    </div>
  );
}
