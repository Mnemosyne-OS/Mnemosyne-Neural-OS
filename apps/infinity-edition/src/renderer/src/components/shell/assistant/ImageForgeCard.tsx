// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageForgeCard — « Irina va dessiner : chat », then the picture forming, then the picture.
 *
 * A picture asked for in words goes to the app's own forge, never to the agent
 * engine (field 2026-11-13: Hermes went looking on the web and failed). The
 * card asks HOW first: on this machine, with credits, or on a cloud key, and
 * which model. The person's default is preselected; one click changes it, and
 * the choice drawn with becomes the next default (Settings › Images shows it).
 *
 * « Ne plus demander pour les images » (the assistant's per-kind trust) skips
 * the question when a default is saved and still usable: the drawing starts
 * at once, on that default.
 *
 * While drawing, a local model sends a small view of the picture at each step;
 * a cloud door answers in one piece, so it shows the clock alone.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import InfinityLoader from '../../widgets/studio/InfinityLoader';
import { errorTextOf, ROUTE_LABEL } from '../../widgets/studio/studioErrors';
import { isTrustable, setKindTrusted, skipsConfirm } from '../../../lib/assistantDelegate';
import { imagePromptFrom, pickImageChoice, readImageDefault, writeImageDefault, type ImageDefault } from '../../../lib/imageDefault';
import { IPC_TIMEOUT_MS, withDeadlineCode } from '../../../lib/ipcTimeout';
import {
  failImageJob, getImageJob, readPictureData, refuseImageJob, setImageJobSink, startImageJob, subscribeImageJobs,
  type EndedImageJob, type ImageJob,
} from '../../../lib/imageJobs';
import { ImageChoicePicker, type PickerRow } from './ImageChoicePicker';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacks } from '../../widgets/wallet/CreditPacks';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Carries its request id: the chat must not close ANOTHER request's card when an earlier picture lands. */
export type ImageOutcome =
  | { kind: 'image'; path: string; model: string; requestId: number }
  | { kind: 'refused'; requestId: number }
  | { kind: 'failed'; error: string; line: string; requestId: number };

/** The code a card fails with when no door can draw: said as « nothing is ready », not as an error. */
const NO_IMAGE_DOOR = 'NO_IMAGE_DOOR';

/** The line for a drawing that did not happen. */
function failureLine(error: string, t: Translate): string {
  return error === NO_IMAGE_DOOR ? t('assistant.image.noDoor') : t('assistant.image.failed', { error: errorTextOf(error, t) });
}

export interface ImageForgeCardProps {
  name: string;
  request: string;
  requestId?: number;
  t: Translate;
  onOutcome: (o: ImageOutcome) => void;
  /** The request came from the agent door: always ask, even for a trusted kind. */
  alwaysAsk?: boolean;
}

type Local = { at: 'loading' } | { at: 'choose' };

/**
 * The card for a picture asked to the assistant: the choice, then the drawing,
 * then the picture. Its end (drawn, failed, refused, nothing ready) is told
 * through `onOutcome`, once, from the job store (lib/imageJobs).
 */
export function ImageForgeCard({ name, request, requestId, t, onOutcome, alwaysAsk = false }: ImageForgeCardProps) {
  // A card without an id (a test, a one-off) still needs one for its drawing.
  const idRef = useRef(requestId ?? -Date.now());
  const id = idRef.current;
  const job = useSyncExternalStore(subscribeImageJobs, () => getImageJob(id));
  const [local, setLocal] = useState<Local>({ at: 'loading' });
  const [rows, setRows] = useState<PickerRow[]>([]);
  const [choice, setChoice] = useState<ImageDefault | null>(null);
  const [remember, setRemember] = useState(false);
  const [picture, setPicture] = useState<{ path: string; url: string | null; error?: string } | null>(null);
  const prompt = imagePromptFrom(request);

  const draw = useCallback((c: ImageDefault, all: readonly PickerRow[]) => {
    const row = all.find(r => r.route === c.route);
    const model = row?.models.find(m => m.id === c.modelId);
    // The choice drawn with is the next one preselected.
    if (!writeImageDefault(c)) window.mnemo.logs?.note?.('[image-card] default not saved');
    window.mnemo.logs?.note?.(`[image-card] draw on ${c.route}${model ? ` (${model.id})` : ''}`);
    void startImageJob(id, {
      prompt,
      route: c.route,
      ...(model ? { model: { id: model.id, method: model.method } } : {}),
      modelLabel: model?.label ?? model?.id ?? t(ROUTE_LABEL[c.route]),
    });
  }, [id, prompt, t]);

  // Read through refs: the door list is fetched once per request, whatever
  // re-renders the parent does (an unstable `t` must not refetch it in a loop).
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const alwaysAskRef = useRef(alwaysAsk);
  alwaysAskRef.current = alwaysAsk;

  // The doors, once. A drawing already running for this request needs none.
  useEffect(() => {
    if (getImageJob(id)) return;
    let alive = true;
    // A card that cannot read the doors, or finds none ready, ENDS: a card
    // with no button and no line would sit under the conversation forever.
    void withDeadlineCode(window.mnemo.theia.imageRoutes(), 'TIMEOUT', IPC_TIMEOUT_MS).then(r => {
      if (!alive) return;
      if (!r.success || !r.data) { failImageJob(id, r.error ?? 'unknown'); return; }
      const list = r.data.routes;
      setRows(list);
      const saved = readImageDefault();
      const picked = pickImageChoice(list, saved);
      if (!picked) { failImageJob(id, NO_IMAGE_DOOR); return; }
      setChoice(picked);
      // Trusted, and the picked door AND model are the saved ones: no question.
      // A saved model that is gone falls back to another one, which nobody
      // chose, so the question comes back.
      const same = saved !== null && saved.route === picked.route && saved.modelId === picked.modelId;
      if (!alwaysAskRef.current && skipsConfirm('image') && same) { drawRef.current(picked, list); return; }
      setLocal({ at: 'choose' });
    }).catch((err: unknown) => {
      console.error('[image-card] door list failed:', err);
      if (alive) failImageJob(id, err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [id]);

  // The finished picture, read once for this card.
  const donePath = job?.at === 'done' ? job.path : null;
  useEffect(() => {
    if (!donePath) return;
    let alive = true;
    void readPictureData(donePath).then(r => {
      if (alive) setPicture({ path: donePath, url: r.success && r.data ? r.data : null, ...(r.success ? {} : { error: r.error ?? 'unknown' }) });
    }).catch((err: unknown) => {
      console.error('[image-card] picture unreadable:', err);
      if (alive) setPicture({ path: donePath, url: null, error: err instanceof Error ? err.message : String(err) });
    });
    return () => { alive = false; };
  }, [donePath]);

  // Where this request's end goes: the newest card's handler, kept by the job
  // store after this card leaves (lib/imageJobs). The sink is set once per id
  // and reads the refs, which every render points at the latest `onOutcome` and `t`.
  const outcomeRef = useRef(onOutcome);
  outcomeRef.current = onOutcome;
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    setImageJobSink(id, (ended: EndedImageJob) => {
      const tr = tRef.current;
      if (ended.at === 'done') outcomeRef.current({ kind: 'image', path: ended.path, model: ended.model, requestId: id });
      else if (ended.at === 'refused') outcomeRef.current({ kind: 'refused', requestId: id });
      else outcomeRef.current({ kind: 'failed', error: ended.error, line: failureLine(ended.error, tr), requestId: id });
    });
  }, [id]);

  const validate = () => {
    if (!choice) return;
    if (remember && isTrustable('image') && !setKindTrusted('image', true)) window.mnemo.logs?.note?.('[image-card] trust not saved');
    draw(choice, rows);
  };
  const refuse = () => refuseImageJob(id);

  const box: React.CSSProperties = {
    display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 10,
    background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
    fontSize: 13, lineHeight: 1.45, maxWidth: 520,
  };
  const btn = (primary: boolean): React.CSSProperties => ({
    padding: '6px 14px', borderRadius: 7, cursor: 'pointer', fontSize: 12.5,
    border: `1px solid ${primary ? 'var(--accent)' : 'var(--border-subtle)'}`,
    background: primary ? 'var(--accent)' : 'transparent',
    color: primary ? 'var(--bg-void)' : 'var(--text-secondary)',
  });
  const muted: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };

  return (
    <div style={box} role="group" aria-label={t('assistant.image.willDraw', { name })}>
      <div>
        <span style={{ fontWeight: 600 }}>{t('assistant.image.willDraw', { name })}</span>{' '}
        <span style={{ color: 'var(--text-secondary)' }}>{prompt}</span>
      </div>
      {job ? <JobView job={job} picture={picture} t={t} muted={muted} /> : (
        <>
          {local.at === 'loading' && <div style={muted}>{t('assistant.image.loading')}</div>}
          {local.at === 'choose' && (
            <>
              <ImageChoicePicker rows={rows} value={choice} onChange={setChoice} t={t} />
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', ...muted, cursor: 'pointer' }}>
                <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                <span>{t('assistant.remember.image')}</span>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" style={btn(true)} onClick={validate} disabled={!choice}>{t('assistant.image.draw')}</button>
                <button type="button" style={btn(false)} onClick={refuse}>{t('assistant.image.cancel')}</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function JobView({ job, picture, t, muted }: {
  job: ImageJob;
  picture: { path: string; url: string | null; error?: string } | null;
  t: Translate;
  muted: React.CSSProperties;
}) {
  const frame: React.CSSProperties = {
    width: '100%', maxWidth: 360, aspectRatio: '1 / 1', borderRadius: 8, overflow: 'hidden',
    background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  if (job.at === 'drawing') {
    const pct = job.pct === null ? null : Math.max(0, Math.min(100, Math.round(job.pct)));
    return (
      <>
        <div style={frame}>
          {job.preview
            ? <img src={job.preview} alt={t('assistant.image.forming')} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(1px)' }} />
            : <InfinityLoader compact startedAt={job.startedAt} label={t('assistant.image.drawing', { model: job.modelLabel })} />}
        </div>
        <div style={muted}>
          {t('assistant.image.drawing', { model: job.modelLabel })}{pct !== null ? ` · ${pct} %` : ''}
        </div>
      </>
    );
  }
  if (job.at === 'refused') return <div style={muted}>{t('assistant.refused')}</div>;
  if (job.at === 'failed') {
    const line = <div style={{ ...muted, color: job.error === NO_IMAGE_DOOR ? 'var(--text-muted)' : 'var(--accent-danger-text)' }}>{failureLine(job.error, t)}</div>;
    // Refused for want of Mnemosyne credit: the packs, one press from their confirmation.
    if (!creditRefusalOf(job.error)) return line;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {line}
        <CreditPacks />
      </div>
    );
  }
  return (
    <>
      <div style={frame}>
        {picture?.url
          ? <img src={picture.url} alt={t('assistant.image.done', { model: job.model })} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          : picture?.error
            ? <span style={muted}>{t('assistant.image.unreadable', { path: job.path })}</span>
            : null}
      </div>
      <div style={muted}>{t('assistant.image.done', { model: job.model })}</div>
    </>
  );
}
