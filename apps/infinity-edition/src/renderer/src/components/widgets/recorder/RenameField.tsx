// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RenameField — naming a recording, in the two places it gets named.
 *
 * A recording is listed by the date it was made. That is the right name for
 * the one from ten minutes ago and no name at all for a list of thirty — and
 * the name travels: it titles the transcript, and it is the file name a
 * summary is filed under in a vault. The manifest has carried a `label` field
 * since the first version and nothing ever wrote to it.
 *
 * What is shared here is the part that DRIFTS: what each key does, and what
 * happens when somebody leaves the field. The two surfaces lay themselves out
 * (a row in a list, a header over a transcript) and only the semantics live in
 * one place.
 *
 * 🚨 Leaving the field COMMITS. Clicking away is how most people leave a text
 * field, and throwing away what they typed is the oldest bug in inline
 * editing. Escape is the way out, and it has to survive the blur it causes —
 * which it does by ANSWERING first: the field answers exactly once, so the
 * blur that follows a cancel has nothing left to say.
 *
 * 🎭 An empty field is a real answer: it takes the name away and the recording
 * goes back to its date. It is the only way to undo a rename.
 *
 * @module widgets/recorder/RenameField
 */
import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';

interface FieldProps {
  /**
   * The name on disk, or '' when this recording has never been named.
   *
   * 🚨 Never the date shown in its place: a field pre-filled with
   * "17 Sept 14:30" turns "give this a name" into "delete this text first".
   */
  initial: string;
  /** Shown as the placeholder — the date, already formatted. */
  placeholder: string;
  /** Localised, for the field's own label. */
  label: string;
  /** `null` when the edit was abandoned; a string (possibly empty) to save. */
  onDone: (next: string | null) => void;
  testId?: string;
  style?: React.CSSProperties;
}

export function RenameField({ initial, placeholder, label, onDone, testId, style }: FieldProps) {
  const [draft, setDraft] = useState(initial);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /**
   * The field answers ONCE, and that is also what makes Escape hold.
   *
   * 🚨 Escape blurs the field it closed, and a blur commits — so a cancel that
   * is not remembered across its own blur saves the text it was meant to throw
   * away. It is remembered here: Escape answers `null` first, and this latch
   * makes the blur that follows a no-op. (A separate `cancelled` flag read by
   * the blur was the first version; it could never run, because this latch had
   * already closed the door. A mutation check found it — the test that was
   * supposed to prove it passed with the flag ignored.)
   */
  const answered = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const finish = (next: string | null) => {
    if (answered.current) return;
    answered.current = true;
    // 🚨 A field somebody opened and left alone is not a rename. Answered as
    // an abandon, so no caller has to remember to compare: a write here is a
    // file rewritten, a list re-read, and a modification date changed on a
    // recording nothing happened to.
    onDone(next !== null && next.trim() === initial.trim() ? null : next);
  };

  return (
    <input
      ref={inputRef}
      data-testid={testId}
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        // The recorder's own shortcuts, and the canvas underneath, must not
        // read what is being typed into a name.
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(draft); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }}
      // A click inside the field must not reach the row underneath, which
      // opens the recording.
      onClick={e => e.stopPropagation()}
      style={{
        flex: 1, minWidth: 0, font: 'inherit', padding: '2px 6px', borderRadius: 6,
        background: 'var(--bg-surface)', color: 'var(--text-primary)',
        border: '1px solid var(--border-subtle)', ...style,
      }}
    />
  );
}

interface PencilProps {
  label: string;
  onClick: () => void;
  testId?: string;
  size?: number;
}

/** The affordance, so both surfaces offer the same one. */
export function RenamePencil({ label, onClick, testId, size = 12 }: PencilProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      style={{
        background: 'none', border: 'none', cursor: 'pointer', padding: 2,
        color: 'var(--text-muted)', display: 'flex', alignItems: 'center', flexShrink: 0,
      }}
    >
      <Pencil size={size} strokeWidth={1.6} />
    </button>
  );
}
