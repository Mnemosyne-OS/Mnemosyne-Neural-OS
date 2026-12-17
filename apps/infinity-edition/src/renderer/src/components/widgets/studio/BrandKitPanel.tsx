// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrandKitPanel — choosing, from memory, what a generation must honour.
 *
 * The panel is a picker over the image gallery that already exists: a vault, a
 * category, the pinned ones, and a grid of thumbnails you tick. What is ticked
 * IS the kit — no live filter, no "everything pinned", nothing that could
 * change under the human between two generations (see brandKit.ts).
 *
 * Three states, like every data view in this app: loading, the failure with its
 * reason, or the pictures. The fourth apparent state — an empty vault list —
 * gets a sentence rather than an empty selector, because "no vault holds
 * indexed images" and "this feature is broken" look identical otherwise.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Loader2, Plus, Trash2, Check, PanelTopOpen, X, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { spineHuman } from '../../../lib/theiaFormat';
import {
  activeKit, baseName, makeKit, removeKit, togglePick, updateKit,
  KIT_MAX_PICKS, type BrandKit, type KitState,
} from './brandKit';
import { DEFAULT_COMPOSER_SYSTEM_PROMPT } from './promptComposer';
import { startKitDrag } from './kitDrag';
import { useKitThumbs } from './useKitThumbs';
import { ARRIVAL_STALE_MS, foldArrival, settleArrivals, type Arrival } from './kitArrivals';

interface GalleryImage {
  chronicleId: number;
  filePath: string | null;
  fileName: string;
  thumbDataUrl: string | null;
}

/**
 * One page of candidates. The host caps a page at 96; 48 fills the grid twice
 * over without making the first paint wait on thumbnails nobody scrolled to.
 */
const BROWSE_LIMIT = 48;

export default function BrandKitPanel({
  state, onState, vaults, refsMax, textVaults, onDetach, roomy = false,
}: {
  /** Takes the kit out of the palette into a floating window (doc 92 §30). Absent = already out. */
  onDetach?: () => void;
  /** In its own window: the grid takes the height it is given instead of a fixed strip. */
  roomy?: boolean;
  state: KitState;
  onState: (next: KitState) => void;
  /** Vaults holding INDEXED IMAGES: where the kit's pictures are picked. */
  vaults: Array<{ workspaceId: string; name: string }>;
  /** Every vault, for the WRITTEN charter — the words, not the pictures. A
   *  charter usually lives in notes, which hold no image at all. */
  textVaults: Array<{ id: string; name: string }>;
  /** What the chosen route+model can actually carry. 0 = this door takes none. */
  refsMax: number;
}) {
  const { t } = useI18n();
  const kit = activeKit(state);
  const [images, setImages] = useState<GalleryImage[] | null>(null);
  const [categories, setCategories] = useState<Array<{ spine: string; count: number }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** How many the vault holds under the current filter, in its own words.
   *  Null while unknown: a count we do not have must not render as zero. */
  const [total, setTotal] = useState<number | null>(null);
  /** Narrows what is ALREADY loaded. The host has no name search, so this
   *  never pretends to search the vault: the label says "of the loaded". */
  const [needle, setNeedle] = useState('');

  const browse = kit?.browse ?? { workspaceId: '', spine: '', pinnedOnly: false };
  const { workspaceId, spine, pinnedOnly } = browse;

  /**
   * Loads one page. `offset` 0 replaces, anything else appends.
   *
   * Not wrapped in a liveness flag from a cleanup function: a page that lands
   * after the panel closed simply sets state nobody reads. What it MUST not do
   * is append a page of the previous vault, which is why the offset and the
   * filter travel with the call rather than being read from state inside it.
   */
  const loadPage = useCallback(async function loadPageImpl(offset: number) {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await window.mnemo.theia.galleryImages({
        workspaceId,
        offset,
        limit: BROWSE_LIMIT,
        ...(spine ? { spine } : {}),
        ...(pinnedOnly ? { pinnedOnly: true } : {}),
      });
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'GALLERY_FAILED');
      const data = res.data;
      setImages(prev => (offset === 0 ? data.images : [...(prev ?? []), ...data.images]));
      // The host pays the COUNT on the first page only and answers null after,
      // so a later page must not overwrite the total with nothing.
      if (data.total !== null && data.total !== undefined) setTotal(data.total);
      // The category list rides the unfiltered page only, so keep the last
      // one rather than blanking the pills the moment a filter is applied.
      if (data.categories) setCategories(data.categories);
    } catch (err) {
      console.error('[STUDIO] brand kit browse failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      if (offset === 0) setImages(null);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, spine, pinnedOnly]);

  useEffect(() => {
    if (!workspaceId) { setImages(null); setCategories([]); setError(null); setTotal(null); return; }
    setImages(null);
    setTotal(null);
    void loadPage(0);
  }, [workspaceId, spine, pinnedOnly, loadPage]);

  // ── New pictures in the folder (doc 92 §29) ─────────────────────────────
  // Seen by DocWatch, not in the grid yet: shown as tiles that say so, and
  // the grid reloads itself when the Theia pass over THIS vault lands.
  const vaultName = vaults.find(v => v.workspaceId === workspaceId)?.name ?? '';
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [, setTick] = useState(0);
  const lastReload = useRef(0);

  useEffect(() => { setArrivals([]); }, [workspaceId]);

  useEffect(function followArrivalsAndIndex() {
    if (!workspaceId) return undefined;
    const vault = { workspaceId, name: vaultName };
    const offEvent = window.mnemo?.docwatch?.onEvent?.((evt) => {
      setArrivals(prev => foldArrival(prev, evt, vault, Date.now()));
    });
    const offIndex = window.mnemo?.theia?.onIndexProgress?.((p) => {
      if (!vaultName || p.vaultName !== vaultName) return;
      // Every finished pass, and at most every 3 s while one derives: a grid
      // that waits for the end of 200 pictures shows none of the first 199.
      const now = Date.now();
      if (!p.finished && (p.derived === 0 || now - lastReload.current < 3_000)) return;
      lastReload.current = now;
      void loadPage(0);
    });
    return () => { offEvent?.(); offIndex?.(); };
  }, [workspaceId, vaultName, loadPage]);

  // What the grid now shows is no longer arriving.
  useEffect(() => {
    if (images) setArrivals(prev => settleArrivals(prev, images.map(i => i.filePath)));
  }, [images]);

  // Re-render once in a while so a long wait turns from a spinner into words.
  useEffect(() => {
    if (arrivals.length === 0) return undefined;
    const id = setInterval(() => setTick(n => n + 1), 30_000);
    return () => clearInterval(id);
  }, [arrivals.length]);

  const patchKit = useCallback((next: BrandKit) => onState(updateKit(state, next)), [onState, state]);

  const addKit = useCallback(() => {
    const created = makeKit(t('imageStudio.kit.newName'), Date.now(), {
      workspaceId: vaults[0]?.workspaceId ?? '',
    });
    onState({ ...state, kits: [...state.kits, created], activeId: created.id });
  }, [onState, state, t, vaults]);

  const full = !!kit && kit.picks.length >= KIT_MAX_PICKS;
  const pickThumbs = useKitThumbs(kit ? kit.picks : null);
  const usable = (images ?? []).filter(i => i.filePath);
  const needleLow = needle.trim().toLowerCase();
  const shown = needleLow
    ? usable.filter(i => i.fileName.toLowerCase().includes(needleLow))
    : usable;
  /** More to fetch when the vault says it holds more than we hold. `total`
   *  unknown means we do not offer a button that might load nothing. */
  const hasMore = total !== null && usable.length < total;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {/* Which kit. */}
      <div style={{ display: 'flex', gap: 4 }}>
        <select
          value={state.activeId}
          onChange={e => onState({ ...state, activeId: e.target.value })}
          aria-label={t('imageStudio.kit.select')}
          style={selectStyle}
        >
          <option value="">{t('imageStudio.kit.none')}</option>
          {state.kits.map(k => (
            <option key={k.id} value={k.id}>{k.name} · {k.picks.length}</option>
          ))}
        </select>
        <button onClick={addKit} aria-label={t('imageStudio.kit.add')} style={iconBtn}>
          <Plus size={12} />
        </button>
        {kit && (
          <button
            onClick={() => onState(removeKit(state, kit.id))}
            aria-label={t('imageStudio.kit.remove')}
            style={iconBtn}
          >
            <Trash2 size={12} />
          </button>
        )}
        {onDetach && (
          <button
            onClick={onDetach}
            aria-label={t('imageStudio.kit.detach')}
            title={t('imageStudio.kit.detach')}
            data-testid="kit-detach"
            style={iconBtn}
          >
            <PanelTopOpen size={12} />
          </button>
        )}
      </div>

      {!kit && <p style={hintStyle}>{t('imageStudio.kit.hint')}</p>}

      {kit && (
        <>
          <input
            value={kit.name}
            onChange={e => patchKit({ ...kit, name: e.target.value })}
            aria-label={t('imageStudio.kit.name')}
            style={inputStyle}
          />

          {/* On or off, without unbuilding it. */}
          <label style={rowStyle}>
            <input
              type="checkbox"
              checked={state.enabled}
              onChange={e => onState({ ...state, enabled: e.target.checked })}
            />
            {t('imageStudio.kit.enabled')}
          </label>

          <KitPicks full={full} kit={kit} patchKit={patchKit} pickThumbs={pickThumbs} refsMax={refsMax} t={t} />

          <KitCharter kit={kit} onState={onState} patchKit={patchKit} state={state} t={t} textVaults={textVaults} />

          <KitBrowse categories={categories} kit={kit} patchKit={patchKit} pinnedOnly={pinnedOnly} spine={spine} t={t} vaults={vaults} workspaceId={workspaceId} />

          <KitArrivals arrivals={arrivals} t={t} />

          <KitResults error={error} full={full} hasMore={hasMore} images={images} kit={kit} loadPage={loadPage} loading={loading} needle={needle} needleLow={needleLow} patchKit={patchKit} roomy={roomy} setNeedle={setNeedle} shown={shown} t={t} total={total} usable={usable} workspaceId={workspaceId} />
        </>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '4px 6px', borderRadius: 6, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

const inputStyle: React.CSSProperties = { ...selectStyle, width: '100%', boxSizing: 'border-box' };

const iconBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', padding: '4px 5px', borderRadius: 6, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--text-secondary)',
  cursor: 'pointer',
};

const hintStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4,
  margin: 0, fontSize: 10, lineHeight: 1.4, color: 'var(--text-muted)',
};

const warnStyle: React.CSSProperties = {
  margin: 0, fontSize: 10, lineHeight: 1.4, color: 'var(--accent-warning-text)',
};

const sectionStyle: React.CSSProperties = {
  marginTop: 4, fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)',
};

const removePickStyle: React.CSSProperties = {
  position: 'absolute', top: 2, right: 2, display: 'flex', padding: 2, borderRadius: 4, cursor: 'pointer',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

const gridStyle: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(54px, 1fr))', gap: 4,
  maxHeight: 220, overflowY: 'auto',
};

/** In its own window the grid is the point: bigger tiles, the height it is given. */
const roomyGridStyle: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 6,
};

const footerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
  fontSize: 10, color: 'var(--text-muted)',
};

const thumbStyle: React.CSSProperties = {
  position: 'relative', aspectRatio: '1', padding: 0, borderRadius: 6, overflow: 'hidden',
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--bg-surface)', border: '1.5px solid var(--border-subtle)',
};

const tickStyle: React.CSSProperties = {
  position: 'absolute', right: 2, bottom: 2, display: 'flex', padding: 1, borderRadius: 4,
  background: 'var(--accent)', color: 'var(--bg-panel)',
};

/** What rides: the pictures of the kit, and what the chosen door can carry of them. */
function KitPicks({ full, kit, patchKit, pickThumbs, refsMax, t }: {
  full: boolean;
  kit: BrandKit;
  patchKit: (next: BrandKit) => void;
  pickThumbs: ReturnType<typeof useKitThumbs>;
  refsMax: number;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {/* 1. What rides: the pictures, as pictures. A list of file names
          (« image-1785505235104.png ») said nothing about what was in the
          kit (field 2026-09-30). */}
      <div style={sectionStyle}>
        {t('imageStudio.kit.inKit').replace('{n}', String(kit.picks.length)).replace('{max}', String(KIT_MAX_PICKS))}
      </div>
      {kit.picks.length === 0 ? (
        <p style={hintStyle}>{t('imageStudio.kit.inKitEmpty')}</p>
      ) : (
        <div style={{ ...gridStyle, maxHeight: 'none', overflowY: 'visible' }} data-testid="kit-picks">
          {pickThumbs.map(p => (
            <div
              key={p.filePath}
              title={p.missing ? `${p.name} · ${t('imageStudio.kit.pickMissing')}` : p.name}
              draggable={!p.missing}
              onDragStart={e => startKitDrag(e, p.filePath)}
              style={{
                ...thumbStyle, cursor: p.missing ? 'default' : 'grab',
                border: p.missing ? '1.5px solid var(--accent-warning-text)' : '1.5px solid var(--accent)',
              }}
            >
              {p.thumb
                ? <img src={p.thumb} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : p.missing
                  ? <AlertTriangle size={12} color="var(--accent-warning-text)" />
                  : <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{p.name.slice(0, 8)}</span>}
              <button
                onClick={() => patchKit(togglePick(kit, p))}
                aria-label={t('imageStudio.kit.removePick').replace('{name}', p.name)}
                title={t('imageStudio.kit.removePick').replace('{name}', p.name)}
                style={removePickStyle}
              >
                <X size={9} />
              </button>
            </div>
          ))}
        </div>
      )}
      {full && <p style={hintStyle}>{t('imageStudio.kit.full').replace('{n}', String(KIT_MAX_PICKS))}</p>}
      {/* What this door can actually carry — said here, before a prompt is
          typed, rather than as a refusal at send time. */}
      {refsMax === 0 && <p style={warnStyle}>{t('imageStudio.kit.routeTakesNone')}</p>}
      {refsMax > 0 && kit.picks.length > refsMax && (
        <p style={warnStyle}>{t('imageStudio.kit.overRoute').replace('{n}', String(refsMax))}</p>
      )}
    </>
  );
}

/** The written charter of the kit, folded, and the composer prompt it feeds. */
function KitCharter({ kit, onState, patchKit, state, t, textVaults }: {
  kit: BrandKit;
  onState: (next: KitState) => void;
  patchKit: (next: BrandKit) => void;
  state: KitState;
  t: ReturnType<typeof useI18n>['t'];
  textVaults: Array<{ id: string; name: string }>;
}) {
  return (
    <>
      {/* 2. The WRITTEN charter, folded, its value in the fold's line.
          Declared on the kit, because a kit is a brand: switching kit
          switches the pictures and the words together. */}
      <details open={!!kit.charterVaultId || undefined} style={{ fontSize: 10.5 }}>
        <summary style={{ ...sectionStyle, cursor: 'pointer' }}>
          {t('imageStudio.kit.charter')} · {textVaults.find(v => v.id === kit.charterVaultId)?.name ?? t('imageStudio.kit.charterNone')}
        </summary>
      <select
        value={kit.charterVaultId ?? ''}
        onChange={e => patchKit({ ...kit, charterVaultId: e.target.value })}
        aria-label={t('imageStudio.kit.charter')}
        style={selectStyle}
      >
        <option value="">{t('imageStudio.kit.charterNone')}</option>
        {textVaults.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
      {kit.charterVaultId && (
        <details style={{ fontSize: 10 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
            {t('imageStudio.kit.systemPrompt')}
          </summary>
          <textarea
            value={state.composerSystemPrompt ?? DEFAULT_COMPOSER_SYSTEM_PROMPT}
            onChange={e => onState({ ...state, composerSystemPrompt: e.target.value })}
            aria-label={t('imageStudio.kit.systemPrompt')}
            rows={8}
            style={{ ...inputStyle, marginTop: 4, resize: 'vertical', lineHeight: 1.4 }}
          />
          {/* Back to the shipped one, which also stops the copy from
              silently falling behind when the default improves. */}
          <button
            onClick={() => onState({ ...state, composerSystemPrompt: '' })}
            style={{ ...iconBtn, marginTop: 4, fontSize: 10 }}
          >
            {t('imageStudio.kit.systemPromptReset')}
          </button>
        </details>
      )}
      </details>
    </>
  );
}

/** Where to look for more pictures: the vault, its category, pinned only. */
function KitBrowse({ categories, kit, patchKit, pinnedOnly, spine, t, vaults, workspaceId }: {
  categories: Array<{ spine: string; count: number }>;
  kit: BrandKit;
  patchKit: (next: BrandKit) => void;
  pinnedOnly: boolean;
  spine: string;
  t: ReturnType<typeof useI18n>['t'];
  vaults: Array<{ workspaceId: string; name: string }>;
  workspaceId: string;
}) {
  return (
    <>
      {/* 3. Where to look for more. */}
      <div style={sectionStyle}>{t('imageStudio.kit.browseTitle')}</div>
      {vaults.length === 0 ? (
        // Not an empty selector: "no vault holds indexed images" and "this
        // is broken" must not look the same.
        <p style={warnStyle}>{t('imageStudio.kit.noVault')}</p>
      ) : (
        <select
          value={workspaceId}
          onChange={e => patchKit({ ...kit, browse: { ...kit.browse, workspaceId: e.target.value, spine: '' } })}
          aria-label={t('imageStudio.kit.vault')}
          style={selectStyle}
        >
          <option value="">{t('imageStudio.kit.pickVault')}</option>
          {vaults.map(v => <option key={v.workspaceId} value={v.workspaceId}>{v.name}</option>)}
        </select>
      )}

      {workspaceId && categories.length > 0 && (
        <select
          value={spine}
          onChange={e => patchKit({ ...kit, browse: { ...kit.browse, spine: e.target.value } })}
          aria-label={t('imageStudio.kit.category')}
          style={selectStyle}
        >
          <option value="">{t('imageStudio.kit.allCategories')}</option>
          {categories.map(c => (
            <option key={c.spine} value={c.spine}>{spineHuman(c.spine)} · {c.count}</option>
          ))}
        </select>
      )}

      {workspaceId && (
        <label style={rowStyle}>
          <input
            type="checkbox"
            checked={pinnedOnly}
            onChange={e => patchKit({ ...kit, browse: { ...kit.browse, pinnedOnly: e.target.checked } })}
          />
          {t('imageStudio.kit.pinnedOnly')}
        </label>
      )}
    </>
  );
}

/** The pictures on their way into the vault, waiting to be indexed. */
function KitArrivals({ arrivals, t }: {
  arrivals: Arrival[];
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {arrivals.length > 0 && (
        <div data-testid="kit-arrivals">
          <div style={{ ...hintStyle, marginBottom: 4 }}>
            <Loader2 size={11} className="mnemo-spin" />
            {t('imageStudio.kit.arriving').replace('{n}', String(arrivals.length))}
          </div>
          <div style={gridStyle}>
            {arrivals.map(a => {
              const stale = Date.now() - a.since > ARRIVAL_STALE_MS;
              return (
                <div
                  key={a.filePath}
                  title={stale ? `${a.fileName} · ${t('imageStudio.kit.arrivalWaiting')}` : a.fileName}
                  style={{ ...thumbStyle, cursor: 'default', flexDirection: 'column', gap: 2, borderStyle: 'dashed' }}
                >
                  {stale
                    ? <span style={{ fontSize: 8.5, color: 'var(--text-muted)', textAlign: 'center' }}>{t('imageStudio.kit.arrivalWaiting')}</span>
                    : <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
                  <span style={{ fontSize: 8.5, color: 'var(--text-muted)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 2px' }}>
                    {a.fileName}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

/** Loading, the reason it failed, or the pictures to pick from, with their count and « more ». */
function KitResults({ error, full, hasMore, images, kit, loadPage, loading, needle, needleLow, patchKit, roomy, setNeedle, shown, t, total, usable, workspaceId }: {
  error: string | null;
  full: boolean;
  hasMore: boolean;
  images: GalleryImage[] | null;
  kit: BrandKit;
  loadPage: (offset: number) => Promise<void>;
  loading: boolean;
  needle: string;
  needleLow: string;
  patchKit: (next: BrandKit) => void;
  roomy: boolean;
  setNeedle: Dispatch<SetStateAction<string>>;
  shown: GalleryImage[];
  t: ReturnType<typeof useI18n>['t'];
  total: number | null;
  usable: GalleryImage[];
  workspaceId: string;
}) {
  return (
    <>
      {/* Loading, the reason it failed, or the pictures — never a blank. */}
      {loading && !images && <div style={hintStyle}><Loader2 size={11} className="mnemo-spin" /> {t('common.loading')}</div>}
      {!loading && error && <p style={warnStyle}>{error}</p>}
      {!loading && !error && images?.length === 0 && <p style={hintStyle}>{t('imageStudio.kit.empty')}</p>}
      {!error && images && images.length > 0 && (
        <input
          value={needle}
          onChange={e => setNeedle(e.target.value)}
          placeholder={t('imageStudio.kit.filterLoaded')}
          aria-label={t('imageStudio.kit.filterLoaded')}
          style={{ ...inputStyle, cursor: 'text' }}
        />
      )}
      <KitImageGrid error={error} full={full} images={images} kit={kit} patchKit={patchKit} roomy={roomy} shown={shown} workspaceId={workspaceId} />
      {!error && images && images.length > 0 && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>{t('imageStudio.kitDragHint')}</div>
      )}
      <KitResultsFooter error={error} hasMore={hasMore} images={images} loadPage={loadPage} loading={loading} needleLow={needleLow} shown={shown} t={t} total={total} usable={usable} />
    </>
  );
}

/** The loaded pictures: a press puts one in the kit or takes it out; each one can be dragged onto the board. */
function KitImageGrid({ error, full, images, kit, patchKit, roomy, shown, workspaceId }: {
  error: string | null; full: boolean; images: GalleryImage[] | null; kit: BrandKit; patchKit: (next: BrandKit) => void;
  roomy: boolean; shown: GalleryImage[]; workspaceId: string;
}) {
  return (
    <>
      {!error && images && images.length > 0 && (
        <div style={roomy ? roomyGridStyle : gridStyle}>
          {shown.map(img => {
            const filePath = img.filePath as string;
            const picked = kit.picks.some(p => p.filePath === filePath);
            return (
              <button
                key={img.chronicleId}
                data-testid={`kit-image-${img.chronicleId}`}
                // Dragged onto the board, it becomes a plane (doc 92 §28).
                draggable
                onDragStart={e => startKitDrag(e, filePath)}
                onClick={() => patchKit(togglePick(kit, {
                  filePath, name: baseName(filePath) || img.fileName, workspaceId,
                }))}
                title={img.fileName}
                aria-pressed={picked}
                aria-label={img.fileName}
                style={{
                  ...thumbStyle,
                  border: picked ? '1.5px solid var(--accent)' : '1.5px solid var(--border-subtle)',
                  // At the cap, the ones not chosen stop inviting a click
                  // that would do nothing.
                  opacity: !picked && full ? 0.4 : 1,
                }}
              >
                {img.thumbDataUrl
                  ? <img src={img.thumbDataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{img.fileName.slice(0, 8)}</span>}
                {picked && (
                  <span style={tickStyle}><Check size={10} /></span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** How many are shown, of the loaded or of the vault, and « more » when the vault holds more. */
function KitResultsFooter({ error, hasMore, images, loadPage, loading, needleLow, shown, t, total, usable }: {
  error: string | null; hasMore: boolean; images: GalleryImage[] | null; loadPage: (offset: number) => Promise<void>; loading: boolean;
  needleLow: string; shown: GalleryImage[]; t: ReturnType<typeof useI18n>['t']; total: number | null; usable: GalleryImage[];
}) {
  return (
    <>
      {!error && images && images.length > 0 && (
        <div style={footerStyle}>
          <span>
            {/* Two different sentences, because they answer two different
                questions. Without a filter: what is on screen out of what
                the vault holds (a grid that stops at 48 with no number
                reads as "that is all there is"). WITH one: out of what is
                LOADED, because the filter never touched the vault and
                "1 of 130" would claim it did. */}
            {needleLow
              ? t('imageStudio.kit.filteredOf')
                .replace('{n}', String(shown.length))
                .replace('{l}', String(usable.length))
              : t('imageStudio.kit.shownOf')
                .replace('{n}', String(shown.length))
                .replace('{t}', total === null ? '?' : String(total))}
          </span>
          {hasMore && (
            <button
              onClick={() => { void loadPage(usable.length); }}
              disabled={loading}
              style={{ ...iconBtn, opacity: loading ? 0.5 : 1 }}
            >
              {loading
                ? <Loader2 size={11} className="mnemo-spin" />
                : t('imageStudio.kit.more')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
