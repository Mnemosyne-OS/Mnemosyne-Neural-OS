// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeOriginCopy.ts — the shell's half of the one-time storage copy
 * (doc 287, pentest 2026-12 C-01).
 *
 * A cartridge now runs under its own origin; the first time an eligible one
 * opens there, its storage from the old shared origin is copied in BEFORE its
 * document loads, so it finds its settings and its databases as they were.
 * Main decides whether a copy is due (and hands two one-time token URLs); this
 * module runs the two hidden pages and reports the outcome.
 *
 * 🚨 Order: the caller must not load the cartridge's frame before the promise
 * settles. Concurrency: copies run one at a time in this window, one promise
 * per cartridge (a restored layout opens many at once); across windows main's
 * lease answers `busy` and this waits for the other window to finish.
 * 🚨 A failed attempt is retried BEFORE the frame loads, until main gives up
 * (cartridgeOriginCopy MAX_COPY_FAILURES). Retrying at the next open would be
 * useless: the cartridge would have written its defaults into the new origin,
 * and the copy never overwrites. Only after the last failure does the frame
 * load on an empty origin, and the log says why.
 *
 * @module lib/cartridgeOriginCopy
 */
import { COPY_MESSAGES, isProtocolCartridgeUrl } from '../../../shared/plugins/cartridgeOrigin';
import { withDeadline } from '../../../shared/lib/withDeadline';

/** One attempt (export, import, both pages) must end within this. */
export const COPY_TIMEOUT_MS = 60_000;
/**
 * How long to wait for another window's copy: past main's lease (90 s), so a
 * frame here never loads while the other window is still writing its origin.
 */
const BUSY_WAIT_MS = 100_000;
/** How often to ask again while another window holds the copy. */
const BUSY_POLL_MS = 500;
/** Attempts in one open, whatever main answers (main gives up after 2). */
const MAX_ATTEMPTS = 3;
/** One IPC answer. */
const IPC_MS = 15_000;

/**
 * Where the storage step of an opening spent its time (the launch line,
 * lib/cartridgeLaunchTiming). All durations in ms, from `performance.now()`.
 */
export interface StorageTiming {
  /**
   * `none`: nothing to copy (or not a protocol URL); `copied`; `failed`: the
   * last attempt failed; `busy-timeout`: another window kept the copy past
   * BUSY_WAIT_MS; `error`: main could not answer.
   */
  outcome: 'none' | 'copied' | 'failed' | 'busy-timeout' | 'error';
  /** Waiting behind earlier copies of this window's queue. */
  queueMs: number;
  /** Main's `prepareCopy` answers, summed. */
  askMs: number;
  /** Waiting while another window held this cartridge's copy. */
  busyMs: number;
  /** Export page, from its frame's creation to its dump, summed over attempts. */
  exportMs: number;
  /** Import page, from its frame's creation to its report, summed over attempts. */
  importMs: number;
  /** Copy attempts made in this open. */
  attempts: number;
}

const NO_COPY: StorageTiming = { outcome: 'none', queueMs: 0, askMs: 0, busyMs: 0, exportMs: 0, importMs: 0, attempts: 0 };

let queue: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<StorageTiming>>();

/** One line in the main log (`console.*` never reaches it). */
const note = (line: string): void => { window.mnemo?.logs?.note?.(line); };

/**
 * Resolves once the cartridge's new origin holds its copied storage, or once
 * there is nothing to copy, with where the time went. Never rejects.
 *
 * @param pluginId - The installed cartridge
 * @param url - The URL its frame is about to load (only `mnemo-plugin://` ones are concerned)
 */
export function ensureCartridgeStorage(pluginId: string, url: string): Promise<StorageTiming> {
  if (!isProtocolCartridgeUrl(url) || !window.mnemo?.cartridgeOrigin) return Promise.resolve({ ...NO_COPY });
  const running = inFlight.get(pluginId);
  if (running) return running;
  const t: StorageTiming = { ...NO_COPY };
  const calledAt = performance.now();
  const p = queue
    .then(() => { t.queueMs = performance.now() - calledAt; return runCopy(pluginId, t); })
    .catch((err: unknown) => {
      console.error(`[ORIGIN-COPY] ${pluginId}: copy step failed, loading the cartridge anyway:`, err);
      t.outcome = 'error';
    })
    .then(() => t)
    .finally(() => { inFlight.delete(pluginId); });
  queue = p;
  inFlight.set(pluginId, p);
  return p;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function runCopy(pluginId: string, t: StorageTiming): Promise<void> {
  const busyUntil = Date.now() + BUSY_WAIT_MS;
  // A floor under main's own limit, should a failure never reach main's record.
  for (; t.attempts < MAX_ATTEMPTS;) {
    const askedAt = performance.now();
    let res: Awaited<ReturnType<typeof window.mnemo.cartridgeOrigin.prepareCopy>>;
    try {
      res = await withDeadline('cartridgeOrigin.prepareCopy', IPC_MS, window.mnemo.cartridgeOrigin.prepareCopy({ pluginId }));
    } finally {
      // Counted when main never answered too: the line must show those 15 s.
      t.askMs += performance.now() - askedAt;
    }
    if (!res?.success || !res.data) {
      console.error(`[ORIGIN-COPY] ${pluginId}: main could not say whether a copy is due:`, res?.error);
      t.outcome = 'error';
      return;
    }
    const d = res.data;
    if (d.needed === false) return;
    if (d.needed === 'busy') {
      if (Date.now() > busyUntil) {
        console.warn(`[ORIGIN-COPY] ${pluginId}: another window is still copying, loading without waiting more`);
        t.outcome = 'busy-timeout';
        return;
      }
      const sleptAt = performance.now();
      await sleep(BUSY_POLL_MS);
      t.busyMs += performance.now() - sleptAt;
      continue;
    }
    t.attempts += 1;
    // Dated here: the copy's start was the step nothing in the log could place (2026-12-03).
    note(`[ORIGIN-COPY] ${pluginId}: copy starts (attempt ${t.attempts}, queued ${Math.round(t.queueMs)} ms, asked in ${Math.round(t.askMs)} ms)`);
    let outcome: { ok: boolean; report?: Record<string, unknown>; error?: string };
    try {
      outcome = { ok: true, report: await copyThroughPages(d.exportUrl, d.importUrl, d.origin, Date.now() + COPY_TIMEOUT_MS, t) };
    } catch (err) {
      outcome = { ok: false, error: err instanceof Error ? err.message : String(err) };
      console.error(`[ORIGIN-COPY] ${pluginId}: copy failed:`, outcome.error);
    }
    note(`[ORIGIN-COPY] ${pluginId}: pages ${outcome.ok ? 'done' : 'failed'} (attempt ${t.attempts}): export ${Math.round(t.exportMs)} ms, import ${Math.round(t.importMs)} ms`);
    t.outcome = outcome.ok ? 'copied' : 'failed';
    try {
      await withDeadline('cartridgeOrigin.finishCopy', IPC_MS, window.mnemo.cartridgeOrigin.finishCopy({ pluginId, ...outcome }));
    } catch (err) {
      // A failed copy needs main's verdict to retry: stop here, as before.
      if (!outcome.ok) throw err;
      // The data IS copied, and the line says so. Main may copy again at the
      // next open: the import never overwrites, so that pass changes nothing.
      console.error(`[ORIGIN-COPY] ${pluginId}: copied, but main did not record it:`, err);
    }
    if (outcome.ok) return;
    // Failed: ask again now. Main answers with a new attempt, or `needed: false`
    // once it has given up.
  }
  console.error(`[ORIGIN-COPY] ${pluginId}: ${MAX_ATTEMPTS} attempts failed, loading the cartridge on its new origin as it is`);
}

/**
 * How a copy page is framed: laid out, one pixel, transparent, unclickable.
 *
 * 🚨 Never `display: none`. Each page is cross-origin to the shell, so
 * Chromium runs it in a renderer process of its own, and a process that holds
 * no rendered frame is demoted to the Windows IDLE priority class (measured
 * 2026-12-03 with `os.getPriority` on the frame's process: 19 for most of the
 * copy when hidden, 0 when laid out). An idle process gets CPU only when no
 * normal one wants it: with a typecheck and a test run going on the machine,
 * Pixel-FX's copy took 32 s on 2026-12-02 for the same 30 blobs Molecule
 * copied in 1.5 s, the disk writes themselves taking 0.6 s.
 */
export const COPY_FRAME_STYLE = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';

/** A frame no one sees, with its message listener set BEFORE it loads. */
function hiddenFrame(src: string): { el: HTMLIFrameElement; next: (type: string, deadline: number) => Promise<Record<string, unknown>>; remove: () => void } {
  const el = document.createElement('iframe');
  el.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  el.setAttribute('aria-hidden', 'true');
  el.tabIndex = -1;
  el.style.cssText = COPY_FRAME_STYLE;
  const inbox: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  const onMessage = (event: MessageEvent) => {
    // Only this frame's own document speaks here.
    if (event.source !== el.contentWindow || !event.data || typeof event.data !== 'object') return;
    inbox.push(event.data as Record<string, unknown>);
    waiters.splice(0).forEach((w) => w());
  };
  window.addEventListener('message', onMessage);
  el.src = src;
  document.body.appendChild(el);
  const next = async (type: string, deadline: number) => {
    for (;;) {
      const i = inbox.findIndex((m) => m['type'] === type);
      const [found] = i >= 0 ? inbox.splice(i, 1) : [];
      if (found) return found;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`TIMEOUT waiting for ${type}`);
      await new Promise<void>((r) => { const t = setTimeout(r, left); waiters.push(() => { clearTimeout(t); r(); }); });
    }
  };
  const remove = () => { window.removeEventListener('message', onMessage); el.remove(); };
  return { el, next, remove };
}

async function copyThroughPages(exportUrl: string, importUrl: string, origin: string, deadline: number, timing: StorageTiming): Promise<Record<string, unknown>> {
  let exportStarted: number | null = performance.now();
  let importStarted: number | null = null;
  const exp = hiddenFrame(exportUrl);
  let imp: ReturnType<typeof hiddenFrame> | null = null;
  try {
    const exported = await exp.next(COPY_MESSAGES.exported, deadline);
    timing.exportMs += performance.now() - exportStarted;
    exportStarted = null;
    if (exported['ok'] !== true) throw new Error(`export: ${String(exported['error'] ?? 'refused')}`);
    importStarted = performance.now();
    imp = hiddenFrame(importUrl);
    await imp.next(COPY_MESSAGES.ready, deadline);
    imp.el.contentWindow?.postMessage({ type: COPY_MESSAGES.importIt, dump: exported['dump'] }, origin);
    const done = await imp.next(COPY_MESSAGES.done, deadline);
    timing.importMs += performance.now() - importStarted;
    importStarted = null;
    if (done['ok'] !== true) throw new Error(`import: ${String(done['error'] ?? 'refused')}`);
    return (done['report'] as Record<string, unknown>) ?? {};
  } finally {
    // A page that timed out still counts: the line must show where the 60 s went.
    if (exportStarted !== null) timing.exportMs += performance.now() - exportStarted;
    if (importStarted !== null) timing.importMs += performance.now() - importStarted;
    exp.remove();
    imp?.remove();
  }
}

/** Test seam: forget the queue between tests. */
export function __resetOriginCopy(): void {
  queue = Promise.resolve();
  inFlight.clear();
}
