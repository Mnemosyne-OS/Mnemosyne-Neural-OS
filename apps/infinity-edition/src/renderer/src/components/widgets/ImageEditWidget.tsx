// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageEditWidget — the gallery's edit room (doc 86 §13, field 2026-08-24:
 * « clic droit modifier, ça ouvre un widget à part ; si plusieurs photos
 * sélectionnées, ça ouvre une pellicule et ça permet de modifier tout d'un
 * coup ou une à une »).
 *
 * A separate canvas widget (fresh instance per open, the viewer convention):
 * the selection rides in as a FILMSTRIP; a scope switch decides whether each
 * write lands on THIS image or the whole strip. Description, category
 * (spine), star rating and pin all go through theia:imageMetaSet — spine
 * writes are journaled and human-asserted (the zero-shot pass keeps off).
 * Every settled write broadcasts `mnemo:images-meta-changed` so the gallery's
 * cells and filters follow without a reload.
 */
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { Loader2, Pin, Star } from 'lucide-react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout as withTimeout } from '../../lib/ipcTimeout';
import { categoryIdForLabel, fmtBytes, fmtCreated, labelForSpineId, spineHuman, spineIdOfLabel } from '../../lib/theiaFormat';

export interface EditItem { chronicleId: number; fileName: string; filePath: string | null }

type ImageMetaData = NonNullable<Awaited<ReturnType<typeof window.mnemo.theia.imageMeta>>['data']>;
type T = ReturnType<typeof useI18n>['t'];
type MetaPatch = Parameters<typeof window.mnemo.theia.imageMetaSet>[0]['patch'];

// The room's look: plain values, the same on every render.
const label: React.CSSProperties = { fontSize: 9.5, letterSpacing: 0.5, textTransform: 'uppercase', color: 'var(--text-muted)' };
const value: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-primary)' };
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '6px 9px', borderRadius: 8, fontSize: 11.5,
  background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', outline: 'none',
};
const smallBtn = (disabled: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7,
  cursor: disabled ? 'default' : 'pointer', fontSize: 11, alignSelf: 'flex-start',
  background: disabled ? 'var(--bg-surface)' : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
  border: `1px solid ${disabled ? 'var(--border-subtle)' : 'var(--accent-violet, #7c4dff)'}`,
  color: disabled ? 'var(--text-muted)' : 'var(--text-primary)',
});
const scopeBtn = (active: boolean): React.CSSProperties => ({
  padding: '3px 10px', borderRadius: 999, cursor: 'pointer', fontSize: 10.5,
  background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'transparent',
  border: `1px solid ${active ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
  color: 'var(--text-primary)',
});

interface Props extends Omit<WidgetShellProps, 'title' | 'icon' | 'children'> {
  workspaceId: string;
  items: EditItem[];
}

export default function ImageEditWidget({ workspaceId, items, ...shell }: Props) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  /** 'one' = the current image; 'all' = the whole filmstrip. */
  const [scope, setScope] = useState<'one' | 'all'>('one');
  const [meta, setMeta] = useState<ImageMetaData | 'error' | null>(null);
  const [descDraft, setDescDraft] = useState('');
  const [spineDraft, setSpineDraft] = useState('');
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const current = items[Math.min(index, items.length - 1)] ?? null;

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 2_500);
    return () => clearTimeout(timer);
  }, [note]);

  // Filmstrip thumbs: the stored WebP derivatives, one batch (thumbDataUrls
  // never ride the layout file — the imagePaths lesson).
  useEffect(function loadThumbs() {
    let alive = true;
    void (async () => {
      try {
        const res = await withTimeout(window.mnemo.theia.thumbs({
          items: items.map(i => ({ workspaceId, chronicleId: i.chronicleId })),
        }), 'theia.thumbs');
        if (!alive || !res?.success || !res.data) return;
        const map: Record<number, string> = {};
        for (const [key, dataUrl] of Object.entries(res.data.thumbs)) {
          const id = Number(key.split(':').pop());
          if (Number.isInteger(id)) map[id] = dataUrl;
        }
        setThumbs(map);
      } catch (err) {
        console.warn('[ImageEdit] thumbs load failed (name chips stand in):', err);
      }
    })();
    return () => { alive = false; };
  }, [workspaceId, items]);

  const currentId = current?.chronicleId ?? null;
  const loadMeta = useCallback(async function readMeta() {
    if (currentId == null) return;
    setMeta(null);
    try {
      const res = await withTimeout(
        window.mnemo.theia.imageMeta({ workspaceId, chronicleId: currentId }), 'imageMeta');
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'imageMeta failed');
      setMeta(res.data);
      setDescDraft(res.data.description ?? '');
      setSpineDraft('');
    } catch (err) {
      console.warn('[ImageEdit] meta load failed:', err);
      setMeta('error');
    }
  }, [workspaceId, currentId]);

  useEffect(() => { void loadMeta(); }, [loadMeta]);

  const subjectIds = scope === 'all' ? items.map(i => i.chronicleId) : current ? [current.chronicleId] : [];

  const write = async (
    patch: MetaPatch,
    spineChanged = false,
  ) => {
    if (busy || subjectIds.length === 0) return;
    setBusy(true);
    try {
      const res = await withTimeout(window.mnemo.theia.imageMetaSet({
        workspaceId, chronicleIds: subjectIds, patch,
      }), 'imageMetaSet');
      if (!res?.success || !res.data) {
        throw new Error(res?.error === 'EMPTY_SPINE_LABEL' ? t('theia.gallery.dSpineEmpty') : (res?.error ?? 'imageMetaSet failed'));
      }
      setNote(t('theia.gallery.dSaved'));
      window.dispatchEvent(new CustomEvent('mnemo:images-meta-changed', {
        detail: { workspaceId, ids: subjectIds, patch, spineChanged },
      }));
      await loadMeta();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const applySpine = () => {
    const typed = spineDraft.trim();
    if (!typed) return;
    // A name shown translated (« teapot ») means the bank category (THEIERE):
    // sent as the words main folds back to it, or it would make a second one.
    const id = categoryIdForLabel(typed);
    void write({ spineLabel: spineIdOfLabel(typed) === id ? typed : labelForSpineId(id) }, true);
  };


  const m = meta !== null && meta !== 'error' ? meta : null;
  const ext = current?.fileName.includes('.') ? `.${current.fileName.split('.').pop()}` : '—';

  return (
    <WidgetShell
      {...shell}
      icon="✎"
      title={t('theia.gallery.editTitle').toUpperCase()}
      initW={620} initH={560} minW={420} minH={380}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 10, padding: 12 }}>
        {/* Scope — « tout d'un coup ou une à une » */}
        {items.length > 1 && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button onClick={() => setScope('one')} style={scopeBtn(scope === 'one')}>{t('theia.gallery.scopeOne')}</button>
            <button onClick={() => setScope('all')} style={scopeBtn(scope === 'all')}>
              {t('theia.gallery.scopeAll').replace('{n}', String(items.length))}
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, flex: 1, minHeight: 0 }}>
          {/* Preview + facts */}
          <EditFacts current={current} ext={ext} loadMeta={loadMeta} m={m} meta={meta} t={t} thumbs={thumbs} />

          {/* The human layer */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
            <EditCategory applySpine={applySpine} busy={busy} m={m} setSpineDraft={setSpineDraft} spineDraft={spineDraft} t={t} />

            <EditRating busy={busy} m={m} t={t} write={write} />

            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div style={{ ...label, marginBottom: 4 }}>{t('theia.gallery.dDesc')}</div>
              <textarea
                value={descDraft}
                onChange={e => setDescDraft(e.target.value)}
                placeholder={t('theia.gallery.dDescPh')}
                style={{ ...inputStyle, resize: 'none', flex: 1, minHeight: 60, fontFamily: 'inherit' }}
              />
              <button
                onClick={() => { void write({ description: descDraft }); }}
                disabled={busy || (scope === 'one' && descDraft === (m?.description ?? ''))}
                style={{ ...smallBtn(busy || (scope === 'one' && descDraft === (m?.description ?? ''))), marginTop: 6 }}
              >{t('theia.gallery.dSave')}</button>
            </div>
            {note && <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{note}</div>}
          </div>
        </div>

        {/* Filmstrip — the selection, one click to switch subject */}
        {items.length > 1 && (
          <EditFilmstrip index={index} items={items} setIndex={setIndex} thumbs={thumbs} />
        )}
      </div>
    </WidgetShell>
  );
}

/** The left column: the name, the picture (or its name), the reading states and the facts. */
function EditFacts({ current, ext, loadMeta, m, meta, t, thumbs }: {
  current: EditItem | null;
  ext: string;
  loadMeta: () => Promise<void>;
  m: ImageMetaData | null;
  meta: ImageMetaData | 'error' | null;
  t: T;
  thumbs: Record<number, string>;
}) {
  return (
    <div style={{ width: 220, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {current?.fileName ?? '—'}
      </div>
      {current && thumbs[current.chronicleId] ? (
        <img src={thumbs[current.chronicleId]} alt={current.fileName} style={{ width: '100%', borderRadius: 8, display: 'block' }} />
      ) : (
        <div style={{ height: 120, borderRadius: 8, background: 'var(--bg-void, rgba(0,0,0,0.2))', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 11 }}>
          {current?.fileName ?? '—'}
        </div>
      )}
      {meta === null && <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
      {meta === 'error' && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {t('theia.loadError')}{' '}
          <button onClick={() => { void loadMeta(); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', textDecoration: 'underline', fontSize: 11, padding: 0 }}>
            {t('theia.retry')}
          </button>
        </div>
      )}
      {m && (
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px', alignItems: 'baseline' }}>
          <span style={label}>{t('theia.gallery.dExt')}</span><span style={value}>{ext}</span>
          <span style={label}>{t('theia.gallery.dSize')}</span><span style={value}>{fmtBytes(m.sizeBytes)}</span>
          <span style={label}>{t('theia.gallery.dDims')}</span>
          <span style={value}>{m.width != null && m.height != null ? `${m.width} × ${m.height}` : '—'}</span>
          <span style={label}>{t('theia.gallery.dAdded')}</span><span style={value}>{fmtCreated(m.createdAt)}</span>
        </div>
      )}
    </div>
  );
}

/** The category: what it is now, whether a human said so, and the field to change it. */
function EditCategory({ applySpine, busy, m, setSpineDraft, spineDraft, t }: {
  applySpine: () => void;
  busy: boolean;
  m: ImageMetaData | null;
  setSpineDraft: Dispatch<SetStateAction<string>>;
  spineDraft: string;
  t: T;
}) {
  return (
    <div>
      <div style={{ ...label, marginBottom: 4 }}>
        {t('theia.gallery.dCategory')}
        {m?.spineAsserted && <span style={{ marginLeft: 6, color: 'var(--accent-success-text, #7dd3a0)', textTransform: 'none', letterSpacing: 0 }}>{t('theia.gallery.dAsserted')}</span>}
      </div>
      <div style={{ ...value, marginBottom: 6 }}>{m ? spineHuman(m.spine) : '—'}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={spineDraft}
          onChange={e => setSpineDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') applySpine(); }}
          placeholder={t('theia.gallery.dCategoryPh')}
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
        />
        <button onClick={applySpine} disabled={busy || !spineDraft.trim()} style={smallBtn(busy || !spineDraft.trim())}>
          {busy && <Loader2 size={11} className="mnemo-spin" />}
          {t('theia.gallery.dApply')}
        </button>
      </div>
    </div>
  );
}

/** The five stars and the pin. */
function EditRating({ busy, m, t, write }: {
  busy: boolean;
  m: ImageMetaData | null;
  t: T;
  write: (patch: MetaPatch, spineChanged?: boolean) => Promise<void>;
}) {
  return (
    <div>
      <div style={{ ...label, marginBottom: 4 }}>{t('theia.gallery.dRating')}</div>
      <div style={{ display: 'flex', gap: 2 }}>
        {[1, 2, 3, 4, 5].map(n => {
          const active = m?.rating != null && n <= m.rating;
          return (
            <button
              key={n}
              disabled={busy || !m}
              onClick={() => { void write({ rating: m?.rating === n ? null : n }); }}
              title={`${n}`}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: active ? 'var(--accent-warning-text, #e5c07b)' : 'var(--text-muted)' }}
            ><Star size={18} fill={active ? 'currentColor' : 'none'} /></button>
          );
        })}
        <span style={{ flex: 1 }} />
        <button
          disabled={busy || !m}
          onClick={() => { void write({ pinned: !(m?.pinned ?? false) }); }}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 8,
            cursor: 'pointer', fontSize: 11,
            background: m?.pinned ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'var(--bg-surface)',
            border: `1px solid ${m?.pinned ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
            color: 'var(--text-primary)',
          }}
        >
          <Pin size={12} fill={m?.pinned ? 'currentColor' : 'none'} />
          {m?.pinned ? t('theia.gallery.dPinned') : t('theia.gallery.dPin')}
        </button>
      </div>
    </div>
  );
}

/** The filmstrip: the selection, one click to switch subject. */
function EditFilmstrip({ index, items, setIndex, thumbs }: {
  index: number;
  items: EditItem[];
  setIndex: Dispatch<SetStateAction<number>>;
  thumbs: Record<number, string>;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingTop: 4, flexShrink: 0 }}>
      {items.map((it, i) => (
        <button
          key={it.chronicleId}
          onClick={() => { setIndex(i); }}
          title={it.fileName}
          style={{
            width: 52, height: 52, flexShrink: 0, padding: 0, borderRadius: 7, overflow: 'hidden',
            cursor: 'pointer', background: 'var(--bg-void, rgba(0,0,0,0.25))',
            border: `2px solid ${i === index ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
          }}
        >
          {thumbs[it.chronicleId] ? (
            <img src={thumbs[it.chronicleId]} alt={it.fileName} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />
          ) : (
            <span style={{ fontSize: 8.5, color: 'var(--text-muted)', padding: 2, display: 'block', overflow: 'hidden' }}>{it.fileName}</span>
          )}
        </button>
      ))}
    </div>
  );
}
