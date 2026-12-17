// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * exportReport — what an export is doing, and what it did.
 *
 * An export used to answer with ONE LINE of grey text under a button: the same
 * eight-word sentence whether the file was written, the canvas failed to
 * serialize, the host refused the path, or nothing was drawn at all. From the
 * outside "it works one time in three" was the only description available,
 * because the app never said which of those had happened (field 2026-08-30,
 * Linux).
 *
 * So the export reports a STRUCTURE instead of a sentence:
 *
 *   - the phase, so the wait is visible while the bytes are written;
 *   - the path, so the file can be opened without hunting for it;
 *   - what was drawn AND what was left out, because an export that quietly
 *     skipped four planes is not a success with a smaller picture;
 *   - the raw reason on failure, kept verbatim next to the human sentence —
 *     the code is what makes a bug report actionable.
 *
 * 🎭 `bytes` is `number | null`. A file whose size was not reported is UNKNOWN,
 * never 0: a "0 MB" under a green tick describes a file that was not written.
 *
 * @module studio/exportReport
 */

/** What can leave the board. */
export type ExportFormat = 'png' | 'jpeg' | 'pdf';

/** The whole board, or the one plane that is picked. */
export type ExportScope = 'board' | 'selected';

/** Why a plane is not in the file. Named, because "3 skipped" is an accusation
 *  without a reason. */
export type SkipReason =
  /** Its picture has not been read back off the disk yet. */
  | 'pending'
  /** Its bytes were read but would not decode. */
  | 'unreadable';

export interface SkippedPlane {
  /** What the plane is called on the board — the prompt it was made from. */
  label: string;
  reason: SkipReason;
}

export interface ExportReport {
  phase: 'running' | 'done' | 'failed';
  format: ExportFormat;
  scope: ExportScope;
  /** Where the file landed. Only ever set once it exists. */
  filePath?: string;
  /** Size on disk, or null when the host did not say. NEVER 0 for unknown. */
  bytes?: number | null;
  /** How many planes are in the file. */
  drawn?: number;
  /** The ones that are not, and why. */
  skipped?: SkippedPlane[];
  /** The raw failure, verbatim, for the person who has to fix it. */
  reason?: string;
}

/** The report a fresh run starts from. */
export function runningReport(format: ExportFormat, scope: ExportScope): ExportReport {
  return { phase: 'running', format, scope };
}

/**
 * The i18n key that explains a raw failure, or null when nothing explains it.
 *
 * The codes come from `studio:exportImage` / `studio:exportPdf` and from the
 * canvas itself. Anything unrecognised falls through to the raw string rather
 * than to a generic sentence that would describe the wrong thing.
 */
export function reasonKey(reason: string): string | null {
  const code = reason.split(':')[0]?.trim() ?? '';
  switch (code) {
    case 'NO_PATH': return 'imageStudio.exportWhy.noPath';
    case 'PATH_OUTSIDE_HOME': return 'imageStudio.exportWhy.outsideHome';
    case 'NOT_AN_IMAGE_DATA_URL': return 'imageStudio.exportWhy.notAnImage';
    case 'EXTENSION_MISMATCH': return 'imageStudio.exportWhy.extMismatch';
    case 'TOO_LARGE': return 'imageStudio.exportWhy.tooLarge';
    case 'CANVAS_REFUSED': return 'imageStudio.exportWhy.canvasRefused';
    case 'NO_CANVAS': return 'imageStudio.exportWhy.canvasRefused';
    case 'RENDER_TIMEOUT': return 'imageStudio.exportWhy.renderTimeout';
    case 'NOTHING_DRAWN': return 'imageStudio.exportWhy.nothingDrawn';
    default: return null;
  }
}

/**
 * Megabytes, or a dash.
 *
 * 🎭 An unknown size renders as `—`. Rounding `null` to "0.0 MB" would put a
 * measurement on the screen that nobody took.
 */
export function sizeLabel(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1e6) return `${(bytes / 1e3).toFixed(0)} kB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** The file's own name, for a dialog that should not print a whole path. */
export function fileName(filePath: string): string {
  const cut = filePath.split(/[\\/]/).filter(Boolean);
  return cut[cut.length - 1] ?? filePath;
}
