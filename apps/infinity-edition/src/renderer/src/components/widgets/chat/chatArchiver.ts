// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Verbal Markdown archiving helpers for the Chat widget.
 *
 * When the user verbally asks the AI to "create a markdown file", these
 * helpers detect the request, extract markdown blocks from the response,
 * pick a destination folder under the vault's notes directory, and write
 * the files to disk.
 */

/** localStorage key holding the path of the most recently archived note (so an
 *  "update this file" request overwrites it rather than spawning a new file).
 *  localStorage (not session) so it survives the app reloads between create+update. */
const LAST_NOTE_KEY = 'mnemo:last-archived-note';

/**
 * System-prompt instruction injected (pre-inference) when the user asks to create
 * a Markdown file. The archiver only captures a document when the reply contains a
 * fenced ```markdown block; without this, the model often just *announces* "I created
 * the file" (prose) → nothing to capture → no file, no clickable link. This forces
 * the model to actually emit the document so runArchiver can write it + link it.
 */
export const CREATE_DOC_INSTRUCTION =
  '\n\n[DOCUMENT CREATION] The user asked you to create/save/UPDATE a Markdown document. ' +
  'You CANNOT write files yourself. Instead, OUTPUT THE COMPLETE DOCUMENT inside a single ' +
  'fenced ```markdown code block that starts with a "# " H1 title. Put the full content in the ' +
  'block — no truncation, no "see above". If this is an UPDATE to an existing document, re-output ' +
  'the WHOLE updated document (the previous content WITH the requested change integrated), keeping ' +
  'the same H1 title — never output only the changed part. Do NOT claim you created, saved, or wrote ' +
  'a file: the system saves the block automatically and shows a clickable link. Outside the block, ' +
  'add at most one short sentence.';

/**
 * Detects whether a user message is asking to create OR update markdown document(s).
 *
 * @param text - Raw user message
 * @returns matches (create or update), isMulti, and isUpdate (modify an existing doc)
 */
export function detectCreateDocRequest(text: string): { matches: boolean; isMulti: boolean; isUpdate: boolean } {
  const normalized = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const createVerbs = /\b(cr[eaou]+[a-z]*|gen[er]*[a-z]*|writ[e]*|mak[e]*|fai[ts]*|build)\b/i;
  // "met(s) a jour", "mettre a jour", "maj", update, modifie, complete, ajoute,
  // corrige, remplace, actualise, edit, reecris/rewrite, enrichis.
  const updateVerbs = /(met[s]?\s*a\s*jour|mettre\s*a\s*jour|\bmaj\b|\bupdate[a-z]*|\bmodif[a-z]*|\bcomplet[a-z]*|\bajoute[a-z]*|\bcorrig[a-z]*|\bremplac[a-z]*|\bactualis[a-z]*|\bedit[a-z]*|\breecri[a-z]*|\brewrite[a-z]*|\benrichi[a-z]*)/i;
  const fileNouns = /\b(fich[ie]*r[s]*|fich[e]*[s]*|fil[es]*|doc[s]*|document[s]*)\b/i;
  const formatNouns = /\b(md|markdown)\b/i;

  const isMulti = /\b(plusieurs|multi|les|des|fichiers|files|documents|docs)\b/i.test(normalized);
  const isUpdate = updateVerbs.test(normalized) && (fileNouns.test(normalized) || formatNouns.test(normalized));

  const matches = (createVerbs.test(normalized) && formatNouns.test(normalized))
    || (createVerbs.test(normalized) && fileNouns.test(normalized) && normalized.includes('md'))
    || isUpdate;

  return { matches, isMulti, isUpdate };
}

/**
 * Converts a document title into a filesystem-safe kebab-case slug.
 *
 * @param title - Human-readable title
 * @returns Slug limited to 50 characters
 */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 50);
}

/**
 * Extracts a folder the user explicitly named in the request, e.g.
 * "dans un r\u00e9pertoire de mes notes: Agriculture" \u2192 "Agriculture",
 * "in the folder Reports" \u2192 "Reports". Returns null when no folder keyword is
 * present (so the keyword auto-routing stays in charge of normal requests).
 *
 * @param query - Original user query
 * @returns The raw folder name, or null
 */
export function extractExplicitFolder(query: string): string | null {
  if (!/\b(r[\u00e9e]pertoire|dossier|folder|directory|carpeta)\b/i.test(query)) return null;
  // Prefer the text after the last colon ("\u2026 mes notes: Agriculture").
  let candidate = '';
  if (query.includes(':')) {
    candidate = query.slice(query.lastIndexOf(':') + 1);
  } else {
    // Else the tail right after the folder keyword, minus a leading article/filler.
    const m = query.match(/\b(?:r[\u00e9e]pertoire|dossier|folder|directory|carpeta)\b\s+(?:(?:le|la|l'|les|un|une|the|de|mes|my|of|notes)\s+)*(.+)$/i);
    candidate = m?.[1] ?? '';
  }
  const name = (candidate.split(/[,.\n]/)[0] ?? '').trim().replace(/^["']|["']$/g, '').trim();
  return name.length >= 2 && name.length <= 48 ? name : null;
}

/**
 * Picks the archive subfolder. An explicitly-named folder in the request wins
 * (e.g. "\u2026dans le dossier Agriculture"); otherwise routes by keyword
 * (concepts/sessions/user-guides/research) found in the query and title.
 *
 * @param baseNotesDir - Absolute path of the vault notes directory
 * @param title - Extracted document title
 * @param query - Original user query
 * @returns Relative and absolute destination paths
 */
export function resolveArchiveFolder(baseNotesDir: string, title: string, query: string): { relativePath: string; absolutePath: string } {
  const explicit = extractExplicitFolder(query);
  if (explicit) {
    const slug = slugify(explicit);
    if (slug) return { relativePath: `notes/${slug}`, absolutePath: `${baseNotesDir}/${slug}` };
  }

  const combined = (query + " " + title).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  let sub = "";
  if (/\b(arch|api|dev|tech|code|spec|concept|composant|component)\b/.test(combined)) {
    sub = "concepts";
  } else if (/\b(resume|session|reunion|discussion|conv|chat|compte-rendu|cr)\b/.test(combined)) {
    sub = "sessions";
  } else if (/\b(guide|tuto|help|user|manuel|mode d'emploi)\b/.test(combined)) {
    sub = "user-guides";
  } else if (/\b(search|recherche|scientific|analyse|research|etude)\b/.test(combined)) {
    sub = "research";
  }

  const rel = sub ? `notes/${sub}` : "notes";
  const abs = sub ? `${baseNotesDir}/${sub}` : baseNotesDir;
  return { relativePath: rel, absolutePath: abs };
}

/**
 * Extracts an explicit ".md" filename named in the request (e.g. "met à jour
 * raa-10-protocole.md avec X" → "raa-10-protocole.md"). Basename only; null when
 * none is present. This is the reliable update target — independent of the title
 * the model happens to pick.
 *
 * @param query - Original user query
 * @returns The basename (with .md), or null
 */
export function extractTargetFilename(query: string): string | null {
  const m = query.match(/\b([A-Za-z0-9_.\-]+\.md)\b/i);
  if (!m) return null;
  const base = (m[1]?.split(/[\\/]/).pop() ?? '').trim();
  return base.length >= 4 ? base : null; // at least "x.md"
}

/**
 * Recursively finds a note by basename under `dir` (first match, case-insensitive),
 * walking sub-folders via dialog.readDir. Returns the absolute path or null.
 */
async function findNoteByName(dir: string, filename: string, depth = 0): Promise<string | null> {
  if (depth > 6) return null;
  let res: { success: boolean; files?: { name: string; isDirectory: boolean; path: string }[] };
  try { res = await window.mnemo.dialog.readDir(dir); } catch { return null; }
  if (!res?.success || !res.files) return null;
  const target = filename.toLowerCase();
  for (const f of res.files) {
    if (!f.isDirectory && f.name.toLowerCase() === target) return f.path.replace(/\\/g, '/');
  }
  for (const f of res.files) {
    if (f.isDirectory) {
      const found = await findNoteByName(f.path, filename, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Extracts markdown blocks from an AI response and archives them as .md
 * files under the vault notes directory.
 *
 * @param queryText - The user query that triggered the creation request
 * @param aiResponseText - The full AI response to scan for markdown content
 * @param t - Translator (chat.archive* keys) — the report this returns is written
 *   directly into the assistant's chat bubble, so it must go through i18n like
 *   every other user-visible string in this cluster rather than staying English
 *   no matter the shell language.
 * @returns A markdown report appended to the chat bubble, or '' if nothing archived
 */
export async function runArchiver(
  queryText: string,
  aiResponseText: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): Promise<string> {
  const blocks = markdownBlocksOf(aiResponseText);
  if (blocks.length === 0) return '';

  try {
    const cfg = await window.mnemo.vault.getConfig();
    if (!cfg?.rootPath) return '';

    const normalizedRoot = cfg.rootPath.replace(/\\/g, '/');
    const baseNotesDir = `${normalizedRoot}/notes`;

    const { isUpdate } = detectCreateDocRequest(queryText);
    // An explicit ".md" filename in the request is the most reliable target —
    // find that exact file and overwrite it, independent of the model's title.
    const targetName = blocks.length === 1 ? extractTargetFilename(queryText) : null;

    const lastPath = await lastNoteStillThere(isUpdate, targetName);
    const run: ArchiveRun = { queryText, baseNotesDir, isUpdate, targetName, lastPath, single: blocks.length === 1, t };

    const archiveMessages: string[] = [];

    for (let idx = 0; idx < blocks.length; idx++) {
      archiveMessages.push(await archiveBlock(run, blocks[idx] ?? '', idx));
    }

    if (archiveMessages.length > 0) {
      window.dispatchEvent(new Event('mnemo-notes-meta-change'));
      return `\n\n---\n\n💾 **${t('chat.archiveReportHeader')}**\n` + archiveMessages.join('\n');
    }
  } catch (archiveErr) {
    console.error('[ChatWidget] Error during auto-archiving:', archiveErr);
  }
  return '';
}

/** The markdown documents of a reply: its fenced blocks, else the whole reply when it IS one. */
function markdownBlocksOf(aiResponseText: string): string[] {
  const blockRegex = /```(?:markdown|md)?\n([\s\S]*?)```/g;
  let match;
  const blocks: string[] = [];
  while ((match = blockRegex.exec(aiResponseText)) !== null) {
    const content = match[1]?.trim();
    if (content) blocks.push(content);
  }

  // Fallback (no code fence): archive ONLY when the WHOLE reply is itself a raw
  // markdown document — i.e. it STARTS with an H1 or frontmatter. Never grab the
  // text after a mid-reply "---" or heading: that captured ordinary conversation
  // (the model uses "---" as a separator) and spawned junk "document-<ts>.md" notes.
  if (blocks.length === 0) {
    const trimmed = aiResponseText.trim();
    if (trimmed.startsWith('# ') || trimmed.startsWith('---')) blocks.push(trimmed);
  }
  return blocks;
}

/**
 * The last archived note, which an "update" reuses. Validated when it would
 * be reused — never resurrect a deleted note.
 */
async function lastNoteStillThere(isUpdate: boolean, targetName: string | null): Promise<string | null> {
  let lastPath: string | null = null;
  try { lastPath = localStorage.getItem(LAST_NOTE_KEY); } catch { /* localStorage unavailable */ }
  if (isUpdate && !targetName && lastPath) {
    let stillExists = false;
    try { stillExists = !!(await window.mnemo.dialog.readFile(lastPath))?.success; } catch { stillExists = false; }
    if (!stillExists) {
      lastPath = null;
      try { localStorage.removeItem(LAST_NOTE_KEY); } catch { /* ignore */ }
    }
  }
  return lastPath;
}

/** What every block of one archiving shares. */
interface ArchiveRun {
  queryText: string;
  baseNotesDir: string;
  isUpdate: boolean;
  targetName: string | null;
  lastPath: string | null;
  /** The reply holds one block. */
  single: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** Where a block goes. Destination priority: explicit filename → last note (update) → title+folder. */
async function destinationOf(run: ArchiveRun, title: string | undefined, idx: number): Promise<{ fullPath: string; isOverwrite: boolean }> {
  let fullPath: string;
  let isOverwrite = false;
  if (run.targetName) {
    const found = await findNoteByName(run.baseNotesDir, run.targetName);
    if (found) {
      fullPath = found;
      isOverwrite = true;
    } else {
      // Named file doesn't exist yet → create it (with that exact name).
      const cat = resolveArchiveFolder(run.baseNotesDir, title || '', run.queryText);
      fullPath = `${cat.absolutePath}/${run.targetName}`;
    }
  } else if (run.isUpdate && run.single && run.lastPath) {
    fullPath = run.lastPath;
    isOverwrite = true;
  } else {
    const baseName = title ? slugify(title) : `document-${Date.now()}-${idx + 1}`;
    const cat = resolveArchiveFolder(run.baseNotesDir, title || '', run.queryText);
    fullPath = `${cat.absolutePath}/${baseName}.md`;
  }
  return { fullPath, isOverwrite };
}

/** Writes one block where it goes and returns its line of the report. */
async function archiveBlock(run: ArchiveRun, blockContent: string, idx: number): Promise<string> {
  const { t } = run;
  // Find first H1 title
  const h1Match = blockContent.match(/^#\s+(.+)$/m);
  const title = h1Match ? h1Match[1]?.trim() : '';

  const dest = await destinationOf(run, title, idx);
  const isOverwrite = dest.isOverwrite;
  const fullPath = dest.fullPath.replace(/\\/g, '/').replace(/\/+/g, '/');
  await window.mnemo.dialog.mkdir(fullPath.slice(0, fullPath.lastIndexOf('/')));

  const writeRes = await window.mnemo.dialog.writeFile(fullPath, blockContent);
  if (writeRes.success) {
    try { localStorage.setItem(LAST_NOTE_KEY, fullPath); } catch { /* ignore */ }
    // Reload an already-open Notes tab for this exact path (disk write alone
    // doesn't refresh an open editor tab).
    window.dispatchEvent(new CustomEvent('mnemo:note-updated', { detail: { path: fullPath } }));
    const displayPath = fullPath.replace(run.baseNotesDir + '/', '');
    const label = isOverwrite ? t('chat.archiveUpdated') : t('chat.archiveArchived');
    return `📄 **[${label}]** [${displayPath}](file://${fullPath})`;
  }
  return `⚠️ **[${t('chat.archiveErrorLabel')}]** ${t('chat.archiveErrorMessage', { error: writeRes.error ?? '' })}`;
}
