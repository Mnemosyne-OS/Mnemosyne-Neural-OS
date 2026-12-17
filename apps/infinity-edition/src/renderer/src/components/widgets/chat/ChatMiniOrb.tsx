// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatMiniOrb — the chat window while it is rolled up.
 *
 * The shell hands it a square and asks for a picture; this fills it with her
 * orb, measured rather than assumed, because the square is resizable and the
 * human decides how big a landmark they want on their board.
 *
 * Deliberately inert: no click of its own. The shell owns what a press means
 * here — drag from anywhere, double-click to unroll — and an orb that also
 * started a spoken conversation would make every attempt to move it a coin
 * toss between the two.
 */
import { useEffect, useRef, useState } from 'react';
import ChatOrbGlyph from './ChatOrbGlyph';

export default function ChatMiniOrb() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [side, setSide] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSide(Math.min(el.clientWidth, el.clientHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-testid="chat-mini-orb"
      style={{
        width: '100%', height: '100%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      {/* Nothing until the box is measured: an orb drawn at a guessed size and
          corrected one frame later reads as a flinch every time it appears. */}
      {side > 0 && <ChatOrbGlyph size={Math.round(side * 0.82)} />}
    </div>
  );
}
