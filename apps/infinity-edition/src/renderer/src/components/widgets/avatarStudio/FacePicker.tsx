// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FacePicker — the Avatar Studio's Face tab (doc 181 §4, doc 180 §10-§11): a
 * tile per face (none, the people, one's own faces, the animals), a tile to
 * read a new one from a photo, a tile to have one drawn from a short brief,
 * and ↻ to read one's own again with today's converter. Each real step of
 * reading a picture is handed to the Studio's stage as it happens (onProcess).
 *
 * The thumbnails are the faces' own density maps as points (FaceThumb). Making
 * a face of one's own takes a license; the built-in faces are free.
 *
 * @module widgets/avatarStudio/FacePicker
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { AiFaceConfig, AiFaceId } from '../../../theme/aiFaceConfig';
import { deleteCustomFace, saveCustomFace, useCustomFaces, type CustomFace } from '../../../theme/useCustomFaces';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';
import { ANIMAL_SHAPES, PORTRAIT_SHAPES, type PortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { ROBOT_IDS, isRobotId, type RobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { robotSpecOf } from '@mnemosyne_os/avatar/robotSpec';
import { useLicensed } from '../../../lib/useLicensed';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { FACE_AGES, FACE_GENDERS, FACE_HAIR, MAX_DESCRIPTION, composeFacePrompt, pickFaceRoute, type FaceBrief } from '../../settings/pages/faceCreatePrompt';
import { FaceThumb } from './FaceThumb';
import { builtInMap, mapPrint, THUMB_H, THUMB_W } from './faceMaps';
import type { ProcessView } from './processView';

/** Cutting the subject out may first prepare Theia's engine: longer than a plain call. */
const MATTE_TIMEOUT_MS = 90_000;
const IO_TIMEOUT_MS = 15_000;
/** An image model takes tens of seconds for a portrait; past two minutes it is not coming. */
const GENERATE_TIMEOUT_MS = 120_000;
/** What one portrait cost on Mnemo's credits, measured (call journal, gemini-3.1-flash-image, 3:4). */
const MNEMO_PORTRAIT_USD = 0.09;

/** Where reading a new face stands. */
type Flow =
  | { step: 'idle' }
  | { step: 'generating' }
  | { step: 'cutting' }
  | { step: 'reading' }
  | { step: 'preview'; spec: PortraitSpec; name: string; saving: boolean; source: string; replace?: string }
  | { step: 'error'; message: string };

const emptyThumb = {
  width: THUMB_W, height: THUMB_H, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
  border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)', fontSize: 20,
} as const;

interface FacePickerProps {
  /** The face of the avatar being made. */
  face: AiFaceConfig;
  onPick: (id: AiFaceId) => void;
  /** What reading a picture has found so far, for the stage; null when nothing is being read. */
  onProcess?: (view: ProcessView | null) => void;
}

export function FacePicker({ face, onPick, onProcess }: FacePickerProps) {
  const { t } = useI18n();
  const custom = useCustomFaces();
  const [flow, setFlow] = useState<Flow>({ step: 'idle' });
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const photo = face.colors === 'photo';
  const busy = flow.step === 'cutting' || flow.step === 'reading' || flow.step === 'generating';

  // The read in progress, as the stage draws it: started fresh, then completed step by step.
  const viewRef = useRef<ProcessView | null>(null);
  const onProcessRef = useRef(onProcess);
  onProcessRef.current = onProcess;
  const report = (patch: Partial<ProcessView> & { step?: ProcessView['step'] }, fresh = false) => {
    const base: ProcessView = !fresh && viewRef.current ? viewRef.current : { step: patch.step ?? 'cutting', startedAt: performance.now() };
    viewRef.current = { ...base, ...patch };
    onProcessRef.current?.(viewRef.current);
  };
  // Nothing being read (kept, cancelled, failed): the stage shows the avatar again.
  useEffect(function clearPreviewWhenIdle() {
    if (flow.step !== 'idle' && flow.step !== 'error') return;
    if (viewRef.current) { viewRef.current = null; onProcessRef.current?.(null); }
  }, [flow.step]);
  // The window closing mid-read leaves no overlay behind.
  useEffect(() => () => { onProcessRef.current?.(null); }, []);
  const [creating, setCreating] = useState(false);
  const [brief, setBrief] = useState<FaceBrief>({ gender: 'woman', age: 'adult', hair: 'long', description: '' });
  // The route a face would be drawn on, asked when the panel opens: the price shown is that route's.
  const [route, setRoute] = useState<
    | { state: 'loading' }
    | { state: 'none' }
    | { state: 'error' }
    | { state: 'ready'; pick: NonNullable<ReturnType<typeof pickFaceRoute>> }
  >({ state: 'loading' });
  useEffect(function loadFaceRoute() {
    if (!creating) return;
    let cancelled = false;
    setRoute({ state: 'loading' });
    withIpcTimeout(window.mnemo.theia.imageRoutes(), 'theia:imageRoutes', IO_TIMEOUT_MS).then(res => {
      if (cancelled) return;
      if (!res.success || !res.data) { console.error('[FacePicker] image routes unreadable:', res.error); setRoute({ state: 'error' }); return; }
      const pick = pickFaceRoute(res.data.routes);
      setRoute(pick ? { state: 'ready', pick } : { state: 'none' });
    }).catch((err: unknown) => {
      console.error('[FacePicker] image routes unreadable:', err);
      if (!cancelled) setRoute({ state: 'error' });
    });
    return () => { cancelled = true; };
  }, [creating]);

  // Making a face of one's own takes a license (main refuses the save); null while unknown draws no lock.
  const licensed = useLicensed();
  const locked = licensed === false;
  const people: Array<{ id: 'none' | PortraitShape; name: string }> = [
    { id: 'none', name: t('profile.face.none') },
    ...PORTRAIT_SHAPES.filter(id => !ANIMAL_SHAPES.includes(id)).map(id => ({ id, name: t(`profile.face.${id}`) })),
  ];
  const animals = ANIMAL_SHAPES.map(id => ({ id, name: t(`profile.face.${id}`) }));
  // The shipped robots, drawn from their recipes (doc 181 §12): free, like the people and the animals.
  const robots = ROBOT_IDS.map(id => ({ id, name: t(`profile.face.${id}`) }));

  /** A photo picked on disk. */
  async function fromPhoto() {
    const path = await window.mnemo.dialog.selectFile([{ name: t('profile.face.images'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }]);
    if (!path) return;
    const base = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? '';
    await faceFromPath(path, base.slice(0, 40));
  }

  /**
   * A kept face read again by today's converter: from its own picture when it is still
   * there, otherwise from one picked again (faces kept before the picture was recorded).
   */
  async function regenerate(f: CustomFace) {
    let path = f.source;
    if (path) {
      const there = await withIpcTimeout(window.mnemo.dialog.readFile(path), 'dialog:readFile', IO_TIMEOUT_MS).catch((err: unknown) => {
        console.warn('[FacePicker] the picture this face came from is not there any more, asking for it:', err);
        return null;
      });
      if (!there?.success) path = undefined;
    }
    path ??= (await window.mnemo.dialog.selectFile([{ name: t('profile.face.images'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }])) ?? undefined;
    if (!path) return;
    await faceFromPath(path, f.name, f.id);
  }

  /** A portrait drawn from the brief, on the route picked for it, then read like a photo. */
  async function generate() {
    if (route.state !== 'ready') return;
    const pick = route.pick;
    setFlow({ step: 'generating' });
    report({ step: 'generating' }, true);
    try {
      const res = await withIpcTimeout(window.mnemo.theia.generateImage({
        prompt: composeFacePrompt(brief),
        route: pick.route as Parameters<typeof window.mnemo.theia.generateImage>[0]['route'],
        ...(pick.model ? { model: pick.model } : {}),
        aspectRatio: '3:4',
      }), 'theia:generateImage', GENERATE_TIMEOUT_MS);
      if (!res.success || !res.data) {
        console.error('[FacePicker] the portrait could not be drawn:', res.error);
        setFlow({ step: 'error', message: t('profile.face.create.errGenerate') });
        return;
      }
      setCreating(false);
      await faceFromPath(res.data.path, '');
    } catch (err) {
      console.error('[FacePicker] the portrait could not be drawn:', err);
      setFlow({ step: 'error', message: t('profile.face.create.errGenerate') });
    }
  }

  /** A picture into a face: cut out when Theia can, read by MediaPipe, then shown before it is kept. */
  async function faceFromPath(path: string, name: string, replace?: string) {
    setFlow({ step: 'cutting' });
    // A portrait just drawn continues its read; a picture from disk starts one.
    report({ step: 'cutting' }, viewRef.current?.step !== 'generating');
    try {
      const { loadImage, portraitFromPhoto } = await import('../../canvas/brain/portraitFromPhoto');
      const read = await withIpcTimeout(window.mnemo.dialog.readFile(path), 'dialog:readFile', IO_TIMEOUT_MS);
      if (!read.success || !read.content) {
        // The app reads pictures from the person's own folder only: say so, rather than « could not be read ».
        console.warn('[FacePicker] the photo could not be read:', read.error);
        setFlow({ step: 'error', message: t(/outside user home/i.test(read.error ?? '') ? 'profile.face.errOutsideHome' : 'profile.face.errRead') });
        return;
      }
      report({ photo: read.content });
      const img = await loadImage(read.content);
      // The subject cut out sharpens hair against a busy ground; without it the colours decide.
      let matte: HTMLImageElement | null = null;
      try {
        const cut = await withIpcTimeout(window.mnemo.theia.removeBackground(path), 'theia:removeBackground', MATTE_TIMEOUT_MS);
        if (cut.success && cut.data) {
          const m = await withIpcTimeout(window.mnemo.dialog.readFile(cut.data.path), 'dialog:readFile', IO_TIMEOUT_MS);
          if (m.success && m.content) { matte = await loadImage(m.content); report({ matte: m.content }); }
        } else {
          console.warn('[FacePicker] no cut-out, the colours decide alone:', cut.error);
        }
      } catch (err) {
        console.warn('[FacePicker] no cut-out, the colours decide alone:', err);
      }
      setFlow({ step: 'reading' });
      report({ step: 'reading' });
      const res = await portraitFromPhoto(img, matte, stage => {
        const at = performance.now();
        if (stage.kind === 'landmarks') report({ points: { list: stage.points, width: stage.width, height: stage.height, at } });
        else report({ classified: { px: stage.px, rgba: stage.rgba, width: stage.width, height: stage.height, at } });
      });
      if (!res.ok) {
        setFlow({ step: 'error', message: t(res.error === 'NO_FACE' ? 'profile.face.errNoFace' : 'profile.face.errRead') });
        return;
      }
      setFlow({ step: 'preview', spec: res.spec, name, saving: false, source: path, ...(replace ? { replace } : {}) });
      report({ step: 'formed', spec: res.spec });
    } catch (err) {
      console.error('[FacePicker] the photo could not become a face:', err);
      setFlow({ step: 'error', message: t('profile.face.errRead') });
    }
  }

  async function keep() {
    if (flow.step !== 'preview') return;
    setFlow({ ...flow, saving: true });
    const res = await saveCustomFace(flow.name.trim(), flow.spec, { source: flow.source, ...(flow.replace ? { replace: flow.replace } : {}) });
    if (!res.ok) {
      setFlow({ step: 'error', message: t(res.error === 'LICENSE_REQUIRED' ? 'profile.face.locked' : 'profile.face.errSave') });
      return;
    }
    setFlow({ step: 'idle' });
    // A new face is worn at once; a face read again stays where it was (worn or not).
    if (!flow.replace) onPick(res.face.id as `face-${string}`);
  }

  async function remove(id: string) {
    setConfirmDelete(null);
    const res = await deleteCustomFace(id);
    if (!res.ok) {
      setFlow({ step: 'error', message: t('profile.face.errDelete') });
      return;
    }
    if (face.face === id) onPick('none');
  }

  const builtInTile = (f: { id: 'none' | PortraitShape | RobotId; name: string }) => (
    <button key={f.id} className="as-tile" role="radio" aria-checked={face.face === f.id} onClick={() => onPick(f.id)}>
      {f.id === 'none' ? <span style={emptyThumb}>∅</span> : (
        <FaceThumb mapKey={f.id} load={() => (isRobotId(f.id) ? Promise.resolve(robotSpecOf(f.id).map) : builtInMap(f.id as PortraitShape))} photoColors={photo} />
      )}
      <span className="as-tile-name">{f.name}</span>
    </button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section aria-label={t('profile.card.face')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('profile.card.face')}</span>
        <div role="radiogroup" aria-label={t('profile.card.face')} className="as-tiles">
          {people.map(builtInTile)}
          {custom.faces.map(f => {
            const asking = confirmDelete === f.id;
            return (
              <div key={f.id} style={{ position: 'relative' }}>
                <button className="as-tile" role="radio" aria-checked={face.face === f.id} onClick={() => onPick(f.id as `face-${string}`)} title={f.name}>
                  {/* Keyed on the map too: a face read again keeps its id, its tile must redraw. */}
                  <FaceThumb mapKey={`${f.id}:${mapPrint(f.spec.map.b64)}`} load={() => Promise.resolve(f.spec.map)} photoColors={photo} />
                  <span className="as-tile-name">{f.name || t('profile.face.mine')}</span>
                </button>
                <button
                  aria-label={asking ? t('profile.face.deleteConfirm') : t('profile.face.delete')}
                  title={asking ? t('profile.face.deleteConfirm') : t('profile.face.delete')}
                  onClick={() => (asking ? void remove(f.id) : setConfirmDelete(f.id))}
                  onBlur={() => setConfirmDelete(c => (c === f.id ? null : c))}
                  className={asking ? 'as-danger' : undefined}
                  style={{ position: 'absolute', top: 4, right: 4, height: 20, minWidth: 20, padding: asking ? '0 6px' : 0, borderRadius: 10, fontSize: asking ? 10 : 11, lineHeight: '18px' }}
                >
                  {asking ? t('profile.face.deleteConfirm') : '✕'}
                </button>
                <button
                  aria-label={t('profile.face.regenerate')}
                  title={locked ? t('profile.face.locked') : t('profile.face.regenerate')}
                  disabled={busy || locked}
                  onClick={() => void regenerate(f)}
                  style={{ position: 'absolute', top: 4, left: 4, height: 20, width: 20, padding: 0, borderRadius: 10, fontSize: 12, lineHeight: '18px' }}
                >
                  ↻
                </button>
              </div>
            );
          })}
          <button className="as-tile" onClick={() => void fromPhoto()} disabled={busy || locked} title={locked ? t('profile.face.locked') : t('profile.face.photo')}>
            <span style={emptyThumb}>{locked ? '🔒' : busy ? '…' : '+'}</span>
            <span className="as-tile-name">{t('profile.face.photo')}</span>
          </button>
          <button className="as-tile" onClick={() => setCreating(c => !c)} disabled={busy || locked} aria-pressed={creating} title={locked ? t('profile.face.locked') : t('profile.face.create.title')}>
            <span style={emptyThumb}>{locked ? '🔒' : '✦'}</span>
            <span className="as-tile-name">{t('profile.face.create.title')}</span>
          </button>
        </div>
      </section>

      {locked && <span style={{ fontSize: 11, color: 'var(--accent-warning-text)' }}>🔒 {t('profile.face.locked')}</span>}
      {creating && !locked && (
        <div className="as-panel" style={{ overflow: 'visible' }}>
          {([
            ['gender', FACE_GENDERS, (v: string) => t(`profile.face.${v}`)],
            ['age', FACE_AGES, (v: string) => t(`profile.face.create.age_${v}`)],
            ['hair', FACE_HAIR, (v: string) => t(`profile.face.create.hair_${v}`)],
          ] as const).map(([key, values, name]) => (
            <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="as-label">{t(`profile.face.create.${key}`)}</span>
              <div role="radiogroup" aria-label={t(`profile.face.create.${key}`)} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {values.map(v => (
                  <button key={v} className="as-tile" role="radio" aria-checked={brief[key] === v} onClick={() => setBrief(b => ({ ...b, [key]: v }))} style={{ flexDirection: 'row', padding: '6px 12px' }}>
                    {name(v)}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="as-label">{t('profile.face.create.describe')}</span>
            <textarea
              value={brief.description} maxLength={MAX_DESCRIPTION} rows={3}
              placeholder={t('profile.face.create.describePlaceholder')}
              onChange={e => setBrief(b => ({ ...b, description: e.target.value }))}
              style={{ resize: 'vertical' }}
            />
          </label>
          <details>
            <summary style={{ fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>{t('profile.face.create.prompt')}</summary>
            <p style={{ fontSize: 11, color: 'var(--text-secondary)', margin: '6px 0 0', lineHeight: 1.5 }}>{composeFacePrompt(brief)}</p>
          </details>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button className="as-primary" onClick={() => void generate()} disabled={busy || route.state !== 'ready'}>
              {t('profile.face.create.generate')}
            </button>
            <span style={{ fontSize: 11, color: route.state === 'none' || route.state === 'error' ? 'var(--accent-danger-text)' : 'var(--text-muted)' }}>
              {route.state === 'loading' ? '…'
                : route.state === 'none' ? t('profile.face.create.errNoRoute')
                : route.state === 'error' ? t('profile.face.create.errRoutes')
                : route.pick.route === 'mnemo' ? t('profile.face.create.costCredits', { cost: `≈ ${MNEMO_PORTRAIT_USD.toLocaleString(undefined, { style: 'currency', currency: 'USD' })}` })
                : t('profile.face.create.costKey', { route: route.pick.route })}
            </span>
          </div>
        </div>
      )}

      {custom.status === 'error' && <span style={{ fontSize: 11, color: 'var(--accent-danger-text)' }}>{t('profile.face.errList')}</span>}
      {busy && (
        <span role="status" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {t(flow.step === 'generating' ? 'profile.face.create.generating' : flow.step === 'cutting' ? 'profile.face.cutting' : 'profile.face.reading')}
        </span>
      )}
      {flow.step === 'error' && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--accent-danger-text)' }}>
          <span>{flow.message}</span>
          <button onClick={() => setFlow({ step: 'idle' })} aria-label={t('profile.face.cancel')}>✕</button>
        </div>
      )}
      {flow.step === 'preview' && (
        <div className="as-panel" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16, borderColor: 'var(--as-chosen, var(--success))', overflow: 'visible' }}>
          <FaceThumb mapKey="preview" load={() => Promise.resolve(flow.spec.map)} photoColors={photo} w={THUMB_W * 1.6} h={THUMB_H * 1.6} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minWidth: 160 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="as-label">{t('profile.face.name')}</span>
              <input value={flow.name} maxLength={60} autoFocus onChange={e => setFlow({ ...flow, name: e.target.value })} />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="as-primary" onClick={() => void keep()} disabled={flow.saving}>{t(flow.replace ? 'profile.face.replace' : 'profile.face.keep')}</button>
              <button onClick={() => setFlow({ step: 'idle' })} disabled={flow.saving}>{t('profile.face.cancel')}</button>
            </div>
          </div>
        </div>
      )}

      <section aria-label={t('profile.card.animals')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('profile.card.animals')}</span>
        <div role="radiogroup" aria-label={t('profile.card.animals')} className="as-tiles">
          {animals.map(builtInTile)}
        </div>
      </section>

      <section aria-label={t('profile.card.robots')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('profile.card.robots')}</span>
        <div role="radiogroup" aria-label={t('profile.card.robots')} className="as-tiles">
          {robots.map(builtInTile)}
        </div>
      </section>
    </div>
  );
}
