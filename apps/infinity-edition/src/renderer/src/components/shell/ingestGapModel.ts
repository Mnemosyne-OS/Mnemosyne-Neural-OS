// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ingestGapModel.ts — what the end-of-wave card says, as pure functions.
 *
 * A wave finishing is the one moment the human is already thinking about what
 * just entered memory, and therefore the only moment "here is what did NOT"
 * costs them nothing. This module decides which lines that card carries and
 * which action each line offers, with no React and no IPC, so the rules are
 * testable without mounting anything.
 *
 * Two rules run through all of it:
 *
 *  - a line exists only when it carries a NUMBER SOMEONE MEASURED. A scope no
 *    watcher ran over reports `observed:false`, and its zeros are the absence
 *    of a measurement. Rendering them as "0 images ignorées" would tell the
 *    human their folder is clean on the strength of a pass that never ran.
 *  - an action exists only when it can actually change the number. Offering to
 *    switch on an engine that is already on, or to re-queue an empty queue, is
 *    a button whose success looks exactly like its failure.
 *
 * @module components/shell/ingestGapModel
 */

/** What the buttons on a gap line can do. */
export type GapActionId =
  /** Image ingestion is off: turn it on (Settings does the install if needed). */
  | 'enableImages'
  /** Image ingestion is on but its engine or weights are missing. */
  | 'installImageEngine'
  /** Images enter, but the words printed on them are not read. */
  | 'enableImageOcr'
  /** Documents are parked because no OCR engine is installed. */
  | 'installOcrEngine'
  /** A heavier OCR engine would read these documents in more detail. */
  | 'upgradeOcrEngine'
  /** Re-queue everything parked waiting for an engine that now exists. */
  | 'retryPending';

/** The engine facts the card reads, gathered from theia:status and ocr:engines. */
export interface GapEngineState {
  /** theia-config `enabled`: images may enter memory at all. */
  imagesEnabled: boolean;
  /** Sidecar AND weights present — image ingestion cannot work without both. */
  imageEngineReady: boolean;
  /** theia-config `ocrImages`: the words printed on an image are read. */
  imageOcrEnabled: boolean;
  /** The OCR engine the human selected. */
  ocrEngineId: string | null;
  /** Its human label, as the engine catalogue writes it. */
  ocrEngineLabel: string | null;
  /** Whether that selected engine is actually installed. */
  ocrEngineReady: boolean;
  /** Whether the heavy engine (layout, tables, formulas) is installed. */
  heavyOcrReady: boolean;
  /** The heavy engine's id in the catalogue, when the catalogue has one. */
  heavyOcrId: string | null;
}

/** One row of the card. */
export interface GapLine {
  /** Locale key suffix under `ingestGaps.` — never a sentence built here. */
  key: string;
  /** The measured number this line is about. */
  count: number;
  /** The action offered, or null for a line that only states a fact. */
  action: GapActionId | null;
  /**
   * A second action on the same line, when closing the gap leaves a choice
   * that is about these very files. Only ever offered next to a real gap: it
   * has no measured count of its own, so it can never be a line by itself.
   */
  also?: GapActionId;
  /** Substitutions the caller feeds to `t()`, already stringified. */
  vars?: Record<string, string>;
}

/**
 * The extensions behind an uncovered-image count, most frequent first.
 *
 * Named so the card can say ".jpg, .png" instead of "images": in the field the
 * difference is between a human recognising their scan folder and a human
 * wondering which folder is even being talked about. Capped at three because a
 * card is not a report, and the count above it stays the whole truth.
 */
export function topExts(exts: Record<string, number>, max = 3): string[] {
  return Object.entries(exts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([ext]) => ext);
}

/**
 * Which action closes the image gap.
 *
 * The distinction the button text depends on: image ingestion switched OFF is
 * one click away from working, while switched ON with no engine on disk needs
 * a download. Collapsing them into "activer les images" would leave the human
 * pressing a switch that is already in the position they want.
 */
function imageAction(engines: GapEngineState): GapActionId {
  if (!engines.imagesEnabled) return 'enableImages';
  return engines.imageEngineReady ? 'enableImages' : 'installImageEngine';
}

/**
 * The lines of one gap report, in the order the card renders them.
 *
 * Ordered by what the human loses, not by how loud the number is: files that
 * exist and cannot be recalled come before files that were read at a lower
 * fidelity than another engine could reach.
 */
export function gapLines(report: IngestGapReport, engines: GapEngineState): GapLine[] {
  // Nobody looked. There is nothing honest to say about this scope, and a card
  // full of zeros would say the opposite of the truth.
  if (!report.observed) return [];

  const lines: GapLine[] = [];

  if (report.uncoveredImages > 0) {
    const exts = topExts(report.uncoveredImageExts);
    // Reading the words printed on an image is a SECOND question, and it only
    // makes sense once an OCR engine exists to read them. It rides the images
    // line rather than standing alone: nobody measured how many ingested
    // images carry text, and a line with an invented count is worse than none.
    const offerImageOcr = !engines.imageOcrEnabled && engines.ocrEngineReady;
    lines.push({
      key: 'images',
      count: report.uncoveredImages,
      action: imageAction(engines),
      ...(offerImageOcr ? { also: 'enableImageOcr' as const } : {}),
      ...(exts.length ? { vars: { exts: exts.join(', ') } } : {}),
    });
  }

  if (report.pendingOcr > 0) {
    lines.push({
      key: 'pendingOcr',
      count: report.pendingOcr,
      // An engine that is not on disk cannot read anything, so re-queueing
      // would park the same files again and report a success for it.
      action: engines.ocrEngineReady ? 'retryPending' : 'installOcrEngine',
    });
  }

  if (report.pendingEmbeds > 0) {
    lines.push({ key: 'pendingEmbeds', count: report.pendingEmbeds, action: 'retryPending' });
  }

  // Not a gap: a statement about the door the text came through, and the one
  // place where naming a heavier engine is information rather than an ad. It
  // is withheld once that engine is installed, and whenever it is already the
  // one that did the reading.
  if (
    report.ocrReadFiles > 0
    && engines.heavyOcrId !== null
    && !engines.heavyOcrReady
    && engines.ocrEngineId !== engines.heavyOcrId
  ) {
    lines.push({
      key: 'ocrRead',
      count: report.ocrReadFiles,
      action: 'upgradeOcrEngine',
      vars: { engine: engines.ocrEngineLabel ?? engines.ocrEngineId ?? '' },
    });
  }

  return lines;
}

/**
 * Whether an image gap can be stated at all.
 *
 * Separate from `gapLines` because the images line is the one the whole card
 * was built for, and a surface may want to ask about it alone.
 */
export function hasImageGap(report: IngestGapReport): boolean {
  return report.observed && report.uncoveredImages > 0;
}

/**
 * Does this report deserve a card?
 *
 * A report carrying only `ocrRead` is not a problem anybody has: the documents
 * were read. It earns a mention next to a real gap and never a card of its own,
 * or the app interrupts a successful ingestion to sell an engine.
 */
export function shouldShowCard(report: IngestGapReport, engines: GapEngineState): boolean {
  return gapLines(report, engines).some(l => l.key !== 'ocrRead');
}
