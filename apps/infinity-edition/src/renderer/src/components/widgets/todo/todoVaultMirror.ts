// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoVaultMirror — the backlog as a document memory can actually read.
 *
 * The To-do widget owns a 32 KB JSON file. Putting THAT in a vault was the
 * obvious idea and it fails on its own numbers: the ids, the epochs, the alarm
 * settings and the archive are almost all of the bytes, so a question sharing no
 * words with `{"completed":false}` never retrieves it, and every checkbox tick
 * would re-embed thirty kilobytes.
 *
 * This is the other half of that idea, and it is the half that works: the widget
 * writes a small readable DOCUMENT beside its JSON, in its own vault. Real
 * sentences, real dates, one line per task. It retrieves on words a person would
 * actually type, and it answers the question the live prompt block cannot —
 * "what was I working on in June", which is a question about the past and
 * therefore a question for memory rather than for a snapshot of right now.
 *
 * ## What it carries that the live block does not
 *
 * The ARCHIVE. Finished tasks with the date they were finished and the list they
 * came from: that is the entire historical record, it is already on disk, and
 * until now nothing could ever recall it.
 *
 * ## 🚨 Byte-stability is the churn control
 *
 * The same backlog must render the SAME bytes. `todoVaultSync` compares against
 * what it last wrote and skips an identical write, so ticking nothing costs
 * nothing — but that only holds if this function is deterministic. So: no
 * `Date.now()` inside a line, no iteration over an object's keys, no "written
 * at" stamp in the body. The one timestamp lives in the front matter, which the
 * caller supplies and only changes when the content does.
 *
 * @module widgets/todo/todoVaultMirror
 */
import {
  catLabel, categoriesOf, isOpenTask, listOf,
  type ArchivedTask, type TodoData,
} from './todoShared';

/** Finished tasks carried into the document, newest first. */
export const MAX_ARCHIVE_LINES = 400;

/** `YYYY-MM-DD`, or null when the record does not say. Never today's date. */
function dayOf(at: number | undefined): string | null {
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The list an archived entry came from, by its stored key. */
function archivedListName(entry: ArchivedTask, data: TodoData, t: (key: string) => string): string {
  const cat = categoriesOf(data).find(c => c.key === entry.cat);
  // A list that no longer exists keeps its key rather than borrowing another
  // list's name: "finished in Perso" about a task that was never in Perso is
  // worse than a key nobody recognises.
  return cat ? catLabel(cat, t) : entry.cat;
}

/**
 * Renders the document.
 *
 * @param data - The backlog.
 * @param t - Resolves the three original list names to what the tab strip shows.
 * @returns Markdown, deterministic for a given `data`.
 */
export function renderTodoMirror(data: TodoData, t: (key: string) => string): string {
  const lines: string[] = [];
  lines.push('# To-do');
  lines.push('');
  lines.push('Written by the To-do widget of Mnemosyne OS. It replaces itself whenever the');
  lines.push('backlog changes, so it always describes the CURRENT state, and the finished');
  lines.push('section is the record of what was actually done and when.');
  lines.push('');

  // ── open ───────────────────────────────────────────────────────────────────
  lines.push('## Open tasks');
  lines.push('');
  let anyOpen = false;
  for (const cat of categoriesOf(data)) {
    // A note is context: not « open » in the memory's copy either (doc 170).
    const open = listOf(data, cat.key).filter(isOpenTask);
    if (open.length === 0) continue;
    anyOpen = true;
    lines.push(`### ${catLabel(cat, t)}`);
    lines.push('');
    for (const task of open) {
      const due = dayOf(task.dueAt);
      const bits = [
        task.group ? `step: ${task.group}` : null,
        due ? `due ${due}` : null,
      ].filter(Boolean).join(', ');
      lines.push(`- ${task.text}${bits ? ` (${bits})` : ''}`);
      // The description is where a task says what it actually means, and it is
      // the part worth retrieving on.
      if (task.description) lines.push(`  ${task.description.replace(/\n+/g, ' ')}`);
    }
    lines.push('');
  }
  if (!anyOpen) {
    lines.push('Nothing open in any list.');
    lines.push('');
  }

  // ── done ───────────────────────────────────────────────────────────────────
  //
  // 🎭 Finished-and-still-in-its-list is a DIFFERENT state from archived, and
  // both are "done". Merging them would lose which ones the person had tidied
  // away, so they are two sections.
  const ticked = categoriesOf(data).flatMap(cat =>
    listOf(data, cat.key).filter(task => task.completed).map(task => ({ task, list: catLabel(cat, t) })));
  if (ticked.length > 0) {
    lines.push('## Finished, still in their list');
    lines.push('');
    for (const { task, list } of ticked) {
      const day = dayOf(task.completedAt);
      lines.push(`- ${task.text} — ${list}${day ? `, finished ${day}` : ''}`);
    }
    lines.push('');
  }

  const archive = data.archive ?? [];
  if (archive.length > 0) {
    lines.push('## Finished and tidied away');
    lines.push('');
    const shown = archive.slice(0, MAX_ARCHIVE_LINES);
    for (const entry of shown) {
      // 🎭 A record that does not say WHEN says nothing about when. It never
      // borrows the day the file happened to be written.
      const day = dayOf(entry.at) ?? dayOf(entry.task.completedAt);
      const when = day ? `${day} — ` : '';
      lines.push(`- ${when}${entry.task.text} (${archivedListName(entry, data, t)})`);
    }
    const cut = archive.length - shown.length;
    // A cut nobody is told about reads as the history being shorter than it is.
    if (cut > 0) {
      lines.push('');
      lines.push(`_${cut} older finished task${cut === 1 ? '' : 's'} are in the widget's archive and not in this document._`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * The document plus its front matter.
 *
 * The stamp lives HERE and nowhere in the body, so two renders of an unchanged
 * backlog differ only by this line — and the caller compares the BODY, not this,
 * before deciding to write. See the module note on churn.
 */
export function todoMirrorDocument(data: TodoData, t: (key: string) => string, at: number): string {
  const body = renderTodoMirror(data, t);
  const stamp = new Date(at).toISOString();
  return `---\nsource: to-do widget\nupdated: ${stamp}\n---\n\n${body}`;
}
