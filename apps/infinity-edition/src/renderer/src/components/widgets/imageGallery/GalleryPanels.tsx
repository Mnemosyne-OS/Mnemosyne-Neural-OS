// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The bars and panels above the image gallery's grid (doc 86 §13): the vault
 * pills and toolbar, the filter row, the category rename panel, the
 * new-arrival chip, the selection bar, the add-folder panel and the drop hint.
 * Drawn by ImageGalleryWidget, which owns every state they show.
 */
import type { Dispatch, SetStateAction } from 'react';
import { FolderOpen, Globe, Images, ImagePlus, Loader2, MessageSquareShare, Pin, Plus, RefreshCw, Search, Star, Trash2, Sparkles } from 'lucide-react';
import EngineSetupPanel from '../../ui/EngineSetupPanel';
import { DROP_ACCENT, DROP_TINT } from '../../ui/dropZoneStyle';
import { spineHuman } from '../../../lib/theiaFormat';
import { surfaceBtn, type AddState, type GalleryCategory, type GalleryFilter, type GalleryVault } from './galleryTypes';

type T = (key: string) => string;

/** Drop-to-import overlay — an OS file dragged over the widget; the displayed vault is the target. */
export function GalleryDropHint({ vaultName, t }: { vaultName: string; t: T }) {
  return (
    <div style={{
      position: 'absolute', inset: 8, zIndex: 36, borderRadius: 12,
      // The same accent and tint the drop zones use: three hand-written
      // copies of this colour are how one gesture came to look like
      // three features (components/ui/FileDropZone).
      border: `2px dashed ${DROP_ACCENT}`,
      background: DROP_TINT,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none', fontSize: 13, fontWeight: 600, textAlign: 'center', padding: 16,
      color: 'var(--text-primary)',
    }}>
      {t('theia.gallery.dropHint').replace('{vault}', vaultName)}
    </div>
  );
}

/** One vault pill: its name, its count, and what it still owes to Theia. */
function VaultPill({ v, on, onChoose, t }: { v: GalleryVault; on: boolean; onChoose: (workspaceId: string) => void; t: T }) {
  return (
    <button
      onClick={() => onChoose(v.workspaceId)}
      style={{
        display: 'flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 999,
        cursor: 'pointer', fontSize: 11,
        background: on
          ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)'
          : 'var(--bg-surface)',
        border: `1px solid ${on ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
        color: 'var(--text-primary)',
      }}
    >
      {v.name}
      <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{v.count}</span>
      {(v.pending ?? 0) > 0 && (
        <span
          data-testid={`gallery-pending-${v.workspaceId}`}
          title={t('theia.gallery.pendingHint')}
          style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)', fontSize: 10 }}
        >
          <Loader2 size={10} className="mnemo-spin" />
          {t('theia.gallery.pending').replace('{n}', String(v.pending))}
        </span>
      )}
    </button>
  );
}

/** The add-folder toggle and the two icon buttons that close the toolbar. */
function ToolbarTail({ adding, onPickFolder, onCloseAdding, onRefresh, t }: {
  adding: boolean; onPickFolder: () => Promise<void>; onCloseAdding: () => void; onRefresh: () => void; t: T;
}) {
  return (
    <>
      <button
        onClick={() => { if (!adding) void onPickFolder(); else onCloseAdding(); }}
        title={t('theia.gallery.addFolder')}
        style={surfaceBtn}
      ><Plus size={12} /> {t('theia.gallery.addFolder')}</button>
      <button
        onClick={() => { void window.mnemo.capture.browserOpen(); }}
        title={t('capture.browserBtn')}
        style={{ ...surfaceBtn, padding: 5, position: 'relative' }}
      >
        <Globe size={12} />
        {/* Product badge, not copy — the GPU-chip precedent (EngineSetupPanel). */}
        <span style={{
          position: 'absolute', top: -7, right: -10, fontSize: 7.5, fontWeight: 700,
          letterSpacing: 0.5, padding: '1px 4px', borderRadius: 5, lineHeight: 1.4,
          background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)',
          border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--text-primary)',
        }}>BETA</span>
      </button>
      <button
        onClick={onRefresh}
        title={t('theia.gallery.refresh')}
        style={{ ...surfaceBtn, padding: 5, color: 'var(--text-muted)' }}
      ><RefreshCw size={12} /></button>
    </>
  );
}

/** Vault pills — only vaults that hold images — and the gallery's toolbar. */
export function GalleryPillRow({ vaults, selected, pendingVaults, seekQuery, onSeek, busyOp, adding, onChooseVault, onImportPhotos, onPickFolder, onCloseAdding, onRefresh, t }: {
  vaults: GalleryVault[] | null;
  selected: string | null;
  pendingVaults: string[];
  seekQuery: string;
  onSeek: (query: string) => void;
  busyOp: boolean;
  adding: boolean;
  onChooseVault: (workspaceId: string) => void;
  onImportPhotos: () => Promise<void>;
  onPickFolder: () => Promise<void>;
  onCloseAdding: () => void;
  onRefresh: () => void;
  t: T;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '8px 12px', alignItems: 'center' }}>
      {vaults === null && <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
      {vaults?.map(v => (
        <VaultPill key={v.workspaceId} v={v} on={selected === v.workspaceId} onChoose={onChooseVault} t={t} />
      ))}
      {/* Newborn vaults — created seconds ago, not counted yet */}
      {pendingVaults.map(n => (
        <span
          key={`pending-${n}`}
          title={t('theia.gallery.incoming')}
          style={{
            display: 'flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 999,
            fontSize: 11, background: 'transparent',
            border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)',
          }}
        >
          <Loader2 size={11} className="mnemo-spin" /> {n}
        </span>
      ))}
      <span style={{ flex: 1 }} />
      <label style={{ ...surfaceBtn, cursor: 'text', padding: '3px 8px', minWidth: 150, flex: '0 1 220px' }}>
        <Search size={12} style={{ color: 'var(--text-muted)', flex: '0 0 auto' }} />
        <input
          value={seekQuery}
          onChange={(e) => onSeek(e.target.value)}
          placeholder={t('explorer.seekPlaceholder')}
          aria-label={t('explorer.seekPlaceholder')}
          style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: 11 }}
        />
      </label>
      {/* [doc 68] The studio is NOT gated on a selected vault: generating
          needs no vault, and choosing where an image lands is the studio's
          own decision to offer, later, once there is something to keep. */}
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('mnemo:open-image-studio'))}
        title={t('imageStudio.title')}
        style={surfaceBtn}
      ><Sparkles size={12} /> {t('imageStudio.title')}</button>
      {selected && (
        <button
          onClick={() => { void onImportPhotos(); }}
          disabled={busyOp}
          title={t('theia.gallery.addPhotos')}
          style={surfaceBtn}
        ><ImagePlus size={12} /> {t('theia.gallery.addPhotos')}</button>
      )}
      <ToolbarTail adding={adding} onPickFolder={onPickFolder} onCloseAdding={onCloseAdding} onRefresh={onRefresh} t={t} />
    </div>
  );
}

/** A category pill: click filters (again clears), right-click opens the rename panel. */
function CategoryPill({ c, on, onPick, onEdit, t }: {
  c: GalleryCategory; on: boolean; onPick: (spine: string | null) => void; onEdit: (spine: string) => void; t: T;
}) {
  return (
    <button
      onClick={() => onPick(on ? null : c.spine)}
      onContextMenu={(e) => {
        e.preventDefault();
        onEdit(c.spine);
      }}
      title={t('theia.gallery.catEditHint')}
      style={{
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '2px 9px', borderRadius: 999, cursor: 'pointer', fontSize: 10.5,
        background: on
          ? 'color-mix(in srgb, var(--accent-cyan, #4dd0e1) 16%, transparent)' : 'transparent',
        border: `1px solid ${on ? 'var(--accent-cyan, #4dd0e1)' : 'var(--border-subtle)'}`,
        color: 'var(--text-secondary)',
      }}
    >
      {spineHuman(c.spine)}
      <span style={{ color: 'var(--text-muted)', fontSize: 9.5 }}>{c.count}</span>
    </button>
  );
}

/** « All » and the category pills (emergent spines). */
function CategoryPills({ categories, filter, setCategory, onEdit, t }: {
  categories: GalleryCategory[] | null; filter: GalleryFilter; setCategory: (spine: string | null) => void; onEdit: (spine: string) => void; t: T;
}) {
  return (
    <>
      <button
        onClick={() => setCategory(null)}
        style={{
          padding: '2px 9px', borderRadius: 999, cursor: 'pointer', fontSize: 10.5,
          background: filter.spine === null
            ? 'color-mix(in srgb, var(--accent-cyan, #4dd0e1) 16%, transparent)' : 'transparent',
          border: `1px solid ${filter.spine === null ? 'var(--accent-cyan, #4dd0e1)' : 'var(--border-subtle)'}`,
          color: 'var(--text-primary)',
        }}
      >{t('theia.gallery.allCategories')}</button>
      {(categories ?? []).map(c => (
        <CategoryPill key={c.spine} c={c} on={filter.spine === c.spine} onPick={setCategory} onEdit={onEdit} t={t} />
      ))}
    </>
  );
}

/** Pinned filter, star threshold and thumbnail zoom: the filter row's right end. */
function FilterTools({ filter, setFilter, cellSize, setCellSize, t }: {
  filter: GalleryFilter; setFilter: Dispatch<SetStateAction<GalleryFilter>>; cellSize: number; setCellSize: (size: number) => void; t: T;
}) {
  return (
    <>
      {/* Pinned filter — the pin icons' counterpart */}
      <button
        onClick={() => setFilter(f => ({ ...f, pinned: !f.pinned }))}
        title={t('theia.gallery.filterPinned')}
        style={{
          display: 'flex', alignItems: 'center', gap: 4,
          padding: '2px 9px', borderRadius: 999, cursor: 'pointer', fontSize: 10.5,
          background: filter.pinned
            ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'transparent',
          border: `1px solid ${filter.pinned ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
          color: 'var(--text-secondary)',
        }}
      ><Pin size={10} fill={filter.pinned ? 'currentColor' : 'none'} /> {t('theia.gallery.filterPinned')}</button>
      {/* Star threshold — click ★n = rated ≥ n, click the same to clear */}
      <span style={{ display: 'flex', alignItems: 'center', gap: 0 }} title={t('theia.gallery.dRating')}>
        {[1, 2, 3, 4, 5].map(n => {
          const active = filter.stars != null && n <= filter.stars;
          return (
            <button
              key={n}
              onClick={() => setFilter(f => ({ ...f, stars: f.stars === n ? null : n }))}
              title={`≥ ${n}`}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 1, color: active ? 'var(--accent-warning-text, #e5c07b)' : 'var(--text-muted)' }}
            ><Star size={12} fill={active ? 'currentColor' : 'none'} /></button>
          );
        })}
      </span>
      {/* Thumbnail zoom — the grid re-flows, nothing reloads */}
      <span style={{ display: 'flex', alignItems: 'center', gap: 5 }} title={t('theia.gallery.cellSize')}>
        <Images size={10} style={{ color: 'var(--text-muted)' }} />
        <input
          type="range"
          min={84} max={220} step={8}
          value={cellSize}
          onChange={e => setCellSize(Number(e.target.value))}
          aria-label={t('theia.gallery.cellSize')}
          style={{ width: 74, accentColor: 'var(--accent-violet, #7c4dff)' }}
        />
        <Images size={15} style={{ color: 'var(--text-muted)' }} />
      </span>
    </>
  );
}

/** Filter row — category pills (emergent spines) + pinned + star threshold + zoom. */
export function GalleryFilterRow({ categories, filter, setFilter, setCategory, onEditCategory, cellSize, setCellSize, t }: {
  categories: GalleryCategory[] | null;
  filter: GalleryFilter;
  setFilter: Dispatch<SetStateAction<GalleryFilter>>;
  setCategory: (spine: string | null) => void;
  onEditCategory: (spine: string) => void;
  cellSize: number;
  setCellSize: (size: number) => void;
  t: T;
}) {
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', padding: '0 12px 8px', alignItems: 'center' }}>
      {/* A category filter on screen always has its way back: « All » is
          drawn while one is on, even before (or without) the pills. */}
      {((categories?.length ?? 0) > 0 || filter.spine !== null) && (
        <CategoryPills categories={categories} filter={filter} setCategory={setCategory} onEdit={onEditCategory} t={t} />
      )}
      <span style={{ flex: 1 }} />
      <FilterTools filter={filter} setFilter={setFilter} cellSize={cellSize} setCellSize={setCellSize} t={t} />
    </div>
  );
}

/** Category rename/merge — right-click a pill opens this (doc 86 §11). */
export function CategoryEditPanel({ catEdit, setCatEdit, mergeTarget, catBusy, onApply, t }: {
  catEdit: { spine: string; draft: string };
  setCatEdit: (edit: { spine: string; draft: string } | null) => void;
  mergeTarget: GalleryCategory | null;
  catBusy: boolean;
  onApply: () => Promise<void>;
  t: T;
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, margin: '0 12px 8px', padding: '8px 10px',
      borderRadius: 9, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
    }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
        {t('theia.gallery.catRenameTitle').replace('{name}', spineHuman(catEdit.spine))}
      </span>
      <input
        value={catEdit.draft}
        onChange={e => setCatEdit({ ...catEdit, draft: e.target.value })}
        onKeyDown={e => {
          if (e.key === 'Enter') void onApply();
          if (e.key === 'Escape') setCatEdit(null);
        }}
        placeholder={t('theia.gallery.dCategoryPh')}
        autoFocus
        style={{
          flex: 1, minWidth: 0, padding: '5px 9px', borderRadius: 7, fontSize: 11.5,
          background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)', outline: 'none',
        }}
      />
      {mergeTarget ? (
        <span style={{ fontSize: 10.5, color: 'var(--accent-warning-text, #e5c07b)', whiteSpace: 'nowrap' }}>
          {t('theia.gallery.catMergeHint').replace('{name}', spineHuman(mergeTarget.spine)).replace('{n}', String(mergeTarget.count))}
        </span>
      ) : null}
      <button
        onClick={() => { void onApply(); }}
        disabled={catBusy || !catEdit.draft.trim()}
        style={{ ...surfaceBtn, fontSize: 11, ...(catBusy ? { color: 'var(--text-muted)' } : {}) }}
      >
        {catBusy && <Loader2 size={11} className="mnemo-spin" />}
        {t('theia.gallery.dApply')}
      </button>
      <button onClick={() => setCatEdit(null)} style={{ ...surfaceBtn, padding: '4px 8px', color: 'var(--text-muted)' }}>×</button>
    </div>
  );
}

/** New-arrival chip — images landed while the user was scrolled deep. */
export function NewArrivalsChip({ count, onShow, t }: { count: number; onShow: () => void; t: T }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', margin: '0 12px 8px' }}>
      <button
        onClick={onShow}
        style={{
          padding: '3px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 11,
          background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
          border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--text-primary)',
        }}
      >↑ {t('theia.gallery.newImages').replace('{n}', String(count))}</button>
    </div>
  );
}

/** Selection toolbar — appears with a selection, the ops' home. */
export function SelectionBar({ count, busyOp, onSend, onDelete, onClear, t }: {
  count: number; busyOp: boolean; onSend: () => void; onDelete: () => void; onClear: () => void; t: T;
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, margin: '0 12px 8px', padding: '6px 10px',
      borderRadius: 9, fontSize: 11,
      background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)',
      border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
    }}>
      <span>{t('theia.gallery.selectedCount').replace('{n}', String(count))}</span>
      <span style={{ flex: 1 }} />
      <button onClick={onSend} title={t('theia.gallery.ctxSendChat')} style={{ ...surfaceBtn, fontSize: 10.5, padding: '3px 8px' }}><MessageSquareShare size={11} /> {t('theia.gallery.ctxSendChat')}</button>
      <button onClick={onDelete} disabled={busyOp} title={t('theia.gallery.ctxDelete')} style={{ ...surfaceBtn, fontSize: 10.5, padding: '3px 8px', color: 'var(--accent-danger-text, #e58b8b)' }}><Trash2 size={11} /> {t('theia.gallery.ctxDelete')}</button>
      <button onClick={onClear} title={t('theia.gallery.refresh')} style={{ ...surfaceBtn, fontSize: 10.5, padding: '3px 7px', color: 'var(--text-muted)' }}>×</button>
    </div>
  );
}

/**
 * The add-folder form: the name and « create and index ». Called as a function,
 * not drawn as an element, so its row stays the same DOM node as the phases
 * before and after it (React keeps a node only when its place and type match).
 */
function addFolderForm({ adding, setAdding, onCreate, createDisabled, t }: {
  adding: AddState; setAdding: Dispatch<SetStateAction<AddState | null>>; onCreate: () => Promise<void>; createDisabled: boolean; t: T;
}) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <input
        value={adding.name}
        onChange={e => setAdding({ ...adding, name: e.target.value })}
        onKeyDown={e => { if (e.key === 'Enter') void onCreate(); }}
        placeholder={t('theia.gallery.addName')}
        style={{
          flex: 1, padding: '6px 10px', borderRadius: 8, fontSize: 12,
          background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)', outline: 'none',
        }}
      />
      <button
        onClick={() => void onCreate()}
        disabled={createDisabled}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8,
          cursor: adding.phase === 'busy' ? 'wait' : 'pointer', fontSize: 12,
          // Disabled = dimmed TOKENS, never opacity on text (it
          // multiplies the token's own alpha below contrast).
          background: createDisabled
            ? 'var(--bg-surface)'
            : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)',
          border: `1px solid ${createDisabled ? 'var(--border-subtle)' : 'var(--accent-violet, #7c4dff)'}`,
          color: createDisabled ? 'var(--text-muted)' : 'var(--text-primary)',
        }}
      >
        {adding.phase === 'busy' && <Loader2 size={12} className="mnemo-spin" />}
        {t('theia.gallery.addCreate')}
      </button>
    </div>
  );
}

/** What the add-folder panel shows for its phase. */
function AddFolderPhase({ adding, setAdding, onCreate, createDisabled, t }: {
  adding: AddState; setAdding: Dispatch<SetStateAction<AddState | null>>; onCreate: () => Promise<void>; createDisabled: boolean; t: T;
}) {
  return adding.phase === 'done' ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-primary)' }}>
      <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
      {t('theia.gallery.addDone')}
    </div>
  ) : adding.phase === 'slow' ? (
    <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.5 }}>
      {t('theia.gallery.addStillWorking')}
    </div>
  ) : adding.phase === 'needsSetup' ? (
    // The engine is installable right here (field 2026-08-24) — the
    // walk to Settings was the dead-end this panel closes. Once
    // green, the form re-arms and « Créer et indexer » proceeds.
    <EngineSetupPanel
      needImages
      onAllReady={() => setAdding(prev => prev && prev.phase === 'needsSetup' ? { ...prev, phase: 'form' } : prev)}
    />
  ) : (
    addFolderForm({ adding, setAdding, onCreate, createDisabled, t })
  );
}

/** Inline one-shot panel — INLINE on purpose: a fixed modal under the
 *  canvas transform lands plane-relative (the 2.7 portal lesson). */
export function AddFolderPanel({ adding, setAdding, onCreate, t }: {
  adding: AddState; setAdding: Dispatch<SetStateAction<AddState | null>>; onCreate: () => Promise<void>; t: T;
}) {
  const createDisabled = adding.phase !== 'form' || !adding.name.trim();
  return (
    <div style={{
      margin: '0 12px 8px', padding: 10, borderRadius: 10,
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
        <FolderOpen size={12} style={{ flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl' }}>{adding.folder}</span>
      </div>
      <AddFolderPhase adding={adding} setAdding={setAdding} onCreate={onCreate} createDisabled={createDisabled} t={t} />
      {adding.err && (
        <div style={{ fontSize: 11.5, color: 'var(--accent-danger-text, #e58b8b)' }}>{adding.err}</div>
      )}
    </div>
  );
}
