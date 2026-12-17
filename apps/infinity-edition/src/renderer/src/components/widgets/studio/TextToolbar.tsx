// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TextToolbar — the type of the picked text, right where the text is
 * (doc 92 §22.1).
 *
 * Field report 2026-09-30: picking a text opened a « Text » section in the
 * middle of the palette and every section below it jumped. The controls now
 * float over the board just above the text, like every layout tool, and the
 * palette keeps its shape whatever is picked.
 *
 * Its own box sits beside the board, not inside it: a press here must not
 * reach the board, where it would deselect the very text being styled.
 */
import PlaneTextPanel from './PlaneTextPanel';
import type { PlaneText } from './planeText';

export default function TextToolbar({ text, left, top, onChange, opacity, onOpacity }: {
  text: PlaneText;
  left: number;
  top: number;
  onChange: (next: Partial<PlaneText>) => void;
  /** The plane's opacity in percent (doc 92 §23). */
  opacity: number;
  onOpacity: (percent: number) => void;
}) {
  return (
    <div
      data-testid="text-toolbar"
      role="toolbar"
      style={{
        position: 'absolute', left, top, zIndex: 32, maxWidth: 'calc(100% - 8px)',
        padding: '5px 7px', borderRadius: 9,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 6px 18px rgba(0,0,0,0.3)',
      }}
    >
      <PlaneTextPanel text={text} onChange={onChange} layout="bar" opacity={opacity} onOpacity={onOpacity} />
    </div>
  );
}
