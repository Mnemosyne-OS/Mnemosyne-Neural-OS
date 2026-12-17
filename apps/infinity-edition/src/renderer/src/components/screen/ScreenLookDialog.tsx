// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScreenLookDialog — « qu'est-ce que je regarde ? » (doc 154 lot 7).
 *
 * 1. ONE picture of the screen, taken by main on the person's request (the
 *    phrase, the button). Several screens: the person picks one first. The
 *    app's own windows are excluded from the picture where the OS allows
 *    (Windows, macOS); the dialog says so, or says it could not.
 * 2. The picture is SHOWN before anything leaves: an optional crop (drag a
 *    rectangle), the question, the route and what the call costs (one call,
 *    with an image, on the credits or on the person's key). A model that
 *    cannot see is refused here AND by main (`NO_VISION`, doc 74): never an
 *    answer about a picture it did not receive.
 * 3. « Envoyer » asks, memory off. The answer is shown here, its cost
 *    MEASURED from the call journal afterwards.
 *
 * ⛔ Nothing is kept: the picture lives in this dialog's state and goes with
 * it. « Garder la capture » hands it to the capture flow (doc 87), where the
 * person picks a vault — or closes, and it is gone.
 *
 * Never closed by a click outside. Escape, ✕ and « Annuler » close, except
 * while the question is in flight.
 *
 * @module screen/ScreenLookDialog
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, Eye, FolderInput, Loader2, Monitor, Send, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { creditRefusalOf } from '../../lib/creditRefusal';
import { CreditPacksWhen } from '../widgets/wallet/CreditPacks';
import { requestCaptureFlow } from '../canvas/captureDoorEvent';
import type { MeasuredCost } from '../widgets/recorder/summaryPlan';
import { measuredSince, reachedCeiling, routeText } from '../model/modelCost';
import { useModelRoute } from '../model/useModelRoute';
import CostLine from '../model/CostLine';
import { glassBtn, glassPrimary, planBackdrop, planField, planIconBtn, planPanel } from '../ui/planDialogStyles';
import {
  captureFileName, cropFromDrag, lookErrorText, lookPrompt, toImagePoint,
  LOOK_MAX_TOKENS, QUESTION_MAX_CHARS, type CropRect,
} from './screenLookModel';
import { cropJpeg } from './screenCrop';

/**
 * One model call with an image, bounded. ⚠️ At this deadline the dialog stops
 * waiting; the call itself is not cancelled (no per-call abort crosses the
 * IPC: `model:abort` stops the CHAT's turn), so it may still finish and be billed.
 */
const MODEL_TIMEOUT_MS = 120_000;
/**
 * Main's capture deadline (15 s) plus the room for the protection to settle
 * and the JPEG to be encoded: the dialog never gives up before main answers.
 */
const CAPTURE_IPC_MS = 25_000;

interface Props { question?: string; onClose: () => void }

type Source = { id: string; name: string; width?: number; height?: number; primary?: boolean };
type Shot = { data: string; width: number; height: number; sourceName: string; selfExcluded: boolean };
type Phase =
  | { k: 'listing' }
  | { k: 'choose'; sources: Source[] }
  | { k: 'capturing' }
  | { k: 'shown'; shot: Shot }
  | { k: 'failed'; code: string };

interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

/** The dialog. Portaled out of the plane. */
export default function ScreenLookDialog({ question: asked, onClose }: Props) {
  const { t, lang } = useI18n();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const [phase, setPhase] = useState<Phase>({ k: 'listing' });
  const route = useModelRoute();
  const [question, setQuestion] = useState(asked ?? '');
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [cropping, setCropping] = useState(false);
  const [drag, setDrag] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const [sending, setSending] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [cut, setCut] = useState(false);
  const [cost, setCost] = useState<MeasuredCost | null | 'unread'>(null);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const imgBox = useRef<HTMLDivElement | null>(null);
  const sendingRef = useRef(false);
  sendingRef.current = sending;

  const capture = useCallback(
    (sourceId?: string) => captureShot(sourceId, { alive, setPhase, setCrop, setAnswer, setCost, setKept }),
    [],
  );

  // The screens, then the capture at once when there is only one: the request
  // (the phrase, the button) WAS the gesture.
  useEffect(() => { listSources(alive, setPhase, capture); }, [capture]);

  useEffect(() => closeOnEscape(sendingRef, onClose), [onClose]);

  const shot = phase.k === 'shown' ? phase.shot : null;
  const sees = route !== null && route !== 'unread' ? route.sees : null;

  /** The picture that leaves: the crop when there is one, the whole capture otherwise. */
  const outgoing = useCallback(async (): Promise<string> => {
    if (!shot) throw new Error('NO_SOURCE');
    return crop ? cropJpeg(shot.data, crop) : shot.data;
  }, [shot, crop]);

  const send = useCallback(
    () => sendLook({ shot, sees, outgoing, question, lang, alive, setSending, setError, setAnswer, setCost, setCut }),
    [shot, sees, outgoing, question, lang],
  );

  const keep = useCallback(() => keepShot({ shot, outgoing, alive, setKept, setError }), [shot, outgoing]);

  // The crop: a drag on the picture, in the picture's own pixels.
  const pointOf = (e: React.PointerEvent): { x: number; y: number } | null => {
    const el = imgBox.current;
    if (!el || !shot) return null;
    const r = el.getBoundingClientRect();
    return toImagePoint(e.clientX, e.clientY, { left: r.left, top: r.top, width: r.width, height: r.height }, shot);
  };
  const onDown = (e: React.PointerEvent) => {
    if (!cropping) return;
    const p = pointOf(e);
    if (p) setDrag({ a: p, b: p });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = pointOf(e);
    if (p) setDrag({ a: drag.a, b: p });
  };
  const onUp = () => {
    if (!drag || !shot) return;
    const rect = cropFromDrag(drag.a, drag.b, shot.width, shot.height);
    setDrag(null);
    if (rect) { setCrop(rect); setCropping(false); setAnswer(null); setCost(null); }
  };
  const shownRect = drag && shot ? cropFromDrag(drag.a, drag.b, shot.width, shot.height) : crop;

  const muted: React.CSSProperties = { fontSize: 10.5, color: 'var(--text-muted)' };
  const routeLine = routeLineOf(route, t);
  const c: LookCtx = {
    t, capture, sending, onClose, imgBox, onDown, onMove, onUp, cropping, setCropping, shownRect, crop, setCrop,
    setAnswer, setCost, question, setQuestion, routeLine, sees, route, answer, cut, cost, error, send, keep, kept, muted,
  };

  return createPortal(
    <div style={planBackdrop}>
      <div role="dialog" aria-label={t('screenLook.title')} data-testid="screen-look" style={{ ...planPanel, width: 'min(860px, calc(100vw - 32px))', padding: 16, gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Eye size={15} />
          <strong style={{ flex: 1, fontSize: 14 }}>{t('screenLook.title')}</strong>
          <button type="button" data-testid="screen-look-close" disabled={sending} aria-label={t('routines.close')} title={t('routines.close')} onClick={onClose} style={{ ...planIconBtn, opacity: sending ? 0.4 : 1 }}><X size={15} /></button>
        </div>

        {phase.k === 'listing' && <span data-testid="screen-look-listing" style={muted}><Loader2 size={12} className="mnemo-spin" /> {t('screenLook.listing')}</span>}
        {phase.k === 'capturing' && <span data-testid="screen-look-capturing" style={muted}><Loader2 size={12} className="mnemo-spin" /> {t('screenLook.capturing')}</span>}
        {phase.k === 'failed' && <span role="alert" data-testid="screen-look-failed" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{lookErrorText(phase.code, t)}</span>}
        {phase.k === 'choose' && chooseBlock(c, phase.sources)}

        {shot && shotBlock(c, shot)}
        {!shot && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" data-testid="screen-look-cancel" onClick={onClose} style={glassBtn}>{t('routines.cancel')}</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

type Box<V> = { current: V };
type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type T = ReturnType<typeof useI18n>['t'];
type Route = ReturnType<typeof useModelRoute>;
type Cost = MeasuredCost | null | 'unread';

/** What a capture sets. */
interface CaptureDeps {
  alive: Box<boolean>;
  setPhase: Setter<Phase>;
  setCrop: Setter<CropRect | null>;
  setAnswer: Setter<string | null>;
  setCost: Setter<Cost>;
  setKept: Setter<boolean>;
}

/** What a send reads and sets. */
interface SendDeps {
  shot: Shot | null;
  sees: boolean | null;
  outgoing: () => Promise<string>;
  question: string;
  lang: ReturnType<typeof useI18n>['lang'];
  alive: Box<boolean>;
  setSending: Setter<boolean>;
  setError: Setter<string | null>;
  setAnswer: Setter<string | null>;
  setCost: Setter<Cost>;
  setCut: Setter<boolean>;
}

/** What keeping the picture needs. */
interface KeepDeps {
  shot: Shot | null;
  outgoing: () => Promise<string>;
  alive: Box<boolean>;
  setKept: Setter<boolean>;
  setError: Setter<string | null>;
}

/** What the dialog's pieces read. */
interface LookCtx {
  t: T;
  capture: (sourceId?: string) => Promise<void>;
  sending: boolean;
  onClose: () => void;
  imgBox: Box<HTMLDivElement | null>;
  onDown: (e: React.PointerEvent) => void;
  onMove: (e: React.PointerEvent) => void;
  onUp: () => void;
  cropping: boolean;
  setCropping: Setter<boolean>;
  shownRect: CropRect | null;
  crop: CropRect | null;
  setCrop: Setter<CropRect | null>;
  setAnswer: Setter<string | null>;
  setCost: Setter<Cost>;
  question: string;
  setQuestion: Setter<string>;
  routeLine: string;
  sees: boolean | null;
  route: Route;
  answer: string | null;
  cut: boolean;
  cost: Cost;
  error: string | null;
  send: () => Promise<void>;
  keep: () => Promise<void>;
  kept: boolean;
  muted: React.CSSProperties;
}

/** Takes the picture of one screen and shows it; a refusal or a silence is said. */
async function captureShot(sourceId: string | undefined, d: CaptureDeps): Promise<void> {
  const { alive, setPhase, setCrop, setAnswer, setCost, setKept } = d;
  setPhase({ k: 'capturing' });
  try {
    const res = await withIpcTimeout(window.mnemo.screenLook.capture(sourceId ? { sourceId } : {}), 'screenLook.capture', CAPTURE_IPC_MS);
    if (!alive.current) return;
    if (!res?.success || !res.data) { setPhase({ k: 'failed', code: res?.error ?? 'CAPTURE_FAILED' }); return; }
    const d = res.data;
    setCrop(null);
    setAnswer(null);
    setCost(null);
    setKept(false);
    setPhase({ k: 'shown', shot: { data: d.jpegBase64, width: d.width, height: d.height, sourceName: d.sourceName, selfExcluded: d.selfExcluded } });
  } catch (err) {
    console.warn('[SCREEN] capture not served:', err instanceof Error ? err.message : err);
    if (alive.current) setPhase({ k: 'failed', code: 'TIMEOUT' });
  }
}

/** The screens, then the capture at once when there is only one: the request WAS the gesture. */
function listSources(alive: Box<boolean>, setPhase: Setter<Phase>, capture: (sourceId?: string) => Promise<void>): void {
  withIpcTimeout(window.mnemo.screenLook.sources(), 'screenLook.sources').then((res) => {
    if (!alive.current) return;
    if (!res?.success || !res.data) { setPhase({ k: 'failed', code: res?.error ?? 'SOURCES_FAILED' }); return; }
    const list = res.data.sources;
    if (list.length === 0) { setPhase({ k: 'failed', code: 'NO_SOURCE' }); return; }
    const only = list.length === 1 ? list[0] : undefined;
    if (only) { void capture(only.id); return; }
    setPhase({ k: 'choose', sources: list });
  }).catch((err) => {
    console.warn('[SCREEN] screens unreadable:', err instanceof Error ? err.message : err);
    if (alive.current) setPhase({ k: 'failed', code: 'SOURCES_FAILED' });
  });
}

/** Escape closes, except while the question is in flight. */
function closeOnEscape(sendingRef: Box<boolean>, onClose: () => void): () => void {
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !sendingRef.current) onClose(); };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/** « Envoyer »: one call with the picture, memory off; the answer, then its cost MEASURED. */
async function sendLook(d: SendDeps): Promise<void> {
  const { shot, sees, outgoing, question, lang, alive, setSending, setError, setAnswer, setCost, setCut } = d;
  if (!shot || sees !== true) return;
  setSending(true);
  setError(null);
  setAnswer(null);
  setCost(null);
  setCut(false);
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await outgoing();
    const p = lookPrompt(question, lang ?? 'en');
    const res = await Promise.race([
      window.mnemo.model.infer({
        prompt: p.prompt, systemPrompt: p.systemPrompt, stream: false, disableRAG: true,
        temperature: 0.2, maxTokens: LOOK_MAX_TOKENS, images: [{ mimeType: 'image/jpeg', data }],
      }) as Promise<Inferred | undefined>,
      new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), MODEL_TIMEOUT_MS); }),
    ]).finally(() => clearTimeout(timer));
    if (!alive.current) return;
    if (res === 'timeout') throw new Error('TIMEOUT');
    if (!res || res.success === false || typeof res.text !== 'string' || !res.text.trim()) {
      throw new Error(res?.errorCode ?? res?.error ?? 'MODEL_FAILED');
    }
    setAnswer(res.text.trim());
    const measured = await measuredSince(startedAt, 1);
    if (!alive.current) return;
    setCost(measured.cost);
    // 🎭 Only a MEASURED count says the answer hit its ceiling.
    if (reachedCeiling(measured.entries, startedAt, LOOK_MAX_TOKENS)) setCut(true);
  } catch (err) {
    if (alive.current) setError(err instanceof Error ? err.message : String(err));
  } finally {
    if (alive.current) setSending(false);
  }
}

/** « Garder la capture »: the picture handed to the capture flow (doc 87). */
async function keepShot(d: KeepDeps): Promise<void> {
  const { shot, outgoing, alive, setKept, setError } = d;
  if (!shot) return;
  try {
    const data = await outgoing();
    const handed = requestCaptureFlow({
      door: 'screen',
      items: [{ bytesBase64: data, suggestedName: captureFileName(Date.now()), mime: 'image/jpeg' }],
    });
    if (alive.current) setKept(handed);
  } catch (err) {
    if (alive.current) setError(err instanceof Error ? err.message : String(err));
  }
}

/** The route and the price, said before the click. */
function routeLineOf(route: Route, t: T): string {
  return route === null ? t('screenLook.routeReading')
    : route === 'unread' ? t('screenLook.routeUnread') : routeText(route, t);
}

/** The screens to pick from, when there are several. */
function chooseBlock(c: LookCtx, sources: Source[]): JSX.Element {
  const { t, capture } = c;
  return (
    <div data-testid="screen-look-choose" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 12 }}>{t('screenLook.choose')}</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {sources.map((s) => (
          <button key={s.id} type="button" data-testid="screen-look-source" onClick={() => void capture(s.id)} style={glassBtn}>
            <Monitor size={12} /> {s.name}{s.width && s.height ? ` · ${s.width}×${s.height}` : ''}{s.primary ? ` · ${t('screenLook.primary')}` : ''}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The picture, before anything leaves: the crop, the question, the route, the answer. */
function shotBlock(c: LookCtx, shot: Shot): JSX.Element {
  const { t, muted, question, setQuestion, routeLine, sees, route, answer, cut, cost, error } = c;
  return (
    <>
      {previewBox(c, shot)}
      <span data-testid="screen-look-self" style={muted}>
        {shot.selfExcluded ? t('screenLook.selfExcluded') : t('screenLook.selfIncluded')}
      </span>

      {cropRow(c, shot)}

      <input
        data-testid="screen-look-question"
        aria-label={t('screenLook.question')}
        placeholder={t('screenLook.questionPlaceholder')}
        value={question}
        maxLength={QUESTION_MAX_CHARS}
        onChange={(e) => setQuestion(e.target.value)}
        style={planField}
      />

      {/* The route and the price, said BEFORE the click. */}
      <span data-testid="screen-look-route" style={muted}>{routeLine} · {t('screenLook.costBefore')}</span>
      {sees === false && <span role="alert" data-testid="screen-look-blind" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{t('screenLook.blind')}</span>}
      {route !== null && sees === null && <span role="alert" data-testid="screen-look-unknown" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{t('screenLook.visionUnknown')}</span>}

      {answer !== null && (
        <div data-testid="screen-look-answer" style={{ fontSize: 12.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', padding: 10, borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          {answer}
        </div>
      )}
      {cut && <span data-testid="screen-look-cut" style={{ fontSize: 10.5, color: 'var(--accent-danger)' }}>{t('screenLook.cut', { tokens: LOOK_MAX_TOKENS })}</span>}
      {cost !== null && <CostLine cost={cost} testId="screen-look-cost" />}
      {error && <span role="alert" data-testid="screen-look-error" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{lookErrorText(error, t)}</span>}
      {/* `error` holds the raw code: refused for want of Mnemosyne credit, the packs. */}
      <CreditPacksWhen when={[creditRefusalOf(error)]} testId="screen-look-credit-packs" />

      {actionRow(c)}
    </>
  );
}

/** The picture, with the crop drawn over it. */
function previewBox(c: LookCtx, shot: Shot): JSX.Element {
  const { t, imgBox, onDown, onMove, onUp, cropping, shownRect } = c;
  return (
    <div
      ref={imgBox}
      data-testid="screen-look-preview"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      style={{ position: 'relative', alignSelf: 'center', maxWidth: '100%', cursor: cropping ? 'crosshair' : 'default', userSelect: 'none', touchAction: 'none' }}
    >
      <img
        src={`data:image/jpeg;base64,${shot.data}`}
        alt={t('screenLook.previewAlt', { name: shot.sourceName })}
        draggable={false}
        style={{ display: 'block', maxWidth: '100%', maxHeight: '52vh', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
      />
      {shownRect && (
        <div
          data-testid="screen-look-crop"
          style={{
            position: 'absolute', pointerEvents: 'none',
            left: `${(shownRect.x / shot.width) * 100}%`, top: `${(shownRect.y / shot.height) * 100}%`,
            width: `${(shownRect.width / shot.width) * 100}%`, height: `${(shownRect.height / shot.height) * 100}%`,
            border: '2px solid var(--accent-green)', boxShadow: '0 0 0 9999px color-mix(in srgb, var(--bg-void) 45%, transparent)',
          }}
        />
      )}
    </div>
  );
}

/** The crop toggle, its clear, and the size that leaves. */
function cropRow(c: LookCtx, shot: Shot): JSX.Element {
  const { t, muted, cropping, setCropping, sending, crop, setCrop, setAnswer, setCost } = c;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <button type="button" data-testid="screen-look-crop-toggle" aria-pressed={cropping} onClick={() => setCropping((c) => !c)} disabled={sending}
        style={{ ...glassBtn, ...(cropping ? { borderColor: 'var(--accent-green)', color: 'var(--accent-green)' } : {}) }}>
        <Crop size={12} /> {t(cropping ? 'screenLook.cropDrag' : 'screenLook.crop')}
      </button>
      {crop && (
        <button type="button" data-testid="screen-look-crop-clear" onClick={() => { setCrop(null); setAnswer(null); setCost(null); }} disabled={sending} style={glassBtn}>
          {t('screenLook.cropClear')}
        </button>
      )}
      <span style={muted}>{crop ? t('screenLook.cropSize', { w: crop.width, h: crop.height }) : t('screenLook.whole', { w: shot.width, h: shot.height })}</span>
    </div>
  );
}

/** Send, keep, cancel. */
function actionRow(c: LookCtx): JSX.Element {
  const { t, sending, sees, send, keep, kept, onClose } = c;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
      <button type="button" data-testid="screen-look-send" disabled={sending || sees !== true} onClick={() => void send()} style={{ ...glassPrimary, opacity: sending || sees !== true ? 0.5 : 1 }}>
        {sending ? <Loader2 size={12} className="mnemo-spin" /> : <Send size={12} />} {t('screenLook.send')}
      </button>
      <button type="button" data-testid="screen-look-keep" disabled={sending || kept} onClick={() => void keep()} style={glassBtn}>
        <FolderInput size={12} /> {t(kept ? 'screenLook.kept' : 'screenLook.keep')}
      </button>
      <span style={{ flex: 1 }} />
      <button type="button" data-testid="screen-look-cancel" disabled={sending} onClick={onClose} style={{ ...glassBtn, opacity: sending ? 0.5 : 1 }}>{t('routines.cancel')}</button>
    </div>
  );
}
