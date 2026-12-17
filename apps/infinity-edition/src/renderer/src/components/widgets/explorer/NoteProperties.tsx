// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteProperties — the YAML header of a note, shown read-only above its text.
 *
 * A note exported from Notion or Obsidian keeps its properties there (rating,
 * status, date finished, tags). The editor only ever gets the body, so a note
 * made of properties alone opened as an empty page, and the person concluded
 * Mnemosyne could not see them. Editing them stays the job of the program
 * that wrote them: this block shows, it does not write.
 *
 * A page exported by Notion itself has no header: its properties are
 * `Key: value` lines under the title, read from the body instead.
 *
 * Renders nothing when neither gives a field with a value.
 *
 * @module components/widgets/explorer/NoteProperties
 */
import { noteProperties, notionExportProperties } from './noteText';

interface Props {
  /** The header as `splitNote` returned it ('' when the note has none). */
  head: string;
  /** The body, read for Notion's property lines when there is no header. */
  body?: string;
  /** Accessible name of the block. */
  label: string;
}

export default function NoteProperties({ head, body, label }: Props) {
  const rows = head ? noteProperties(head) : body ? notionExportProperties(body) : [];
  if (rows.length === 0) return null;
  return (
    <dl
      aria-label={label}
      style={{
        display: 'grid', gridTemplateColumns: 'minmax(80px, max-content) 1fr', columnGap: 12, rowGap: 4,
        margin: '6px 0 10px', padding: '8px 10px', fontSize: 12, borderRadius: 8,
        border: '1px solid var(--border-subtle)', background: 'var(--bg-void)',
      }}
    >
      {rows.map(([key, value], i) => (
        <div key={`${key}-${i}`} style={{ display: 'contents' }}>
          <dt style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{key}</dt>
          <dd style={{ margin: 0, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
