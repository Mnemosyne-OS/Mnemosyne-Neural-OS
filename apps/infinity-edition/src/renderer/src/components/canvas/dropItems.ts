// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dropItems — what a paste or a drop is actually carrying.
 *
 * Lifted out of `CanvasCapture.tsx` when the link chips' icon field needed the
 * same reading (doc 119 §11). Moved, not copied: this is the one place that
 * knows a drop can be FILES or, failing that, dragged http(s) URLs, and two
 * copies of that rule drift into two surfaces accepting different gestures —
 * which is exactly the bug that sent it here (the icon field asked for a file
 * PATH, which an image dragged out of a web page does not have).
 *
 * 🚨 BYTES, never a path. `File.path` exists in Electron 31 and is gone in 32,
 * it is empty for anything that was never on disk (a pasted screenshot, an
 * image dragged from a page), and main can write the file perfectly well from
 * the bytes. Nothing in this module touches a filesystem path.
 *
 * Lives in a `.ts` so `CanvasCapture.tsx` keeps exporting only a component
 * (Fast Refresh, [[fast-refresh-mixed-exports]]).
 */

/** One thing to capture: its bytes, or the URL main should fetch them from. */
export interface CaptureItem {
  bytesBase64?: string;
  url?: string;
  suggestedName?: string;
  mime?: string;
  /** The page said <img>; the real MIME arrives with the bytes (doc 87 §7.7). */
  hint?: 'image';
}

export interface Collected {
  items: CaptureItem[];
  /** What the cap left behind — COUNTED, so the caller can say so. */
  dropped: number;
  /**
   * Files whose bytes could not be read (a File a web page promised and never
   * materialised, a blob whose source went away) — COUNTED, never fatal to
   * the gesture. Verifier pass 2026-09-26: one such file in a drop of three
   * rejected the whole `Promise.all`, and the two readable files vanished
   * with only a console line to say so.
   */
  unreadable: number;
  /** Why each unreadable file was left out — a caller with ONE file to show
   *  (the link icon field) says the reason rather than « nothing came ». */
  unreadableReasons: string[];
}

/**
 * Read several Files at once, keeping what can be read and counting what
 * cannot. Every reader settles on its own (see readFileToItem); this only
 * decides that one failure is one failure, not the gesture's.
 */
export const readFilesToItems = async (files: File[], max: number): Promise<Collected> => {
  const settled = await Promise.allSettled(files.slice(0, max).map(f => readFileToItem(f)));
  const items: CaptureItem[] = [];
  const unreadableReasons: string[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') items.push(s.value);
    else {
      const why = s.reason instanceof Error ? s.reason.message : String(s.reason);
      unreadableReasons.push(why);
      console.warn('[dropItems] file skipped:', why);
    }
  }
  return { items, dropped: Math.max(0, files.length - max), unreadable: unreadableReasons.length, unreadableReasons };
};

/**
 * How long a byte read is given before it is called a failure.
 *
 * 🚨 THIS WAS THE ONE UNCAPPED AWAIT ON THE WHOLE DROP PATH (field 2026-09-15,
 * third report: the icon field sat on "saving the image" and never came back).
 * Reading a file the OS already holds is instantaneous. But a drag out of a web
 * page can hand over a File whose bytes Chromium never materialises — a promised
 * file, a cross-origin image, a blob whose source went away — and that reader
 * fires NEITHER `load` NOR `error`. Every caller that put a deadline on its IPC
 * had already lost: the promise that never settled was this one, upstream of the
 * call they were guarding.
 */
const READ_TIMEOUT_MS = 10_000;

/**
 * Read a File's bytes — renderer-side on purpose: no path APIs involved, so
 * pasted screenshots, dropped OS files and images dragged out of a browser all
 * ride the same shape.
 *
 * It always settles: bytes, or a reason.
 *
 * 🪤 The deadline arrives in an OPTIONS OBJECT, never as a second positional
 * argument. `.map(readFileToItem)` hands its callback the INDEX second, so a
 * plain `timeoutMs` parameter silently gave the first file of every drop a 0 ms
 * deadline — every drop in the app then timed out instantly, at both call sites
 * at once. A shape that cannot be got wrong beats two corrected call sites.
 */
export const readFileToItem = (
  file: File,
  opts: { timeoutMs?: number } = {},
): Promise<CaptureItem> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const finish = (act: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      act();
    };
    const timer = setTimeout(() => {
      finish(() => {
        // Abort as well as reject: otherwise the read stays alive behind a
        // promise nobody is waiting on any more.
        try { reader.abort(); } catch { /* the read is already over */ }
        reject(new Error(`read timed out: ${file.name || 'file'}`));
      });
    }, opts.timeoutMs ?? READ_TIMEOUT_MS);

    reader.onerror = () => finish(() => reject(new Error(`unreadable: ${file.name || 'file'}`)));
    reader.onload = () => finish(() => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve({
        bytesBase64: comma >= 0 ? result.slice(comma + 1) : result,
        suggestedName: file.name || 'capture.png',
        mime: file.type || undefined,
      });
    });

    try {
      reader.readAsDataURL(file);
    } catch (err) {
      // A File whose backing blob is already gone throws right here, before any
      // event can fire.
      finish(() => reject(err instanceof Error ? err : new Error(String(err))));
    }
  });

/**
 * Items out of a DataTransfer: files first; else dragged http(s) URLs.
 *
 * The two halves are not interchangeable and the order matters: a drag out of a
 * web page often carries BOTH a synthesized file and the source URL, and the
 * file is the better answer (no second fetch, no referrer, no 403 on a hotlink).
 * When Chromium hands no file at all — the common case — the URL is all there
 * is, and refusing it is what made this gesture "work once and then not".
 *
 * The overflow is COUNTED, never sliced off in silence.
 */
export const collectFromDataTransfer = async (dt: DataTransfer, max: number): Promise<Collected> => {
  const files = Array.from(dt.files ?? []);
  if (files.length > 0) return readFilesToItems(files, max);
  const text = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
  const urls = text.split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => /^https?:\/\//i.test(l));
  return {
    items: urls.slice(0, max).map(url => ({ url })),
    dropped: Math.max(0, urls.length - max),
    unreadable: 0,
    unreadableReasons: [],
  };
};

/** The extension a name (or a URL path) claims — query and hash stripped. */
export const extOfName = (n?: string): string | null => {
  if (!n) return null;
  const m = /\.[a-z0-9]{1,8}$/i.exec(n.trim());
  return m ? m[0].toLowerCase() : null;
};

/** The extension an ITEM claims — from its name, else from its URL's path. */
export const itemExt = (it: CaptureItem): string | null =>
  extOfName(it.suggestedName) ?? extOfName(it.url?.split(/[?#]/)[0]);
