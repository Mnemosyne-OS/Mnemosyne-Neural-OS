// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkIconField — "give this shortcut a picture", by any of the three routes a
 * picture reaches this app: drop one, browse for one, or take one that is
 * ALREADY on the board.
 *
 * 🚨 THE DROP IS HANDLED NATIVELY (`useGalleryDropZone`), never with React's
 * `onDrop`. The canvas root attaches its own `addEventListener('drop', …)` on
 * the plane, and React's delegated dispatch runs LATER — a plain `onDrop` here
 * would simply never fire, with no error to show for it (doc 96 §10.1).
 *
 * 🚨 BYTES OR A URL, never a file PATH (field, first report). An image dragged
 * out of a web page was never on this disk: Chromium synthesizes a file for it
 * only sometimes, and that file has no path either. It goes to
 * `capture.toStickers`, the door that already turns bytes or a URL into a real
 * file, and answers with its path.
 *
 * 🚨 THE ZONE CLAIMS EVERY DROP, and always says something (field, second
 * report: « marche pas », with nothing on screen to report). A payload the app
 * cannot name used to be refused by the zone itself, so `onDrop` never ran and
 * NOTHING appeared — indistinguishable from a dead control. Now the refusal is
 * a sentence.
 *
 * 🚨 AND THE BOARD IS A SOURCE. « c'est pareil que envoyer une image sur le
 * canvas » — so an image already pinned to the plane can be picked here in one
 * click, with no drag at all. That route needs nothing from the OS, nothing from
 * the network, and it is the one that works when a drag does not.
 *
 * 🎭 Refusals are sentences, and they differ because the next steps do: nothing
 * usable in the drop / provably not an image / the write failed (carrying main's
 * own reason) / an icon that was chosen but cannot be READ.
 */
import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { ImagePlus, X, ImageOff, Loader2, Scissors, Undo2, LayoutGrid } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useGalleryDropZone } from '../../widgets/galleryDropZone';
import FileDropZone from '../../ui/FileDropZone';
import { collectFromDataTransfer, itemExt, type CaptureItem } from '../dropItems';
import { useLinkIcon, useLinkThumb } from './linkIcon';
import { isLinkIconFile, LINK_ICON_EXTENSIONS } from './linkOrnamentModel';
import { useOrnaments } from './useOrnaments';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** Extensions without their dot — what `dialog.selectFile` filters want. */
const PICKER_EXTENSIONS = LINK_ICON_EXTENSIONS.map(e => e.replace('.', ''));

/** One badge, so one item is read out of the drop. */
const MAX_DROP_ITEMS = 1;

/** How many board images the strip shows. The rest is COUNTED, never hidden. */
const BOARD_STRIP_MAX = 12;

/** Renderer-side safety net over the IPC round-trip (rule 9). */
const SAVE_IPC_TIMEOUT_MS = 30_000;

/**
 * The matte pays a one-time engine preparation (pip + a model) before the cut
 * itself, with progress on the activity bus — a 15 s race would kill a healthy
 * first run. Same ceiling as ImageOrnament's.
 */
const MATTE_IPC_TIMEOUT_MS = 10 * 60_000;

/** Still rasters only — mirrors the handler's allowlist, so the button can be
 *  absent with a reason rather than fail on a vector or an animation. */
const MATTE_ELIGIBLE_RE = /\.(png|jpe?g|webp|bmp)$/i;

/**
 * Whether we can say, from the name and the MIME alone, that this is not an
 * image we could draw.
 *
 * 🎭 It only refuses what it can PROVE wrong. A URL with no extension, or a
 * file whose type the runtime did not fill in, is an UNKNOWN and goes through —
 * main reads the bytes and is the authority on what they are. Guessing "not an
 * image" from a missing extension would refuse most image URLs on the web.
 */
function looksWrong(item: CaptureItem): boolean {
  if (item.hint === 'image') return false;
  if (item.mime) return !item.mime.startsWith('image/');
  const ext = itemExt(item);
  return ext !== null && !isLinkIconFile(ext);
}

/** One cell of the board strip — its own component so each can read its thumb. */
function BoardCell({ path, onPick, label }: {
  path: string; onPick: () => void; label: string;
}) {
  const thumb = useLinkThumb(path);
  return (
    <button
      type="button"
      onClick={onPick}
      title={path}
      aria-label={label}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 34, height: 34, padding: 0, borderRadius: 7, flexShrink: 0,
        overflow: 'hidden', cursor: 'pointer',
        color: 'var(--text-muted)', background: 'transparent',
        border: '1px solid var(--border-subtle)',
      }}
    >
      {thumb.kind === 'ok'
        ? <img src={thumb.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : thumb.kind === 'error'
          ? <ImageOff size={13} strokeWidth={1.8} />
          : <Loader2 className="mnemo-spin" size={13} strokeWidth={1.8} />}
    </button>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Busy = null | 'read' | 'save' | 'matte';
type IconChange = (next: { path: string | null; origPath?: string | null }) => void;

/** What the drop, the picker and the cut read and write. */
interface WorkDeps {
  t: Translate;
  aliveRef: { current: boolean };
  setError: (v: string | null) => void;
  setBusy: (v: Busy) => void;
  onChange: IconChange;
}

/** Reads the drop, then writes its picture to disk; each stage is named on the line. */
function runDrop(dt: DataTransfer, d: WorkDeps): void {
  const { t, aliveRef, setError, setBusy, onChange } = d;
  setError(null);
  // 🚨 TWO STAGES, NAMED. Reading the bytes out of the drop and writing them
  // to disk fail for unrelated reasons, and the line said "saving" for both —
  // so a read that never returned was reported as a save that never returned,
  // and every fix went to the wrong half.
  setBusy('read');
  void (async () => {
    try {
      const { items, unreadableReasons } = await collectFromDataTransfer(dt, MAX_DROP_ITEMS);
      const item = items[0];
      // A file the reader could not open (timed out, gone) is a FAILURE
      // with its reason — the shared collector now keeps the gesture alive
      // past one such file, so the reason arrives here instead of a throw.
      if (!item && unreadableReasons[0]) throw new Error(unreadableReasons[0]);
      // A drag of plain text, of a file the OS described to nobody, of an
      // in-app payload — anything with neither bytes nor a URL lands here, and
      // it SAYS so rather than doing nothing.
      if (!item) { setError('appearance.linkIconDropEmpty'); return; }
      if (looksWrong(item)) { setError('appearance.linkIconNotImage'); return; }

      if (aliveRef.current) setBusy('save');
      // The shared ceiling clears its timer on the answer; the hand-rolled race
      // left a 30 s timer armed after every save (verifier pass, 2026-09-25).
      const res = await withIpcTimeout(
        window.mnemo.capture.toStickers({ items: [{ ...item, hint: 'image' }] }),
        'IPC_TIMEOUT', SAVE_IPC_TIMEOUT_MS,
      );
      if (!aliveRef.current) return;

      const saved = res?.data?.saved?.[0]?.path;
      // A new picture is a new history: whatever cut was remembered belonged
      // to the file that just went away.
      if (saved) { onChange({ path: saved, origPath: null }); return; }
      // 🎭 main's own reason rides along when it gave one: "that file is not
      // an image" and "the disk is full" are not the same next step.
      const why = res?.data?.failed?.[0]?.error ?? res?.error;
      setError(why ? `${t('appearance.linkIconSaveFailed')} (${why})` : 'appearance.linkIconSaveFailed');
    } catch (err) {
      if (!aliveRef.current) return;
      console.error('[LinkIconField] could not save the dropped icon:', err);
      const why = err instanceof Error ? err.message : String(err);
      setError(`${t('appearance.linkIconSaveFailed')} (${why})`);
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  })();
}

/** Opens the OS picker, latched: a second press while it is up asks nothing. */
function runBrowse(pickingRef: { current: boolean }, d: Omit<WorkDeps, 'setBusy'>): void {
  const { t, aliveRef, setError, onChange } = d;
  if (pickingRef.current) return;
  pickingRef.current = true;
  void window.mnemo.dialog.selectFile([{ name: t('appearance.linkIconFilter'), extensions: PICKER_EXTENSIONS }])
    .then(path => {
      if (!aliveRef.current || !path) return;
      setError(null);
      onChange({ path, origPath: null });
    })
    .catch((err: unknown) => {
      console.error('[LinkIconField] file picker failed:', err);
      if (aliveRef.current) setError('appearance.linkIconPickFailed');
    })
    .finally(() => { pickingRef.current = false; });
}

/** Cuts the background out of the icon, remembering the file it showed before. */
function runCut(value: string | null, origValue: string | null | undefined, d: WorkDeps): void {
  const { t, aliveRef, setError, setBusy, onChange } = d;
  if (!value) return;
  setError(null);
  setBusy('matte');
  // Same ceiling: a cut that answers in 2 s no longer leaves a 10 min timer.
  void withIpcTimeout(window.mnemo.theia.removeBackground(value), 'IPC_TIMEOUT', MATTE_IPC_TIMEOUT_MS)
    .then(res => {
      if (!aliveRef.current) return;
      const cut = res?.data?.path;
      // 🚨 origPath never CHAINS onto a cut: a second pass keeps the FIRST
      // original, so "put the background back" always reaches the real file.
      if (cut) { onChange({ path: cut, origPath: origValue ?? value }); return; }
      setError(res?.error
        ? `${t('appearance.linkIconCutFailed')} (${res.error})`
        : 'appearance.linkIconCutFailed');
    })
    .catch((err: unknown) => {
      console.error('[LinkIconField] background removal failed:', err);
      if (!aliveRef.current) return;
      const why = err instanceof Error ? err.message : String(err);
      setError(`${t('appearance.linkIconCutFailed')} (${why})`);
    })
    .finally(() => { if (aliveRef.current) setBusy(null); });
}

/** The zone's one line: the work in flight with its count, else what a press does. */
function zoneLine(busy: Busy, busySec: number, icon: { kind: string }, value: string | null, t: Translate): string {
  const stage = busy === 'read'
    ? t('appearance.linkIconReading')
    : busy === 'save'
      ? t('appearance.linkIconWorking')
      : busy === 'matte'
        ? t('appearance.linkIconCutting')
        : null;
  return stage !== null
    ? (busySec >= 2 ? `${stage} ${busySec}s` : stage)
    : icon.kind === 'error'
      ? t('appearance.linkIconUnreadable')
      : t(value ? 'appearance.linkIconChange' : 'appearance.linkIconDrop');
}

/** The zone's picture: the icon, its loading, its failure, or the offer. */
function zoneIcon(icon: ReturnType<typeof useLinkIcon>): React.JSX.Element {
  return (
    icon.kind === 'ok'
      ? <img src={icon.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      : icon.kind === 'loading' ? <Loader2 className="mnemo-spin" size={14} strokeWidth={1.8} />
      : icon.kind === 'error' ? <ImageOff size={14} strokeWidth={1.8} />
      : <ImagePlus size={14} strokeWidth={1.8} />
  );
}

/** Everything the buttons and the strip read. */
interface FieldView {
  t: Translate;
  boardImages: string[];
  showBoard: boolean;
  setShowBoard: React.Dispatch<React.SetStateAction<boolean>>;
  canCut: boolean;
  origValue: string | null | undefined;
  value: string | null;
  busy: Busy;
  cutBackground: () => void;
  setError: (v: string | null) => void;
  onChange: IconChange;
  smallButton: React.CSSProperties;
}

/** The board, cut, restore and remove buttons beside the zone. */
function sideButtons(view: FieldView): React.JSX.Element {
  const { t, boardImages, showBoard, setShowBoard, canCut, origValue, value, busy, cutBackground, setError, onChange, smallButton } = view;
  return (
    <>
      {/* The route that needs neither the OS nor the network. Absent when the
          board has no image — an empty grid is not an offer. */}
      {boardImages.length > 0 && (
        <button
          type="button"
          onClick={() => setShowBoard(v => !v)}
          aria-pressed={showBoard}
          title={t('appearance.linkIconFromBoard')}
          aria-label={t('appearance.linkIconFromBoard')}
          style={{
            ...smallButton,
            color: showBoard ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
          }}
        >
          <LayoutGrid size={14} strokeWidth={1.8} />
        </button>
      )}

      {canCut && !origValue && (
        <button
          type="button"
          onClick={cutBackground}
          disabled={busy !== null}
          title={t('appearance.linkIconCut')}
          aria-label={t('appearance.linkIconCut')}
          style={{ ...smallButton, opacity: busy ? 0.45 : 1 }}
        >
          <Scissors size={14} strokeWidth={1.8} />
        </button>
      )}

      {/* The way back. A cut is never a one-way door. */}
      {origValue && (
        <button
          type="button"
          onClick={() => { setError(null); onChange({ path: origValue, origPath: null }); }}
          disabled={busy !== null}
          title={t('appearance.linkIconRestore')}
          aria-label={t('appearance.linkIconRestore')}
          style={{ ...smallButton, opacity: busy ? 0.45 : 1 }}
        >
          <Undo2 size={14} strokeWidth={1.8} />
        </button>
      )}

      {/* Clearing is a REMOVAL, and it says so — the monogram that comes back
          is a complete answer, not the absence of one. */}
      {value && (
        <button
          type="button"
          onClick={() => { setError(null); onChange({ path: null, origPath: null }); }}
          title={t('appearance.linkIconRemove')}
          aria-label={t('appearance.linkIconRemove')}
          style={smallButton}
        >
          <X size={14} strokeWidth={1.8} />
        </button>
      )}
    </>
  );
}

/** The images already on the board, one click each; what does not fit is counted. */
function boardStrip(view: FieldView): React.JSX.Element {
  const { t, boardImages, setShowBoard, setError, onChange } = view;
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {boardImages.slice(0, BOARD_STRIP_MAX).map(p => (
          <BoardCell
            key={p}
            path={p}
            label={t('appearance.linkIconFromBoard')}
            onPick={() => { setError(null); setShowBoard(false); onChange({ path: p, origPath: null }); }}
          />
        ))}
      </div>
      {/* 🎭 What the strip is not showing is COUNTED, never silently cut. */}
      {boardImages.length > BOARD_STRIP_MAX && (
        <div style={{ marginTop: 5, fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t('appearance.linkIconBoardMore', { n: String(boardImages.length - BOARD_STRIP_MAX) })}
        </div>
      )}
    </div>
  );
}

export default function LinkIconField({ value, origValue, onChange }: {
  value: string | null;
  /** What the icon showed before a cut, when there was one. */
  origValue?: string | null;
  onChange: (next: { path: string | null; origPath?: string | null }) => void;
}) {
  const { t } = useI18n();
  const { prefs } = useOrnaments();
  const [zone, setZone] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'read' | 'save' | 'matte'>(null);
  const [busySec, setBusySec] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  const icon = useLinkIcon(value);

  // A write can still be in flight when the dialog closes; its state write must
  // not land on a dead component.
  //
  // 🪤 IT IS RE-ARMED ON EVERY RUN OF THE EFFECT, not only initialised at the
  // first one. A cleanup runs without the component going away — React hides and
  // reveals a suspended subtree by tearing its effects down and building them
  // back — and a ref left at `false` makes every later result be discarded in
  // silence: the spinner never clears, and the zone stays disabled behind it.
  // This is the shape every other alive-ref in the shell uses.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  /**
   * Seconds spent on the work in flight.
   *
   * 🎭 A spinner and a CLOCK are two different claims: the first says "working",
   * only the second proves it. A slow download and a dead control look the same
   * until something on screen moves, and that is the whole reason this drop was
   * reported three times as « blocage ». The clock runs only while something is
   * counting (rule 13).
   */
  useEffect(() => {
    if (busy === null) { setBusySec(0); return; }
    const started = Date.now();
    const id = setInterval(() => { setBusySec(Math.floor((Date.now() - started) / 1000)); }, 1000);
    return () => clearInterval(id);
  }, [busy]);

  /** Every image already pinned to the plane, newest last, de-duplicated. */
  const boardImages = useMemo(() => {
    const paths = [...prefs.stickers, ...prefs.photos].map(i => i.path);
    return [...new Set(paths)];
  }, [prefs.stickers, prefs.photos]);

  const onDrop = useCallback((dt: DataTransfer) => {
    runDrop(dt, { t, aliveRef, setError, setBusy, onChange });
  }, [onChange, t]);

  const dragOver = useGalleryDropZone(zone, { enabled: busy === null, onDrop, claimAll: true });

  /**
   * The OS picker.
   *
   * ⛔ No deadline on this one, deliberately: it is open for exactly as long as
   * the human is choosing, and a timer would cancel someone who was reading
   * their own folder. What it does need is a latch — the whole zone is the
   * button, and a second press while the dialog is up asks the OS for a second
   * dialog whose answer overwrites the first.
   */
  const pickingRef = useRef(false);
  const browse = useCallback(() => {
    runBrowse(pickingRef, { t, aliveRef, setError, onChange });
  }, [t, onChange]);

  /** Cut the background out of the icon, remembering the file it showed before. */
  const cutBackground = useCallback(() => {
    runCut(value, origValue, { t, aliveRef, setError, setBusy, onChange });
  }, [value, origValue, onChange, t]);

  // Only a still raster can be matted; a vector or an animation is not eligible,
  // and the button is simply absent rather than failing when pressed.
  const canCut = !!value && MATTE_ELIGIBLE_RE.test(value);

  /**
   * The zone's one line. `busy` wins: work in flight is the most recent thing
   * that happened, and a stale "drop an image" under a spinner reads as nothing
   * happening at all.
   *
   * Past two seconds the line carries the count, so slow and stuck stop looking
   * alike. No key for it: a number after the sentence reads the same in seven
   * languages, and inventing seven translations of "4s" would be the pretence.
   */
  const line = zoneLine(busy, busySec, icon, value, t);

  const smallButton: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    width: 30, height: 30, borderRadius: 8, flexShrink: 0, cursor: 'pointer',
    color: 'var(--text-secondary)', background: 'transparent',
    border: '1px solid var(--border-subtle)',
  };

  const view: FieldView = {
    t, boardImages, showBoard, setShowBoard, canCut, origValue, value, busy, cutBackground, setError, onChange, smallButton,
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <FileDropZone
          variant="inline"
          grow
          over={dragOver}
          zoneRef={setZone}
          onActivate={browse}
          ariaLabel={line}
          busyLabel={busy ? line : null}
          icon={zoneIcon(icon)}
          title={line}
        />

        {sideButtons(view)}
      </div>

      {showBoard && boardStrip(view)}

      {error && (
        <div role="alert" style={{ marginTop: 6, fontSize: 11, color: 'var(--accent-danger)' }}>
          {/* An i18n key, or a sentence that already carries main's raw reason. */}
          {error.startsWith('appearance.') ? t(error) : error}
        </div>
      )}
    </div>
  );
}
