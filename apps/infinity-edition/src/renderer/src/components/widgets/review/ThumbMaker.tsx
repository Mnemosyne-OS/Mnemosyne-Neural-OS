// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ThumbMaker — a video's thumbnail, in the Prepare step (doc 244 §9).
 *
 *  - The thumbnail kept: its picture, where it came from, and the file's
 *    folder, copy and drag (YouTube Studio takes a dropped file). Removable.
 *  - What the agent proposed (a picture opened with `thumbnailOf`): one click
 *    uses it, and the agent hears its proposal approved.
 *  - Three ways to make one, the three Tony asked for:
 *    1. the film's picture and its title, drawn here on a canvas, free and
 *       local. The video plays with `crossOrigin`, and `mnemo-media` answers
 *       CORS, so the canvas is not tainted (doc 180 §39);
 *    2. a picture the image route draws, billed per picture: the screen says
 *       so before the click, and the cost after;
 *    3. a request to the agent that made the film, as a comment (and as cockpit
 *       mail when the review knows its session, doc 196 §15.5.1).
 *
 * @module widgets/review/ThumbMaker
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { mediaUrl } from '../explorer/explorerView';
import { ImageChoicePicker, type PickerRow } from '../../shell/assistant/ImageChoicePicker';
import { pickImageChoice, readImageDefault, writeImageDefault, type ImageDefault } from '../../../lib/imageDefault';
import { baseName, EMPTY_KIT_STATE, KIT_STORAGE_KEY, KITS_CHANGED_EVENT, mergePushedKits, parseKits, ridingKit, SHOW_KITS_EVENT, type KitState, type PushedKitRow } from '../studio/brandKit';
import { KIT_FLOAT_ON_KEY } from '../studio/floatBox';
import { KitResolveError, resolveKitRefs } from '../studio/brandKitResolve';
import { pickModelForRefs } from '../studio/refsModel';
import { useKitThumbs } from '../studio/useKitThumbs';
import { pngIfWebp } from './thumbPng';
import { ACCENT_IDS, ACCENTS, drawTemplate, TEMPLATE_IDS, type AccentId, type TemplateId } from './thumbTemplates';
import { usd } from '../films/filmBoardModel';
import { ReviewIcon } from './ReviewIcon';
import { copyFilm, dragFilmOut, openFilmFolder } from './filmActions';
import { cleanFilmName, type FilmVideo, type VideoFormat } from './reviewFilms';
import {
  CALL_MS, formatMoment, HOST_MS, isVideo, langName, withDeadline, type FilmLang, type PanelReview,
} from './reviewPanelModel';
import {
  drawThumb, thumbSize, THUMB_POSITIONS, THUMB_SIZES, THUMB_STYLES, type ThumbText,
} from './thumbDraw';

type T = (key: string, params?: Record<string, string | number>) => string;
type Way = 'frame' | 'generate' | 'agent';
const WAYS: readonly Way[] = ['frame', 'generate', 'agent'];
/** The refusals of `review:thumb` that have their own words. */
const THUMB_ERRORS = new Set(['BAD_IMAGE', 'TOO_BIG', 'OUTSIDE_STAGING', 'MISSING', 'NOT_A_PROPOSAL', 'NOT_A_VERSION', 'WRITE_FAILED']);

/** A blob's bytes; FileReader where `Blob.arrayBuffer` is missing (older engines, test DOMs). */
function bytesOf(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('READ_FAILED'));
    reader.readAsArrayBuffer(blob);
  });
}

/** A model's name without its provider: `google/gemini-3.1-flash-image` becomes `gemini-3.1-flash-image`. */
function shortModel(model: string): string {
  const cut = model.lastIndexOf('/');
  return cut >= 0 ? model.slice(cut + 1) : model;
}

/** One model of the stats (main's `ThumbModelStat`). */
interface ThumbModelStatRow { model: string; kept: number; setAside: number; deleted: number }

/** The aspect the image route draws for a video's shape. */
function aspectOf(format: VideoFormat | null): '16:9' | '9:16' | '1:1' {
  return format === 'portrait' ? '9:16' : format === 'square' ? '1:1' : '16:9';
}

/** A thumbnail idea of the proposals (doc 244 §18): the sentence the generator draws, and what the template takes after. */
export interface ThumbIdeaSeed { prompt: string; words: string; template?: TemplateId; accent?: AccentId; n: number }

/** What the template composer is set to: an idea's words, template and accent, and the generated picture to stand on. */
interface TemplateSeed { words: string; template?: TemplateId; accent?: AccentId; bg?: string; n: number }

/** The film's picture at a chosen moment, the title over it, drawn on a canvas and saved as a PNG. */
function FrameComposer({ head, format, mkey, t, defaultText, busy, onSave, backgrounds, brand, logoPath, wordsSeed, kitNote }: {
  head: PanelReview; format: VideoFormat | null; mkey: string; t: T; defaultText: string; busy: boolean;
  onSave: (bytes: Uint8Array, made: { template: boolean; over: string | null }) => void;
  /** Pictures that may stand behind the words instead of the film's frame: the video's generated thumbnails (doc 244 §17). */
  backgrounds: { file: string; label: string }[];
  /** The wordmark of the brand mark ('' draws none). */
  brand: string;
  /** The brand kit's logo, drawn in its corner; null draws none. */
  logoPath: string | null;
  /** What a thumbnail idea or a fresh generated picture sets on the template (doc 244 §17, §18); `n` makes each ask new. */
  wordsSeed: TemplateSeed | null;
  /** The kit could not be read, or there is none: said under the preview. */
  kitNote: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const film = isVideo(head.file);
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState(0);
  /** A frame is decoded at `at` (or the picture is loaded): the canvas can draw it. */
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState<ThumbText>({ value: defaultText, position: 'bottom', size: 'medium', style: 'white' });
  /** The house template (doc 244 §17), or the classic title over the frame. */
  const [look, setLook] = useState<'classic' | TemplateId>('studio');
  const [accent, setAccent] = useState<AccentId>('amber');
  /** What stands behind the words: the film's frame, or one of the video's generated pictures. */
  const [bgFile, setBgFile] = useState<string>('');
  const bgRef = useRef<HTMLImageElement>(null);
  const [bgReady, setBgReady] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  /** Words the template could not fit at its smallest size: said, never dropped in silence. */
  const [cutWords, setCutWords] = useState<string[]>([]);
  const seedN = wordsSeed?.n;
  useEffect(() => {
    if (!wordsSeed) return;
    if (wordsSeed.words) setText((cur) => ({ ...cur, value: wordsSeed.words }));
    if (wordsSeed.template) setLook(wordsSeed.template);
    if (wordsSeed.accent) setAccent(wordsSeed.accent);
    // A picture just generated stands behind the words at once (doc 244 §18).
    if (wordsSeed.bg) { setBgReady(false); setBgFailed(false); setBgFile(wordsSeed.bg); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedN]);
  // The logo is read once per file: a picture of the brand kit, as a data URL main gives back.
  useEffect(() => {
    setLogo(null);
    setLogoError(null);
    if (!logoPath) return;
    let alive = true;
    void withDeadline(window.mnemo.dialog.readFile(logoPath), CALL_MS).then(async (r) => {
      if (!alive) return;
      if (!r.success || !r.content) { console.warn('[review] the brand logo cannot be read:', r.error); setLogoError(r.error ?? 'UNREADABLE'); return; }
      const img = new Image();
      img.src = r.content;
      await img.decode();
      if (alive) setLogo(img);
    }).catch((err: unknown) => {
      console.warn('[review] the brand logo cannot be drawn:', err);
      if (alive) setLogoError(err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [logoPath]);
  // A public title chosen while the card is open (doc 244 §16.4) replaces the
  // text on the picture, unless the person already typed their own.
  const lastDefault = useRef(defaultText);
  useEffect(() => {
    const was = lastDefault.current;
    lastDefault.current = defaultText;
    setText((cur) => (cur.value === was ? { ...cur, value: defaultText } : cur));
  }, [defaultText]);

  // The hidden video holds a decoder and a read on the file: both go when the card closes.
  useEffect(() => {
    const v = videoRef.current;
    return () => {
      if (!v) return;
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, []);

  // Each new frame (a seek sets `ready` again) and each change of the title draws the picture again.
  useEffect(() => {
    if (!ready) return;
    const v = videoRef.current;
    const img = imgRef.current;
    const src = film
      ? (v && v.videoWidth ? { el: v as CanvasImageSource, w: v.videoWidth, h: v.videoHeight } : null)
      : (img && img.naturalWidth ? { el: img as CanvasImageSource, w: img.naturalWidth, h: img.naturalHeight } : null);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!src || !canvas || !ctx) return;
    const out = thumbSize(format, src.w, src.h);
    canvas.width = out.w;
    canvas.height = out.h;
    const bg = bgRef.current;
    const picked = bgFile && bgReady && bg && bg.naturalWidth ? { el: bg as CanvasImageSource, w: bg.naturalWidth, h: bg.naturalHeight } : null;
    try {
      if (look === 'classic') { drawThumb(ctx, src.el, src.w, src.h, out, text); setCutWords([]); }
      else {
        const drawn = drawTemplate(ctx, {
          // A frame of the film is softened (its own text fights the words); a generated picture is not.
          background: picked ?? { ...src, soft: film },
          logo: logo ? { el: logo, w: logo.naturalWidth, h: logo.naturalHeight } : null,
        }, out, { template: look, words: text.value, accent, brand });
        setCutWords(drawn.cut);
      }
    } catch (err) {
      console.warn('[review] thumbnail not drawn:', err);
      setFailed(true);
    }
  }, [ready, text, format, film, look, accent, bgFile, bgReady, logo, brand]);

  const seek = (s: number) => {
    const v = videoRef.current;
    if (!v) return;
    setReady(false);
    setAt(s);
    v.currentTime = s;
  };
  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.toBlob((blob) => {
        if (!blob) { setFailed(true); return; }
        bytesOf(blob).then((b) => onSave(b, { template: look !== 'classic', over: look !== 'classic' && bgFile ? bgFile : null })).catch((err: unknown) => {
          console.warn('[review] thumbnail bytes not read:', err);
          setFailed(true);
        });
      }, 'image/png');
    } catch (err) {
      // A tainted canvas refuses to give its pixels (SecurityError): said, never a blank file.
      console.warn('[review] thumbnail not exported:', err);
      setFailed(true);
    }
  };
  const setPart = (patch: Partial<ThumbText>) => setText((cur) => ({ ...cur, ...patch }));
  const url = mediaUrl(head.file, mkey);

  return (
    <div className="rv-col">
      {film
        ? (
          <video ref={videoRef} className="rv-thumb-source" src={url} crossOrigin="anonymous" muted playsInline preload="auto"
            onLoadedMetadata={(e) => {
              const d = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0;
              setDuration(d);
              // A tenth in: past the black of the first frames.
              seek(Math.min(d, Math.max(0, d * 0.1)));
            }}
            onSeeked={() => setReady(true)}
            onError={() => setFailed(true)} />
        )
        : <img ref={imgRef} className="rv-thumb-source" src={url} crossOrigin="anonymous" alt="" onLoad={() => setReady(true)} onError={() => setFailed(true)} />}
      <canvas ref={canvasRef} className="rv-thumb-canvas" role="img" aria-label={t('review.thumb.preview')} />
      {failed && <p className="rv-error" role="alert">{t('review.thumb.noFrame')}</p>}
      {film && duration > 0 && (
        <label className="rv-col">
          <span className="lab">{t('review.thumb.pick', { at: formatMoment(at) })}</span>
          <input type="range" min={0} max={duration} step={0.04} value={at} onChange={(e) => seek(Number(e.target.value))} />
        </label>
      )}
      {bgFile && (
        <img key={bgFile} ref={bgRef} className="rv-thumb-source" src={mediaUrl(bgFile, mkey)} crossOrigin="anonymous" alt=""
          onLoad={() => { setBgReady(true); setBgFailed(false); }} onError={() => { setBgReady(false); setBgFailed(true); }} />
      )}
      <div role="group" aria-label={t('review.thumb.look')} className="rv-chips">
        {(['classic', ...TEMPLATE_IDS] as const).map((l) => (
          <button key={l} className={`chip-tile${look === l ? ' chosen' : ''}`} aria-pressed={look === l} onClick={() => setLook(l)}>
            {t(`review.thumb.looks.${l}`)}
          </button>
        ))}
      </div>
      <label className="rv-col">
        <span className="lab">{t(look === 'classic' ? 'review.thumb.text' : 'review.thumb.words')}</span>
        <input value={text.value} maxLength={120} onChange={(e) => setPart({ value: e.target.value })} />
        {look !== 'classic' && <span className="lab">{t('review.thumb.wordsHint')}</span>}
      </label>
      {look !== 'classic' && (
        <div className="rv-row rv-wrap">
          <div role="group" aria-label={t('review.thumb.accent')} className="rv-row rv-accent-swatches">
            {ACCENT_IDS.map((a) => (
              <button key={a} className={`rv-swatch${accent === a ? ' chosen' : ''}`} aria-pressed={accent === a}
                aria-label={t(`review.thumb.accents.${a}`)} title={t(`review.thumb.accents.${a}`)} onClick={() => setAccent(a)}>
                {/* The picture's own colour (thumbTemplates ACCENTS), not the window's theme. */}
                <span className="rv-swatch-dot" style={{ background: ACCENTS[a] }} />
              </button>
            ))}
          </div>
          {backgrounds.length > 0 && (
            <label className="rv-row">
              <span className="lab">{t('review.thumb.background')}</span>
              <select value={bgFile} onChange={(e) => { setBgReady(false); setBgFailed(false); setBgFile(e.target.value); }}>
                <option value="">{t('review.thumb.bgFrame')}</option>
                {backgrounds.map((b) => <option key={b.file} value={b.file}>{b.label}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {bgFailed && <p className="rv-error" role="alert">{t('review.thumb.unreadable')}</p>}
      {look !== 'classic' && cutWords.length > 0 && <p className="rv-error" role="alert">{t('review.thumb.wordsCut', { words: cutWords.join(' ') })}</p>}
      {look !== 'classic' && (logoError ? <p className="lab rv-warn">{t('review.thumb.logoFailed', { error: logoError })}</p> : kitNote && <p className="lab">{kitNote}</p>)}
      {look === 'classic' && <div className="rv-row">
        <div role="group" aria-label={t('review.thumb.position')} className="segmented">
          {THUMB_POSITIONS.map((p) => (
            <button key={p} className={text.position === p ? 'chosen' : ''} aria-pressed={text.position === p} onClick={() => setPart({ position: p })}>
              {t(`review.thumb.pos.${p}`)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t('review.thumb.size')} className="segmented">
          {THUMB_SIZES.map((s) => (
            <button key={s} className={text.size === s ? 'chosen' : ''} aria-pressed={text.size === s} onClick={() => setPart({ size: s })}>
              {t(`review.thumb.sizes.${s}`)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t('review.thumb.style')} className="segmented">
          {THUMB_STYLES.map((s) => (
            <button key={s} className={text.style === s ? 'chosen' : ''} aria-pressed={text.style === s} onClick={() => setPart({ style: s })}>
              {t(`review.thumb.styles.${s}`)}
            </button>
          ))}
        </div>
      </div>}
      <div className="rv-row">
        <span className="rv-grow" />
        <button className="primary" disabled={busy || !ready || failed} onClick={save}>{t('review.thumb.save')}</button>
      </div>
    </div>
  );
}

/**
 * Opens Image Studio on its brand kit panel. The flag is stored first so a
 * studio this click mounts opens with the panel out; one already open hears
 * the event.
 */
function manageKits(): void {
  try {
    window.localStorage.setItem(KIT_FLOAT_ON_KEY, '1');
  } catch (err) {
    console.warn('[review] kit panel flag not stored:', err);
  }
  window.dispatchEvent(new Event('mnemo:open-image-studio'));
  window.dispatchEvent(new Event(SHOW_KITS_EVENT));
}

/** The brand kits of Image Studio; a torn value gives none, said in the console. */
function readKits(): KitState {
  try {
    return parseKits(window.localStorage.getItem(KIT_STORAGE_KEY));
  } catch (err) {
    console.warn('[review] brand kits unreadable:', err);
    return EMPTY_KIT_STATE;
  }
}

/**
 * A picture drawn by the image route from a sentence, billed per picture; kept
 * as the thumbnail at once. `format` is the video's real shape: while it is
 * being read, the paid button waits, so no picture is bought in a shape
 * nobody chose.
 */
function Generator({ format, readingShape, t, lang, defaultPrompt, busy, onGenerated, statsKey, seed }: {
  format: VideoFormat | null; readingShape: boolean; t: T; lang: string; defaultPrompt: string; busy: boolean;
  onGenerated: (path: string, drawn: { model: string; prompt: string; kit: string }, png: Uint8Array | null) => Promise<boolean>;
  /** Changes when the video's thumbnails change: the stats are read again. */
  statsKey: string;
  /** A thumbnail's sentence (and kit) to draw again from, asked by "Reuse the sentence"; `n` makes each ask new. */
  seed: { prompt: string; kit?: string; n: number } | null;
}) {
  const [prompt, setPrompt] = useState(defaultPrompt);
  // A public title chosen while the generator is open (doc 244 §16.4) rewrites
  // the default sentence, never one the person typed or took back.
  const lastPrompt = useRef(defaultPrompt);
  useEffect(() => {
    const was = lastPrompt.current;
    lastPrompt.current = defaultPrompt;
    setPrompt((cur) => (cur === was ? defaultPrompt : cur));
  }, [defaultPrompt]);
  const [drawing, setDrawing] = useState(false);
  const [cost, setCost] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The provider drew another shape than the one asked. */
  const [shapeLost, setShapeLost] = useState(false);
  /** The picture was drawn and paid for, but the kit's pictures did not reach the model. */
  const [kitLost, setKitLost] = useState(false);
  /** A paid picture that could not become the thumbnail: where it is kept. */
  const [keptAt, setKeptAt] = useState<string | null>(null);
  /**
   * Who draws: the doors of Settings › Images (credits, each cloud key,
   * OpenRouter, this machine) and the model on the chosen one, the person's
   * default preselected. Tony, 2026-11-17: the thumbnail drew on whatever
   * door the host picked, with no say in it.
   */
  const [doors, setDoors] = useState<{ at: 'loading' } | { at: 'failed'; error: string } | { at: 'ready'; rows: PickerRow[] }>({ at: 'loading' });
  const [choice, setChoice] = useState<ImageDefault | null>(null);
  /**
   * Which model pleases (Tony, 2026-11-17): per model, the thumbnails it drew
   * that are a video's current one, out of all it drew (set aside and deleted
   * count). Read again whenever this video's thumbnails change.
   */
  const [stats, setStats] = useState<{ at: 'ready'; rows: ThumbModelStatRow[] } | { at: 'failed'; error: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void withDeadline(window.mnemo.review.thumbStats(), HOST_MS).then((r) => {
      if (!alive) return;
      setStats(r.success && r.data ? { at: 'ready', rows: r.data } : { at: 'failed', error: r.error ?? 'UNREADABLE' });
    }).catch((err: unknown) => {
      console.error('[review] thumbnail stats unreadable:', err);
      if (alive) setStats({ at: 'failed', error: err instanceof Error ? err.message : String(err) });
    });
    return () => { alive = false; };
  }, [statsKey]);
  useEffect(() => {
    let alive = true;
    void withDeadline(window.mnemo.theia.imageRoutes(), HOST_MS).then((r) => {
      if (!alive) return;
      if (!r.success || !r.data) { setDoors({ at: 'failed', error: r.error ?? 'UNREADABLE' }); return; }
      setDoors({ at: 'ready', rows: r.data.routes });
      setChoice(pickImageChoice(r.data.routes, readImageDefault()));
    }).catch((err: unknown) => {
      console.error('[review] image doors unreadable:', err);
      if (alive) setDoors({ at: 'failed', error: err instanceof Error ? err.message : String(err) });
    });
    return () => { alive = false; };
  }, []);
  /**
   * The brand pictures shown to the model: a kit of Image Studio (a logo, a
   * palette board), the studio's riding kit preselected. Tony, 2026-11-17:
   * the thumbnail drew without the brand. A kit picture that cannot be read
   * stops the call (brandKitResolve), and a model that takes fewer pictures
   * than the kit holds is said, with the model that can.
   */
  const [stored, setStored] = useState<KitState>(readKits);
  // A kit made or changed in Image Studio while this is open shows at once.
  useEffect(() => {
    const reread = () => setStored(readKits());
    window.addEventListener(KITS_CHANGED_EVENT, reread);
    return () => window.removeEventListener(KITS_CHANGED_EVENT, reread);
  }, []);
  // The kits agents pushed, merged here for the eye only: the studio is the
  // one that saves them (one writer of the stored kits).
  const [pushed, setPushed] = useState<PushedKitRow[]>([]);
  /** The pushed list could not be read: said, never shown as "no kit". */
  const [pushedError, setPushedError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const pull = () => {
      void withDeadline(window.mnemo.theia.pushedKits(), HOST_MS).then((r) => {
        if (!alive) return;
        if (!r.success || !r.data) { setPushedError(r.error ?? 'UNREADABLE'); return; }
        setPushedError(null);
        setPushed(r.data);
      }).catch((err: unknown) => {
        console.error('[review] pushed brand kits unreadable:', err);
        if (alive) setPushedError(err instanceof Error ? err.message : String(err));
      });
    };
    pull();
    const off = window.mnemo.theia.onKitsPushed(pull);
    return () => { alive = false; off(); };
  }, []);
  const kits = useMemo(() => mergePushedKits(stored, pushed), [stored, pushed]);
  const usableKits = kits.kits.filter((k) => k.picks.length > 0);
  const [kitId, setKitId] = useState<string>(() => {
    const riding = ridingKit(kits);
    return riding && riding.picks.length > 0 ? riding.id : '';
  });
  const kit = usableKits.find((k) => k.id === kitId) ?? null;
  // A thumbnail's sentence taken back: in the field, and its kit chosen again when it still exists.
  const seedN = seed?.n;
  useEffect(() => {
    if (!seed) return;
    setPrompt(seed.prompt);
    // A thumbnail taken back names the kit that drew it ('' = none). An idea
    // names none: the kit the person chose stays, so the logo rides (doc 244 §18.8).
    if (seed.kit !== undefined) {
      const named = seed.kit ? usableKits.find((k) => k.name === seed.kit) : undefined;
      setKitId(named?.id ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedN]);
  const tiles = useKitThumbs(kit ? kit.picks : null);
  const model = doors.at === 'ready' && choice
    ? doors.rows.find((r) => r.route === choice.route)?.models.find((m) => m.id === choice.modelId)
    : undefined;
  /** What the sentence says of the kit's pictures when one rides (doc 244 §18.8). */
  const kitLine = kit ? t('review.thumb.kitPrompt', { files: kit.picks.map((p) => p.name).join(', ') }) : '';
  const refsMax = model?.refsMax ?? 0;
  const kitBlocked = kit !== null && kit.picks.length > refsMax;
  const switchTo = kitBlocked && doors.at === 'ready' && choice ? pickModelForRefs(doors.rows, choice.route, kit.picks.length) : null;
  const switchLabel = switchTo && doors.at === 'ready'
    ? doors.rows.find((r) => r.route === switchTo.route)?.models.find((m) => m.id === switchTo.modelId)?.label ?? switchTo.modelId
    : '';
  const go = async () => {
    if (!choice || doors.at !== 'ready' || kitBlocked) return;
    // The door drawn with is the next one preselected, here and in the chat (one default, Settings › Images).
    if (!writeImageDefault(choice)) console.warn('[review] image default not saved');
    setDrawing(true);
    setError(null);
    setCost(null);
    setShapeLost(false);
    setKitLost(false);
    setKeptAt(null);
    try {
      // Read again at each call: a logo replaced in its vault is the one that rides.
      const refs = kit ? await resolveKitRefs(kit.picks, (path) => window.mnemo.stickers.imageData(path)) : [];
      const res = await withDeadline(window.mnemo.theia.generateImage({
        // Pictures sent without a word are read as a mood: the model took the
        // kit's colours and left its logo out. The sentence says what they are.
        prompt: [prompt.trim(), refs.length > 0 ? kitLine : ''].filter(Boolean).join(' '),
        aspectRatio: aspectOf(format), route: choice.route,
        ...(model ? { model: { id: model.id, method: model.method } } : {}),
        ...(refs.length > 0 ? { refs: refs.map((r) => ({ data: r.data, mimeType: r.mimeType })) } : {}),
      }), HOST_MS);
      if (!res.success || !res.data?.path) { setError(res.error ?? 'FAILED'); return; }
      if (typeof res.data.costUsd === 'number') setCost(res.data.costUsd);
      if (res.data.ratioApplied === false) setShapeLost(true);
      // Drawn and paid without the kit: said, as Image Studio says it, never passed as branded.
      if (res.data.refsApplied === false) setKitLost(true);
      // Paid already: when it cannot be set, the screen says where the picture is.
      // A WebP picture becomes a PNG first: YouTube refuses WebP thumbnails.
      let png: Uint8Array | null;
      try {
        png = await pngIfWebp(res.data.path);
      } catch (err) {
        setError(t('review.thumb.notPng', { error: err instanceof Error ? err.message : String(err) }));
        setKeptAt(res.data.path);
        return;
      }
      if (!(await onGenerated(res.data.path, { model: res.data.model ?? '', prompt: prompt.trim(), kit: kit?.name ?? '' }, png))) setKeptAt(res.data.path);
    } catch (err) {
      if (err instanceof KitResolveError) { setError(t('review.thumb.kitUnreadable', { file: baseName(err.filePath) })); return; }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDrawing(false);
    }
  };
  return (
    <div className="rv-col">
      <div className="rv-col" role="group" aria-label={t('review.thumb.kit')}>
        <span className="rv-row">
          <span className="lab rv-grow">{t('review.thumb.kit')}</span>
          <button onClick={manageKits}>{t('review.thumb.kitManage')}</button>
        </span>
        {pushedError && <p className="rv-error" role="alert">{t('review.thumb.kitsUnreadable', { error: pushedError })}</p>}
        {usableKits.length === 0
          ? (!pushedError && <p className="lab">{t('review.thumb.kitEmpty')}</p>)
          : (
            <div className="rv-row rv-kit-choice">
              <button className={`chip-tile${kit === null ? ' chosen' : ''}`} aria-pressed={kit === null} disabled={drawing} onClick={() => setKitId('')}>{t('review.thumb.kitNone')}</button>
              {usableKits.map((k) => (
                <button key={k.id} className={`chip-tile${k.id === kit?.id ? ' chosen' : ''}`} aria-pressed={k.id === kit?.id} disabled={drawing} onClick={() => setKitId(k.id)}
                  title={k.by ? t('review.thumb.kitBy', { by: k.by }) : undefined}>
                  {k.name}{k.by && <span className="lab"> · {k.by}</span>}
                </button>
              ))}
            </div>
          )}
        {tiles.length > 0 && (
          <div className="rv-row rv-kit-tiles">
            {tiles.map((tile) => tile.thumb
              ? <img key={tile.filePath} src={tile.thumb} alt={tile.name} title={tile.name} />
              : <span key={tile.filePath} className="lab rv-warn" role="status">{t('review.thumb.kitMissing', { file: tile.name })}</span>)}
          </div>
        )}
        {kit && kitBlocked && (
          <div className="rv-row">
            <span className="lab rv-warn" role="status">{t('review.thumb.kitTooMany', { max: refsMax, count: kit.picks.length })}</span>
            {switchTo
              ? <button onClick={() => setChoice({ route: switchTo.route as ImageDefault['route'], modelId: switchTo.modelId })}>{t('review.thumb.kitSwitch', { model: switchLabel })}</button>
              : <span className="lab">{t('review.thumb.kitNoModel')}</span>}
          </div>
        )}
      </div>
      <label className="rv-col">
        <span className="lab">{t('review.thumb.promptLabel')}</span>
        <textarea value={prompt} rows={3} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      {/* What the kit adds to the sentence, shown: nothing leaves that the person cannot read. */}
      {kit && !kitBlocked && <p className="lab">{kitLine}</p>}
      {doors.at === 'loading' && <p className="lab" role="status">{t('assistant.image.loading')}</p>}
      {doors.at === 'failed' && <p className="rv-error" role="alert">{t('assistant.image.failed', { error: doors.error })}</p>}
      {doors.at === 'ready' && (choice
        ? <ImageChoicePicker rows={doors.rows} value={choice} onChange={setChoice} t={t} disabled={drawing} />
        : <p className="lab rv-warn" role="status">{t('assistant.image.noDoor')}</p>)}
      {stats?.at === 'failed' && <p className="rv-error" role="alert">{t('review.thumb.statsUnreadable', { error: stats.error })}</p>}
      {stats?.at === 'ready' && stats.rows.length > 0 && (
        <div className="rv-col" role="group" aria-label={t('review.thumb.stats')}>
          <span className="lab">{t('review.thumb.stats')}</span>
          <ul className="rv-thumb-stats">
            {stats.rows.map((row) => (
              <li key={row.model} className="rv-row">
                <span className="rv-grow" title={row.model}>{shortModel(row.model)}</span>
                <span className="lab">{t('review.thumb.statsRow', { kept: row.kept, total: row.kept + row.setAside + row.deleted })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="rv-row">
        {readingShape && <span className="lab" role="status">{t('review.thumb.shapeReading')}</span>}
        {drawing && <span className="lab" role="status">{t('review.thumb.generating')}</span>}
        {cost !== null && !drawing && <span className="lab" role="status">{t('review.thumb.cost', { cost: usd(cost, lang) })}</span>}
        <span className="rv-grow" />
        <button className="primary" disabled={busy || drawing || readingShape || !prompt.trim() || !choice || kitBlocked} onClick={() => void go()}>{t('review.thumb.generate')}</button>
      </div>
      {shapeLost && <p className="lab rv-warn" role="status">{t('review.thumb.ratioIgnored')}</p>}
      {kitLost && <p className="lab rv-warn" role="status">{t('imageStudio.kit.notApplied')}</p>}
      {keptAt && <p className="lab" role="status">{t('review.thumb.keptInGallery', { path: keptAt })}</p>}
      {error && <p className="rv-error" role="alert">{t('review.thumb.genFailed', { error })}</p>}
    </div>
  );
}

/** The request left to the agent: a comment on the last version, and mail when the review knows its session. */
function AskAgent({ head, t, request }: { head: PanelReview; t: T; request: string }) {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mailable = Boolean(head.agent?.session && head.agent.tree);
  const ask = async () => {
    setBusy(true);
    setError(null);
    setSent(null);
    try {
      if (mailable) {
        const res = await withDeadline(window.mnemo.review.wakeAgent({ id: head.id, text: request }));
        if (!res.success || !res.data) setError(res.error ?? 'FAILED');
        else setSent(res.data.mail === 'SENT' ? t('review.thumb.askedMail') : t('review.thumb.asked'));
      } else {
        const res = await withDeadline(window.mnemo.review.answer({ id: head.id, verdict: null, text: request }));
        if (!res.success) setError(res.error ?? 'FAILED');
        else setSent(t('review.thumb.asked'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rv-col">
      <p className="rv-question">{request}</p>
      <div className="rv-row">
        <span className="rv-grow" />
        <button className="primary" disabled={busy} onClick={() => void ask()}>{t('review.thumb.ask')}</button>
      </div>
      {sent && <p className="lab rv-ok" role="status">{sent}</p>}
      {error && <p className="rv-error" role="alert">{t('review.answerFailed', { error })}</p>}
    </div>
  );
}

/** What the thumbnail card needs: the video (its root carries the thumbnail) and the window's media key. */
export interface ThumbMakerProps {
  video: FilmVideo;
  mkey: string | null;
  t: T;
  lang: string;
  /** The root as main rewrote it: the window shows the new thumbnail at once. */
  onReview: (review: PanelReview) => void;
  /** A thumbnail idea from the proposals (doc 244 §18): opens the generator with it; `n` makes each ask new. */
  idea?: ThumbIdeaSeed | null;
}

/**
 * The thumbnail of one video (doc 244 §9): the one kept, the agent's proposals,
 * and the three ways to make one. The paid way says it is billed before the
 * click; main alone writes the file.
 */
export function ThumbMaker({ video, mkey, t, lang, onReview, idea }: ThumbMakerProps) {
  const head = video.head;
  const thumb = video.first.thumb;
  const [way, setWay] = useState<Way>('frame');
  /** A thumbnail's sentence to draw again from (Tony, 2026-11-17): it opens the generator with it. */
  const [seed, setSeed] = useState<{ prompt: string; kit?: string; n: number } | null>(null);
  /** `keepKit`: the sentence comes from an idea, which says nothing of the kit; the one chosen stays. */
  const reuse = (v: { prompt?: string; kit?: string }, keepKit = false) => {
    if (!v.prompt) return;
    setSeed({ prompt: v.prompt, ...(keepKit ? {} : { kit: v.kit ?? '' }), n: Date.now() });
    setWay('generate');
  };
  // An idea from the proposals: the generator with that sentence, nothing paid before « Generate ».
  const ideaN = idea?.n;
  useEffect(() => {
    if (!idea) return;
    reuse({ prompt: idea.prompt }, true);
    setWordsSeed({
      words: idea.words, ...(idea.template ? { template: idea.template } : {}), ...(idea.accent ? { accent: idea.accent } : {}), n: idea.n,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ideaN]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The kept thumbnail's file that could not be shown. */
  const [brokenKept, setBrokenKept] = useState<string | null>(null);
  /**
   * The video's real size, read when its name and the agent say no shape,
   * with the file it was read from: a retake with another file never
   * inherits it, so no paid picture goes out in another video's shape.
   */
  const [measured, setMeasured] = useState<{ file: string; w: number; h: number } | { file: string; failed: true } | null>(null);
  const dims = measured && measured.file === head.file && !('failed' in measured) ? measured : null;
  const dimsFailed = measured !== null && measured.file === head.file && 'failed' in measured;
  // The public title when it is set (doc 244 §16.4), else the review's title cleaned.
  const title = video.first.postTitle ?? cleanFilmName(head.title);
  // The generated pictures of this video, kept or set aside: each may stand behind a template's words (doc 244 §17).
  const backgrounds = [thumb, ...(video.first.thumbs ?? [])]
    .filter((x): x is NonNullable<typeof thumb> => !!x && x.source === 'generated')
    .map((x, i) => ({ file: x.file, label: t('review.thumb.bgGenerated', { n: i + 1 }) }));
  // The brand mark: the same kits the generator offers (Image Studio's and the
  // ones agents pushed), the riding one first, else the first with a picture.
  const [kitsSeen, setKitsSeen] = useState<KitState>(readKits);
  const [pushedSeen, setPushedSeen] = useState<PushedKitRow[]>([]);
  useEffect(() => {
    const reread = () => setKitsSeen(readKits());
    window.addEventListener(KITS_CHANGED_EVENT, reread);
    let alive = true;
    const pull = () => {
      void withDeadline(window.mnemo.theia.pushedKits(), CALL_MS).then((r) => {
        if (alive && r.success && r.data) setPushedSeen(r.data);
        else if (!r.success) console.warn('[review] pushed kits unreadable for the brand mark:', r.error);
      }).catch((err: unknown) => console.warn('[review] pushed kits unreadable for the brand mark:', err));
    };
    pull();
    const off = window.mnemo.theia.onKitsPushed(pull);
    return () => { alive = false; off(); window.removeEventListener(KITS_CHANGED_EVENT, reread); };
  }, []);
  const brandKit = useMemo(() => {
    const merged = mergePushedKits(kitsSeen, pushedSeen);
    const riding = ridingKit(merged);
    return riding && riding.picks.length > 0 ? riding : merged.kits.find((k) => k.picks.length > 0) ?? null;
  }, [kitsSeen, pushedSeen]);
  /** What the last thumbnail idea, then the picture drawn from it, set on the template (doc 244 §17, §18). */
  const [wordsSeed, setWordsSeed] = useState<TemplateSeed | null>(null);
  /** The file of the thumbnail main set last: the picture the template stands on after a generation. */
  const lastSet = useRef<string | null>(null);
  const language = video.lang ? langName(video.lang as FilmLang, lang) : '';
  // The paid picture and the agent's request take the video's own shape, never a default nobody chose.
  const needShape = video.format === null && isVideo(head.file) && Boolean(mkey) && way !== 'frame';
  const readingShape = needShape && dims === null && !dimsFailed;
  const size = thumbSize(video.format, dims?.w ?? 0, dims?.h ?? 0);
  const shape: VideoFormat | null = video.format ?? (dims ? (size.h > size.w ? 'portrait' : size.h === size.w ? 'square' : 'landscape') : null);

  /** Sets the thumbnail through main; true when it was set. */
  const call = async (req: Parameters<typeof window.mnemo.review.thumb>[0]): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await withDeadline(window.mnemo.review.thumb(req));
      if (!res.success || !res.data) {
        const code = res.error ?? 'FAILED';
        setError(t('review.thumb.failed', { error: THUMB_ERRORS.has(code) ? t(`review.thumb.err.${code}`) : code }));
        return false;
      }
      lastSet.current = (res.data as PanelReview).thumb?.file ?? null;
      onReview(res.data as PanelReview);
      setNotice(t('review.thumb.saved'));
      return true;
    } catch (err) {
      setError(t('review.thumb.failed', { error: err instanceof Error ? err.message : String(err) }));
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Declines an agent's proposal: its agent hears it and can send another picture. */
  const decline = async (id: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await withDeadline(window.mnemo.review.answer({ id, verdict: 'reject' }));
      if (!res.success) setError(t('review.answerFailed', { error: res.error ?? 'FAILED' }));
      else setNotice(t('review.thumb.declined'));
    } catch (err) {
      setError(t('review.answerFailed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };
  /** One earlier thumbnail to the system trash. */
  const forget = async (file: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await withDeadline(window.mnemo.review.thumbForget({ id: video.root, file }));
      if (!res.success || !res.data) {
        const code = res.error ?? 'FAILED';
        setError(t('review.thumb.failed', { error: THUMB_ERRORS.has(code) ? t(`review.thumb.err.${code}`) : code }));
        return;
      }
      onReview(res.data as PanelReview);
      setNotice(t('review.thumb.forgotten'));
    } catch (err) {
      setError(t('review.thumb.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };
  const share = async (what: 'folder' | 'copy') => {
    setError(null);
    setNotice(null);
    if (what === 'folder') {
      const res = await openFilmFolder({ id: video.root, thumb: true });
      if (!res.ok) setError(t('review.folder.failed', { error: res.error }));
      return;
    }
    const res = await copyFilm({ id: video.root, thumb: true });
    if (res.ok) setNotice(t(res.data === 'file' ? 'review.thumb.copied' : 'review.share.copiedPath'));
    else setError(t('review.share.failed', { error: res.error }));
  };

  return (
    <section className="hud rv-card rv-thumb-card" aria-label={t('review.thumb.label')}>
      <h4 className="rv-card-title">{t('review.thumb.label')}</h4>
      {thumb && mkey
        ? (
          <figure className="rv-thumb-kept">
            {brokenKept === thumb.file
              ? <p className="rv-error" role="alert">{t('review.thumb.unreadable')}</p>
              : <img src={mediaUrl(thumb.file, mkey)} alt={t('review.thumb.label')} onError={() => setBrokenKept(thumb.file)} />}
            <figcaption className="rv-row">
              <span className="lab rv-grow">
                {t(`review.thumb.source.${thumb.source}`)}{thumb.width ? ` · ${thumb.width} × ${thumb.height}` : ''}
                {thumb.model && <span className="rv-model-badge" title={thumb.model}>{shortModel(thumb.model)}</span>}
              </span>
              {thumb.prompt && (
                <button className="rv-icon" onClick={() => reuse(thumb)} aria-label={t('review.thumb.reuse')} title={`${t('review.thumb.reuse')}\n${thumb.prompt}`}>
                  <ReviewIcon name="pencil" />
                </button>
              )}
              <button className="rv-icon" onClick={() => void share('folder')} aria-label={t('review.folder.hint')} title={t('review.folder.hint')}><ReviewIcon name="folder" /></button>
              <button className="rv-icon" onClick={() => void share('copy')} aria-label={t('review.thumb.copy')} title={t('review.thumb.copy')}><ReviewIcon name="copy" /></button>
              <span className="rv-icon rv-drag-out" role="img" draggable aria-label={t('review.thumb.drag')} title={t('review.thumb.drag')}
                onDragStart={(e) => dragFilmOut(e, { id: video.root, thumb: true }, (code) => setError(t('review.share.failed', { error: code })))}>
                <ReviewIcon name="drag" />
              </span>
              <button className="rv-icon" disabled={busy} onClick={() => void call({ id: video.root, clear: true })}
                aria-label={t('review.thumb.remove')} title={t('review.thumb.remove')}><ReviewIcon name="close" /></button>
            </figcaption>
          </figure>
        )
        : <p className="lab">{t('review.thumb.none')}</p>}

      {/* The thumbnails this one replaced, newest first: one click takes one back (Tony, 2026-11-17). */}
      {(video.first.thumbs?.length ?? 0) > 0 && mkey && (
        <div className="rv-col" role="group" aria-label={t('review.thumb.versions')}>
          <span className="lab">{t('review.thumb.versions')}</span>
          <div className="rv-row rv-thumb-versions">
            {(video.first.thumbs ?? []).map((v) => {
              const label = t('review.thumb.takeBack', { source: t(`review.thumb.source.${v.source}`) });
              return (
                <span key={v.file} className="rv-thumb-version">
                  <button disabled={busy} aria-label={label} title={label}
                    onClick={() => void call({ id: video.root, fromVersion: v.file })}>
                    <img src={mediaUrl(v.file, mkey)} alt="" />
                  </button>
                  {v.model && <span className="rv-model-badge" title={v.model}>{shortModel(v.model)}</span>}
                  {v.prompt && (
                    <button className="rv-icon rv-version-reuse" disabled={busy} aria-label={t('review.thumb.reuse')} title={`${t('review.thumb.reuse')}\n${v.prompt}`}
                      onClick={() => reuse(v)}>
                      <ReviewIcon name="pencil" />
                    </button>
                  )}
                  <button className="rv-icon rv-version-forget" disabled={busy} aria-label={t('review.thumb.forget')} title={t('review.thumb.forget')}
                    onClick={() => void forget(v.file)}>
                    <ReviewIcon name="trash" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {video.proposals.length > 0 && mkey && (
        <div className="rv-col" role="group" aria-label={t('review.thumb.proposals')}>
          <span className="lab">{t('review.thumb.proposals')}</span>
          <div className="rv-thumb-proposals">
            {video.proposals.map((p) => (
              <figure key={p.id} className="rv-thumb-kept">
                <img src={mediaUrl(p.file, mkey)} alt={p.title} />
                <figcaption className="rv-row">
                  <span className="lab rv-grow">V{p.version} · {t(`review.state.${p.state}`)}</span>
                  {p.state === 'waiting' && (
                    <button disabled={busy} onClick={() => void decline(p.id)}>{t('review.thumb.decline')}</button>
                  )}
                  <button disabled={busy} onClick={() => void call({ id: video.root, fromReview: p.id })}>{t('review.thumb.use')}</button>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      <div role="group" aria-label={t('review.thumb.ways')} className="rv-chips">
        {WAYS.map((w) => (
          <button key={w} className={`chip-tile${way === w ? ' chosen' : ''}`} aria-pressed={way === w} onClick={() => setWay(w)}>
            {t(`review.thumb.way.${w}`)}
          </button>
        ))}
      </div>
      {!mkey && <p className="lab">{t('review.noPlayer')}</p>}
      {/* Read once, then gone: only the size of the frames is wanted. */}
      {readingShape && mkey && (
        <video key={head.file} hidden preload="metadata" src={mediaUrl(head.file, mkey)}
          onLoadedMetadata={(e) => setMeasured({ file: head.file, w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
          onError={() => setMeasured({ file: head.file, failed: true })} />
      )}
      {way === 'frame' && mkey && (
        <FrameComposer key={head.id} head={head} format={video.format} mkey={mkey} t={t} defaultText={title} busy={busy}
          onSave={(bytes, made) => void call({ id: video.root, bytes, ...(made.template ? { template: true as const } : {}), ...(made.over ? { over: made.over } : {}) })}
          backgrounds={backgrounds} brand={brandKit?.name ?? ''} logoPath={brandKit?.picks[0]?.filePath ?? null}
          wordsSeed={wordsSeed} kitNote={brandKit ? null : t('review.thumb.noKit')} />
      )}
      {way === 'generate' && (
        <Generator key={head.id} format={shape} readingShape={readingShape} t={t} lang={lang} busy={busy}
          defaultPrompt={language ? t('review.thumb.prompt', { title, language }) : t('review.thumb.promptNoLang', { title })}
          statsKey={`${thumb?.file ?? ''}|${(video.first.thumbs ?? []).map((v) => v.file).join('|')}`}
          seed={seed}
          onGenerated={async (path, drawn, png) => {
            const set = await call({
              id: video.root, generated: path, ...(png ? { png } : {}),
              ...(drawn.model ? { model: drawn.model } : {}), ...(drawn.prompt ? { prompt: drawn.prompt } : {}), ...(drawn.kit ? { kit: drawn.kit } : {}),
            });
            // The picture model wrote the words: what it drew IS the thumbnail
            // (doc 244 §18.4). It is also offered behind a house template, the
            // idea's words ready there, for whoever wants the words redrawn.
            const file = lastSet.current;
            if (set && file) setWordsSeed((cur) => ({ ...(cur ?? { words: '' }), bg: file, n: Date.now() }));
            return set;
          }} />
      )}
      {way === 'agent' && !readingShape && (
        <AskAgent key={head.id} head={head} t={t}
          request={language
            ? t('review.thumb.askText', { size: `${size.w} × ${size.h}`, language, id: head.id })
            : t('review.thumb.askTextNoLang', { size: `${size.w} × ${size.h}`, id: head.id })} />
      )}
      {way === 'agent' && readingShape && <p className="lab" role="status">{t('review.thumb.shapeReading')}</p>}
      {notice && <p className="lab rv-ok" role="status">{notice}</p>}
      {error && <p className="rv-error" role="alert">{error}</p>}
    </section>
  );
}
