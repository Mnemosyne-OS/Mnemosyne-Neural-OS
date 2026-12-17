// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { NoteFile } from './NotesAppTypes';

/**
 * Holographic tech-noir color mapping for spine classifications.
 */
export const SPINE_COLORS: Record<string, string> = {
  ARCHITECTURE: '#00e676', // Green
  GIT_HISTORY:  '#00e5ff', // Cyan
  BUGFIX:       '#ff6e40', // Red-Orange
  REFACTOR:     '#1de9b6', // Teal
  API:          '#448aff', // Blue
  DEPENDENCY:   '#82b1ff', // Light Blue
  DECISION:     '#ffd600', // Yellow
  NOTE:         '#ffee58', // Light Yellow
  DOCUMENT:     '#ffb300', // Amber
  FEATURE:      '#76ff03', // Lime Green
  ERROR:        '#ff1744', // Bright Red
  RESONANCE:    '#7c4dff', // Purple
  EPIPHANY:     '#ffab00', // Gold
  IDEATIONAL:   '#3d5afe', // Indigo
  REFLECTION:   '#b39ddb', // Lavender
  PISTE:        '#ff8f00', // Warm Amber
};

/**
 * A list stored as JSON in localStorage, or [] — never a throw.
 *
 * The tree read its pinned / favourite / order / deindex lists straight
 * through `JSON.parse`, inside render effects: one corrupt value (a truncated
 * write, a hand edit in devtools) threw in every file row at once and took
 * the whole Notes window down with it. Anything that is not a list of strings
 * reads as an empty list, and says so once in the console.
 *
 * @param key - The localStorage key
 * @returns The strings the list holds; entries of another type are dropped
 */
export function readStoredList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string');
    console.warn(`[NotesApp] ${key} is not a list, treating it as empty`);
    return [];
  } catch (err) {
    console.warn(`[NotesApp] ${key} is unreadable, treating it as empty:`, err);
    return [];
  }
}

/**
 * A string → string map stored as JSON in localStorage, or {} — same rule as
 * {@link readStoredList}.
 *
 * @param key - The localStorage key
 * @returns The map's string entries; values of another type are dropped
 */
export function readStoredMap(key: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
    console.warn(`[NotesApp] ${key} is not a map, treating it as empty`);
    return {};
  } catch (err) {
    console.warn(`[NotesApp] ${key} is unreadable, treating it as empty:`, err);
    return {};
  }
}

/**
 * Returns the hex color associated with a given spine type.
 *
 * @param spine - The spine classification key
 * @returns The hex color string
 */
export function getSpineColor(spine: string): string {
  const overrides = readStoredMap('mnemo:spine_colors');
  const upper = (spine || 'IDEATIONAL').toUpperCase();
  return overrides[upper] ?? SPINE_COLORS[upper] ?? '#546e7a';
}

/**
 * Parses double-bracket WikiLinks (e.g. [[Note name]]) from raw text.
 * 
 * @param content - Raw markdown text
 * @returns An array of unique target link names
 */
export function getOutgoingLinks(content: string): string[] {
  const links: string[] = [];
  const regex = /\[\[(.*?)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    if (match[1]) {
      const linkText = match[1].split('|')[0] || '';
      links.push(linkText.trim());
    }
  }
  return links;
}

/**
 * Sorts files and folders within a directory according to user preferences or defaults.
 * Folders are always prioritized at the top, followed by file alphabetical order.
 * 
 * @param dirPath - Absolute path of the directory
 * @param filesList - Unsorted files within the directory
 * @returns Sorted array of note files
 */
export function getSortedFiles(dirPath: string, filesList: NoteFile[]): NoteFile[] {
  const pinnedFolders = readStoredList('mnemo:notes_pinned_folders');
  const pinnedFiles = readStoredList('mnemo:notes_pinned_files');

  const getCategory = (file: NoteFile) => {
    if (file.isDirectory) {
      return pinnedFolders.includes(file.path) ? 0 : 1;
    } else {
      return pinnedFiles.includes(file.path) ? 2 : 3;
    }
  };

  const defaultSort = (a: NoteFile, b: NoteFile) => {
    const catA = getCategory(a);
    const catB = getCategory(b);
    if (catA !== catB) return catA - catB;
    return a.name.localeCompare(b.name);
  };

  const savedOrderJson = localStorage.getItem(`mnemo:notes_order:${dirPath}`);
  if (!savedOrderJson) {
    return [...filesList].sort(defaultSort);
  }
  
  try {
    const order: string[] = JSON.parse(savedOrderJson);
    return [...filesList].sort((a, b) => {
      const catA = getCategory(a);
      const catB = getCategory(b);
      if (catA !== catB) return catA - catB;

      const indexA = order.indexOf(a.name);
      const indexB = order.indexOf(b.name);
      
      if (indexA !== -1 && indexB !== -1) {
        return indexA - indexB;
      }
      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;
      
      return a.name.localeCompare(b.name);
    });
  } catch (err) {
    console.error('Error parsing notes order:', err);
    return [...filesList].sort(defaultSort);
  }
}

/**
 * Parses frontmatter YAML block and returns metadata values and clean markdown body.
 * 
 * @param content - Raw markdown file content
 * @returns Parsed frontmatter structure containing title, spine, tags, and body markdown text
 */
export function parseFrontmatter(content: string): { title: string; spine: string; tags: string[]; markdown: string; extra: string } {
  // The body is OPTIONAL: a note whose text was all deleted is `---…---\n`
  // and nothing after. Requiring a body made that note read as "no
  // frontmatter" — title lost, header shown as text — and the next save built
  // a second header in front of the first.
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/);
  let title = '';
  // Empty means "no spine chosen" — the scan engine then classifies the note
  // by its content. Inventing IDEATIONAL here made every save stamp it back
  // into the file, which froze the whole corpus on one fake spine.
  let spine = '';
  let tags: string[] = [];
  let markdown = content;
  let extra = '';

  if (match && match[1] !== undefined) {
    const yaml = match[1];
    markdown = match[2] ?? '';

    const titleMatch = yaml.match(/^title:\s*(.*?)$/m);
    if (titleMatch && titleMatch[1]) {
      title = titleMatch[1].replace(/['"]/g, '').trim();
    }

    const spineMatch = yaml.match(/^spine:\s*(.*?)$/m);
    if (spineMatch && spineMatch[1]) {
      spine = spineMatch[1].toUpperCase().trim();
    }

    const tagsMatch = yaml.match(/^tags:\s*\[(.*?)\]/m);
    if (tagsMatch && tagsMatch[1]) {
      tags = tagsMatch[1].split(',').map(t => t.trim().replace(/['"]/g, '')).filter(Boolean);
    } else {
      const tagsBlockMatch = yaml.match(/^tags:\s*\r?\n((?:\s*-\s*\S+\r?\n?)*)/m);
      if (tagsBlockMatch && tagsBlockMatch[1]) {
        tags = tagsBlockMatch[1].split('\n').map(line => {
          const m = line.match(/^\s*-\s*(\S+)/);
          return m ? (m[1] ?? '').trim().replace(/['"]/g, '') : '';
        }).filter(Boolean);
      }
    }
    extra = frontmatterExtraLines(yaml);
  }

  return { title, spine, tags, markdown, extra };
}

/**
 * The header lines this app does not edit itself: everything except `title`,
 * `spine` and `tags` (a block list of tags included). A note exported from
 * Notion or Obsidian keeps its own properties there (rating, status, dates…),
 * and a save that rebuilt the header from the three known keys alone erased
 * them for good.
 *
 * @param yaml - The text between the two `---` fences
 * @returns The other lines, verbatim, newline-joined ('' when there are none)
 */
export function frontmatterExtraLines(yaml: string): string {
  const kept: string[] = [];
  let skippingTagList = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (skippingTagList) {
      if (/^\s+\S/.test(line) || /^-\s/.test(line)) continue;
      skippingTagList = false;
    }
    if (/^(title|spine):/.test(line)) continue;
    if (/^tags:/.test(line)) {
      // `tags:` with nothing after it opens a block list on the next lines.
      skippingTagList = line.replace(/^tags:/, '').trim() === '';
      continue;
    }
    kept.push(line);
  }
  return kept.join('\n').trim() === '' ? '' : kept.join('\n');
}

/**
 * The ONE frontmatter builder every write path uses. The spine line is written
 * only when a spine was actually chosen (properties picker, kanban drop,
 * template): an absent line lets the scan engine classify the note by the
 * intent of its content, where the old always-stamped IDEATIONAL default
 * poisoned the classification of every note.
 *
 * `extra` is the rest of the header as `parseFrontmatter` read it, written back
 * verbatim: the properties another tool put there are not this app's to drop.
 */
export function buildNoteFrontmatter(title: string, spine: string | undefined, tags: string[], extra?: string): string {
  const chosen = (spine ?? '').trim();
  const spineLine = chosen ? `spine: ${chosen.toUpperCase()}\n` : '';
  const extraLines = extra && extra.trim() ? `${extra.replace(/\s+$/, '')}\n` : '';
  return `---\ntitle: ${title}\n${spineLine}tags: [${tags.join(', ')}]\n${extraLines}---\n`;
}

/**
 * The file name (without `.md`) a note title gives, or null when the title
 * cannot name a file. A title is free text; a file name on Windows refuses
 * `\ / : * ? " < > |` and control characters, and drops trailing dots and
 * spaces on its own — kept here, the file would come out under a name nobody
 * typed.
 *
 * @param title - The title as typed in the editor
 */
export function noteFileNameFromTitle(title: string): string | null {
  const name = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return name || null;
}

/** A folder the user explicitly linked into the Notes explorer. */
export interface LinkedRoot {
  file: NoteFile;
  vaultName: string;
  color?: string;
}

/** Forward slashes, no trailing slash — so Windows and POSIX paths compare equal. */
function normalizePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * The linked folders that deserve their own root row in the explorer.
 *
 * Two kinds are dropped, for the same reason — they are already IN the tree:
 *
 *   - anything under the notes dir (it is the main tree);
 *   - a folder linked inside ANOTHER linked folder. That one is the duplication
 *     users were creating by hand: link a folder, notice its sub-folders look
 *     absent, link each of them too, and end up with the same files declared
 *     several times. Nothing is lost by hiding the duplicate root — the nested
 *     folder row carries its own link badge and unbind action.
 *
 * @param bindings - Every folder→vault binding known to the app
 * @param notesDir - The notes workspace directory, when it is known
 * @returns One root per linked folder that is not already displayed elsewhere
 */
export function pickLinkedRoots(
  bindings: { notesLink: boolean; watchPath: string; vaultName: string; color?: string }[],
  notesDir: string | null,
): LinkedRoot[] {
  const normNotes = normalizePath(notesDir ?? '').toLowerCase();
  const seen = new Set<string>();
  const candidates: { fwd: string; norm: string; vaultName: string; color?: string }[] = [];

  for (const b of bindings) {
    if (!b.notesLink) continue;
    const fwd = normalizePath(b.watchPath);
    const norm = fwd.toLowerCase();
    if (!fwd || seen.has(norm)) continue;
    if (normNotes && (norm === normNotes || norm.startsWith(`${normNotes}/`))) continue;
    seen.add(norm);
    candidates.push({ fwd, norm, vaultName: b.vaultName, color: b.color });
  }

  return candidates
    .filter(c => !candidates.some(other => other !== c && c.norm.startsWith(`${other.norm}/`)))
    .map(c => ({
      file: { name: c.fwd.split('/').pop() ?? c.fwd, path: c.fwd, isDirectory: true },
      vaultName: c.vaultName,
      color: c.color,
    }));
}

/**
 * Directories a notes tree never walks into — neither when listing, nor when
 * importing. Without the prune, importing a folder that happens to contain a
 * repo copied every README under node_modules into the workspace.
 */
export const SKIPPED_DIRS = new Set(['.vs', '.git', 'node_modules', 'dist', 'build', 'out', 'coverage']);

/** What the importer does with one file. */
export type ImportVerdict =
  /** Copy it as-is; it is already a note. */
  | { kind: 'copy' }
  /** Readable text, but not under a name the notes tree shows — wrap it. */
  | { kind: 'wrap'; language: string; targetName: string }
  /** Left where it is, and SAID so: the import never claims to have taken it. */
  | { kind: 'skip'; ext: string };

/** Note formats copied unchanged. */
const COPY_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'txt', 'text', 'org', 'rst']);

/**
 * Text formats the tree cannot display under their own extension.
 *
 * `.json` is the case that matters: the explorer hides every .json on purpose
 * (spine sidecars, board state, vault manifests), so a copied one would land in
 * the workspace and be invisible — an import that reports success and shows you
 * nothing. Wrapped into a markdown file with a fenced block, the content is
 * there verbatim, visible, searchable and ingestible.
 */
const WRAP_LANGUAGES: Record<string, string> = {
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  csv: 'csv',
};

/**
 * Decides what an import should do with a file, by name alone.
 *
 * @param fileName - The file's base name
 * @returns Copy it, wrap it into a note, or skip it (with the extension, so the
 *          summary can say WHAT it did not take)
 */
export function classifyImport(fileName: string): ImportVerdict {
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (COPY_EXTENSIONS.has(ext)) return { kind: 'copy' };
  const language = WRAP_LANGUAGES[ext];
  if (language) {
    return { kind: 'wrap', language, targetName: `${fileName.slice(0, dot)}.${ext}.md` };
  }
  return { kind: 'skip', ext: ext || fileName };
}

/**
 * Wraps a non-markdown text file as a note, verbatim inside a fenced block.
 *
 * @param originalName - The file's name on disk, kept as the note's title
 * @param language - Fence language hint
 * @param content - The file's exact content
 * @returns Markdown for the imported note
 */
export function wrapAsNote(originalName: string, language: string, content: string): string {
  // A fence long enough that a fence INSIDE the content cannot close it early.
  const fence = '`'.repeat(Math.max(3, ...(content.match(/`{3,}/g) ?? []).map(f => f.length + 1)));
  return `# ${originalName}

${fence}${language}
${content}
${fence}
`;
}
