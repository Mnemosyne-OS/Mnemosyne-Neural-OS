// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBoardExport — the board turned into a file, and the report of what
 * happened (doc 92 §14).
 *
 * Moved out of ImageStudioWidget, which was past two thousand lines: it is one
 * self-contained job that reads what the board SHOWS and writes one dialog.
 *
 * @module studio/useBoardExport
 */
import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import { runningReport, type ExportFormat, type ExportReport, type ExportScope, type SkippedPlane } from './exportReport';
import {
  boardBounds, boardHtml, drawBoard, nativeScale, pdfPage, textPlaneHeight, type PlacedPlane,
} from './boardExport';
import { exportPixels, exportScale, type BoardFormat } from './boardFormats';
import { fontCss } from './planeText';
import type { Artboard } from './studioBoardStore';
import { withCeiling, EXPORT_CEILING_MS, STUDIO_CALL_TIMEOUT } from './callCeiling';

/** One export. `planeId` names the plane for a right-click « Exporter l'image… »,
 *  which acts on the plane under the pointer, not on the selection. */
export interface ExportRequest {
  format: ExportFormat;
  scope: ExportScope;
  quality: number;
  planeId?: string;
}

export interface BoardExportDeps {
  /** The planes on the board right now: what the eye hides stays out of the file. */
  shown: Artboard[];
  urls: Record<string, string>;
  selectedId: string | null;
  /** The format's frame in board points, or null on the infinite plane. */
  frame: { x: number; y: number; w: number; h: number } | null;
  format: BoardFormat;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The board's frame, or the span its planes cover. */
type Bounds = NonNullable<BoardExportDeps['frame']>;

/** What the two roads of one export share, once the planes are placed. */
interface ExportJob {
  input: ExportRequest;
  format: BoardFormat;
  t: BoardExportDeps['t'];
  setExportReport: (r: ExportReport | null) => void;
  fail: (reason: string, skipped?: SkippedPlane[], drawn?: number) => void;
  placed: PlacedPlane[];
  skipped: SkippedPlane[];
  bounds: Bounds;
  framed: boolean | null;
  stamp: number;
}

export function useBoardExport({ shown, urls, selectedId, frame, format, t }: BoardExportDeps): {
  exportReport: ExportReport | null;
  setExportReport: (r: ExportReport | null) => void;
  runExport: (input: ExportRequest) => Promise<void>;
} {
  const [exportReport, setExportReport] = useState<ExportReport | null>(null);
  /** Decoded pictures, by plane, kept for the exporter's next pass. */
  const loadedImages = useRef<Map<string, CanvasImageSource>>(new Map());

  /**
   * Turns the board into a file.
   *
   * Every picture is already decoded in this window, so the drawing happens
   * here; only the bytes cross the bridge. The natural size of each picture is
   * read from the loaded image, because the store keeps a plane's WIDTH and
   * lets its height follow the picture's own ratio.
   *
   * 🚨 IT REPORTS THROUGH THE DIALOG, AND IT REPORTS EVERY OUTCOME. What used
   * to happen: a plane whose picture had not been read back yet was skipped
   * with a `continue`, a canvas that refused to serialize came back as the
   * same eight-word sentence as a refused path, and the whole thing was told
   * in grey 9.5px text under the button. That is the "works one time in three"
   * this was reported as (field 2026-08-30, Linux) — three different failures
   * wearing one face, and one of them silent.
   */
  const exportBoard = useCallback((
    input: ExportRequest,
  ): Promise<void> => (
    exportBoardFile({ shown, urls, selectedId, frame, format, t }, loadedImages, setExportReport, input)
  ), [shown, urls, selectedId, frame, format, t]);

  /**
   * The export, with a floor under it.
   *
   * ⛔ NOTHING may leave this without a report. `exportBoard` names every
   * failure it can see, but a throw from anywhere else — the save dialog, the
   * bridge, an out-of-memory canvas — would otherwise close the box and leave
   * the button spinning back to idle with no word at all, which is the exact
   * shape of the bug this work exists to end.
   */
  const runExport = useCallback(async (
    input: ExportRequest,
  ): Promise<void> => {
    try {
      await exportBoard(input);
    } catch (err) {
      console.error('[STUDIO] export threw:', err);
      setExportReport({
        phase: 'failed', format: input.format, scope: input.scope,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }, [exportBoard]);

  return { exportReport, setExportReport, runExport };
}

// ── Steps of the export ──────────────────────────────────────────────────────

/** `exportBoard`: the board turned into a file, every outcome reported through the dialog. */
async function exportBoardFile(
  deps: BoardExportDeps, loadedImages: MutableRefObject<Map<string, CanvasImageSource>>,
  setExportReport: (r: ExportReport | null) => void, input: ExportRequest,
): Promise<void> {
  const { shown, urls, selectedId, frame, format, t } = deps;
  const fail = (reason: string, skipped: SkippedPlane[] = [], drawn = 0): void => {
    setExportReport({ phase: 'failed', format: input.format, scope: input.scope, reason, skipped, drawn });
  };

  // What the eye hides stays out of the file: an export is what the board shows.
  const wanted = input.scope === 'selected'
    ? shown.filter(b => b.id === (input.planeId ?? selectedId))
    : shown;
  const placed: PlacedPlane[] = [];
  const skipped: SkippedPlane[] = [];
  // Text is measured through a context, so a title wraps in the file the way
  // it wraps on the board.
  const gauge = document.createElement('canvas').getContext('2d');
  for (const board of wanted) {
    await placePlane(board, urls, gauge, loadedImages, placed, skipped);
  }
  if (placed.length === 0) { fail('NOTHING_DRAWN', skipped); return; }

  /**
   * What the export renders.
   *
   * With a format chosen, the FRAME is the authority and everything outside
   * it is cut at the edge: that is what picking A4 means. Exporting one
   * selected plane still means that plane, frame or not, because the person
   * asked for a picture and not for a page.
   */
  const framed = frame && input.scope !== 'selected';
  const bounds = framed ? frame : boardBounds(placed);
  const stamp = Date.now();

  const job: ExportJob = { input, format, t, setExportReport, fail, placed, skipped, bounds, framed, stamp };
  if (input.format === 'pdf') {
    await exportPdf(job);
    return;
  }

  await exportRaster(job, loadedImages, input.format);
}

/** One plane of the export: measured if text, decoded if a picture, or named as skipped. */
async function placePlane(
  board: Artboard, urls: Record<string, string>, gauge: CanvasRenderingContext2D | null,
  loadedImages: MutableRefObject<Map<string, CanvasImageSource>>, placed: PlacedPlane[], skipped: SkippedPlane[],
): Promise<void> {
  // 🪤 A TEXT PLANE HAS NO FILE. Reaching for `urls[path]` first dropped
  // every title out of every export, in silence — the one thing on a board
  // that has nothing to read back off the disk.
  if (board.text) {
    const text = board.text;
    let measure: ((s: string) => number) | undefined;
    if (gauge) { gauge.font = fontCss(text); measure = s => gauge.measureText(s).width; }
    placed.push({ board, w: board.w, h: textPlaneHeight(text, board.w, measure) });
    return;
  }
  const url = board.path ? urls[board.path] : undefined;
  // A plane with no picture cannot be drawn. It is left out rather than
  // exported as a hole — and NAMED in the report, because an export that
  // quietly dropped four pictures is not a smaller success.
  if (!url) { skipped.push({ label: board.prompt, reason: 'pending' }); return; }
  const img = new Image();
  await new Promise<void>(resolve => {
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
  });
  if (!img.naturalWidth) { skipped.push({ label: board.prompt, reason: 'unreadable' }); return; }
  placed.push({ board, url, w: board.w, h: board.w * (img.naturalHeight / img.naturalWidth), naturalW: img.naturalWidth });
  loadedImages.current.set(board.id, img);
}

/** The PDF road: the page, the save dialog, the host's print, and what it counted. */
async function exportPdf(job: ExportJob): Promise<void> {
  const { input, format, t, setExportReport, fail, placed, skipped, bounds, framed, stamp } = job;
  // The paper the board asked for: its print format when it has one, its
  // own span otherwise.
  const page = pdfPage(bounds, framed ? format.cm : undefined);
  const filePath = await window.mnemo.dialog.showSaveDialog({
    title: t('imageStudio.exportGo'),
    defaultPath: `board-${stamp}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  // Backing out of the save dialog is not an outcome to report.
  if (!filePath) return;
  setExportReport(runningReport('pdf', input.scope));
  const res = await window.mnemo.dialog.exportBoardPdf({
    html: boardHtml(placed, bounds, page),
    filePath,
    widthMm: page.wMm,
    heightMm: page.hMm,
  });
  if (!res?.success) { fail(res?.error ?? 'UNKNOWN', skipped, placed.length); return; }
  // 🚨 The host COUNTS the pictures that decoded in its hidden window. One
  // that did not is a blank rectangle in the file: said, not counted drawn
  // (the PDF used to report every plane drawn whatever the host measured).
  const pictures = placed.filter(p => p.url).length;
  const blank = typeof res.data?.pictures === 'number' ? Math.max(0, pictures - res.data.pictures) : 0;
  const pdfSkipped = blank > 0
    ? [...skipped, ...Array.from({ length: blank }, () => ({ label: t('imageStudio.exportPdfPicture'), reason: 'unreadable' as const }))]
    : skipped;
  setExportReport({
    phase: 'done', format: 'pdf', scope: input.scope,
    filePath: res.data?.path ?? filePath,
    // 🎭 A size the host did not report is unknown, never zero.
    bytes: typeof res.data?.bytes === 'number' ? res.data.bytes : null,
    drawn: placed.length - blank, skipped: pdfSkipped,
  });
}

/** The picture road: the canvas drawn, the save dialog, the bytes encoded and written. */
async function exportRaster(
  job: ExportJob, loadedImages: MutableRefObject<Map<string, CanvasImageSource>>, kind: 'png' | 'jpeg',
): Promise<void> {
  const { input, format, t, setExportReport, fail, placed, skipped, bounds, framed, stamp } = job;
  // A framed export produces EXACTLY the pixels the format promised; a free
  // one keeps the old ceiling, because a board can span ten thousand points
  // and a canvas that large fails to allocate rather than exporting slowly.
  const scale = framed ? exportScale(format) : nativeScale(placed, bounds, 8000);
  const canvas = document.createElement('canvas');
  // 🚨 Framed, the canvas IS the promised pixels: the frame on screen is a
  // rounded rectangle, so one scale taken from its width left A2 at 4961 ×
  // 7012 under a label saying 7016 (and A4 at 3509). The tiny difference
  // between the two axes (< 0.1 %) is absorbed by the context below.
  const size = exportPixels(format, bounds, scale, !!framed);
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) { fail('NO_CANVAS', skipped, placed.length); return; }
  if (framed) ctx.scale(canvas.width / (bounds.w * scale), canvas.height / (bounds.h * scale));
  drawBoard(ctx, placed, bounds, loadedImages.current, {
    // JPEG has no transparency: without a ground it comes out black.
    ...(input.format === 'jpeg' ? { background: '#ffffff' } : {}),
    scale,
  });

  const ext = input.format === 'jpeg' ? 'jpg' : 'png';
  const filePath = await window.mnemo.dialog.showSaveDialog({
    title: t('imageStudio.exportGo'),
    defaultPath: `board-${stamp}.${ext}`,
    filters: [{ name: input.format.toUpperCase(), extensions: [ext] }],
  });
  if (!filePath) return;
  setExportReport(runningReport(input.format, input.scope));

  const mime = input.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const q = Math.max(0.4, Math.min(1, input.quality / 100));
  // 🪤 BYTES, not base64. A print-sized board serialized past the host's
  // ceiling as a data URL and came back TOO_LARGE while a small board on the
  // same machine went through. `toDataURL` stays as the way home, because
  // jsdom (and any context without a real encoder) has no `toBlob`.
  let payload: { bytes: Uint8Array; kind: 'png' | 'jpeg' } | { dataUrl: string } | null = null;
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, mime, q));
    if (blob) {
      payload = { bytes: new Uint8Array(await blob.arrayBuffer()), kind };
    }
  }
  if (!payload) {
    const dataUrl = canvas.toDataURL(mime, q);
    // A canvas too large to serialize answers `data:,` — a string that is
    // not an error and not a picture either.
    if (!dataUrl.startsWith('data:image/')) {
      fail(`CANVAS_REFUSED: ${canvas.width}×${canvas.height}`, skipped, placed.length);
      return;
    }
    payload = { dataUrl };
  }

  const res = await withCeiling(window.mnemo.dialog.exportImage({ ...payload, filePath }), EXPORT_CEILING_MS, STUDIO_CALL_TIMEOUT);
  if (!res?.success) { fail(res?.error ?? 'UNKNOWN', skipped, placed.length); return; }
  setExportReport({
    phase: 'done', format: input.format, scope: input.scope,
    filePath: res.data?.path ?? filePath,
    bytes: typeof res.data?.bytes === 'number' ? res.data.bytes : null,
    drawn: placed.length, skipped,
  });
}
