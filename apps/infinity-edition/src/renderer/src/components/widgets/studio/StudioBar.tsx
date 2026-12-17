// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioBar — the choices that apply to every plane.
 *
 * Which PLAN is open, what size it is for, which door draws, with which model,
 * in which shape, and whether every arrival is also kept somewhere without
 * being asked each time.
 *
 * A route that cannot draw stays in the list with a mark rather than
 * disappearing: a missing row reads as a feature that does not exist, and the
 * reason belongs under the bar where there is room for a sentence.
 */
import { useMemo, useState } from 'react';
import {
  Maximize2, Eraser, Layers, Undo2, Redo2, Plus, Pencil, RotateCw, Lock, LockOpen, Type,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import PlanMenu from './PlanMenu';
import { VIEW_TURN_STEP } from './boardView';
import type { BoardRoute } from './studioBoardStore';
import { groupByVendor } from './modelGroups';

export interface BarModel {
  id: string;
  label?: string;
  method: 'generateContent' | 'predict';
  supportsMask: boolean;
  /** Who made it, on a route serving many makers. Groups the list. */
  vendor?: string;
}

export interface BarRoute {
  route: BoardRoute;
  available: boolean;
  reason?: string;
  needsModelName?: boolean;
  models: BarModel[];
}

export interface StudioBarProps {
  /** The plans that are open, and the one being looked at. Not files on disk:
   *  a plan holds paths into the staging vault, so it is exactly as durable as
   *  the pictures it points at. */
  docs: Array<{ id: string; name: string; count: number }>;
  docId: string;
  onDocId: (id: string) => void;
  onNewDoc: () => void;
  /** Puts one plan away, from the row that names it. ⛔ Never deletes: that
   *  lives in the drawer, on a plan already put away. */
  onArchiveDoc: (id: string) => void;
  onRenameDoc: (name: string) => void;
  /** How far the working plane is turned, and how to turn it. The EYE, never
   *  the pictures: nothing here reaches an export. */
  viewRot: number;
  onViewRot: (deg: number) => void;
  /** Drops a text plane on the board. Words are a plane like any other here:
   *  they move, turn and export with everything else. */
  onAddText: () => void;
  /** The frame this plan is for. The board stays infinite either way; the
   *  frame is what an export renders. */
  formatId: string;
  onFormatId: (id: string) => void;
  /** Every offered size, already turned into its full label (name, cm, px). */
  formats: Array<{ id: string; label: string }>;
  routes: BarRoute[] | null;
  route: BoardRoute;
  onRoute: (r: BoardRoute) => void;
  current: BarRoute | null;
  modelId: string;
  onModelId: (id: string) => void;
  /** Typed by hand when a project will not list its catalogue. */
  namedModel: string;
  onNamedModel: (v: string) => void;
  aspect: string;
  onAspect: (v: string) => void;
  aspects: readonly string[];
  keepIn: string;
  onKeepIn: (v: string) => void;
  vaults: Array<{ workspaceId: string; name: string }>;
  onFit: () => void;
  /** How many planes failed, and how to sweep them. The button only exists
   *  while there is something to sweep — a permanent "clear errors" on a clean
   *  board is a control that spends its life doing nothing. */
  errorCount: number;
  onClearErrors: () => void;
  layersOpen: boolean;
  onToggleLayers: () => void;
  /**
   * The way back from an edit, and the way forward again.
   *
   * A label rather than a boolean: every tool changes the picture IN PLACE now,
   * so the button has to say WHICH edit it would take back. "Undo" alone, on a
   * board of forty planes, is a button you do not dare press. Null means there
   * is nothing to undo and the control is absent — a permanently grey Undo is a
   * control that spends its life doing nothing.
   */
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  routeLabelKey: Record<BoardRoute, string>;
}

export default function StudioBar({
  docs, docId, onDocId, onNewDoc, onArchiveDoc, onRenameDoc, viewRot, onViewRot, onAddText,
  formatId, onFormatId, formats,
  routes, route, onRoute, current, modelId, onModelId, namedModel, onNamedModel,
  aspect, onAspect, aspects, keepIn, onKeepIn, vaults, onFit, errorCount, onClearErrors,
  layersOpen, onToggleLayers, undoLabel, redoLabel, onUndo, onRedo, routeLabelKey,
}: StudioBarProps) {
  const { t } = useI18n();
  // A route that serves many makers (OpenRouter) lists by maker; null = flat.
  const groups = useMemo(() => groupByVendor(current?.models ?? []), [current]);
  /**
   * The name being typed, or null when the selector is a selector.
   *
   * 🪤 Renaming lived only in the palette, behind a fold. Tony went looking for
   * it in the bar, where the name is (field 2026-08-29: "je fais comment pour
   * renommer ?"). A control you have to be told about is a control that is not
   * there.
   */
  const [draft, setDraft] = useState<string | null>(null);
  /** Free angles, off by default: a quarter turn is the gesture people want,
   *  and a slider that is always there is a slider you nudge by accident. */
  const [freeTurn, setFreeTurn] = useState(false);
  const currentName = docs.find(d => d.id === docId)?.name ?? '';

  const commit = () => {
    if (draft !== null && draft.trim()) onRenameDoc(draft.trim());
    setDraft(null);
  };

  return (
    <div style={barStyle}>
      {/* Which plan, and one more. Rename and close live in the palette, where
          there is room for a name; the bar carries the switch. */}
      {draft === null ? (
        // Its own menu, not a <select>: a native one cannot carry the tidy-away
        // button next to the name it belongs to.
        <PlanMenu
          docs={docs}
          activeId={docId}
          onPick={onDocId}
          onArchive={onArchiveDoc}
          canArchive={docs.length > 1}
          style={{ flex: '0 1 auto', minWidth: 96, maxWidth: 160 }}
        />
      ) : (
        <input
          value={draft}
          autoFocus
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            // Escape gives the old name back: a rename you changed your mind
            // about must not be committed by looking away.
            if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
          }}
          aria-label={t('imageStudio.doc.name')}
          style={{ ...selectStyle, flex: '0 1 auto', minWidth: 96, maxWidth: 160, cursor: 'text' }}
        />
      )}
      <button
        onClick={() => setDraft(draft === null ? currentName : null)}
        title={t('imageStudio.doc.rename')}
        aria-label={t('imageStudio.doc.rename')}
        style={fitBtnStyle}
      >
        <Pencil size={12} />
      </button>
      <button
        onClick={onNewDoc}
        title={t('imageStudio.doc.add')}
        aria-label={t('imageStudio.doc.add')}
        style={fitBtnStyle}
      >
        <Plus size={12} />
      </button>

      {/* The size this plan is for. Every entry says its pixels, because a
          paper name without a resolution is not a size. */}
      <select
        value={formatId}
        onChange={e => onFormatId(e.target.value)}
        aria-label={t('imageStudio.format')}
        style={{ ...selectStyle, flex: '0 1 auto', minWidth: 104, maxWidth: 220 }}
      >
        {formats.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>

      <button
        onClick={onAddText}
        title={t('imageStudio.text.add')}
        aria-label={t('imageStudio.text.add')}
        style={fitBtnStyle}
      >
        <Type size={12} />
      </button>

      {/* Turning the working plane. One click is a quarter turn, which is what
          a quarter turn is for; the lock opens any angle at all. Double-click
          puts it straight, because a plane you cannot straighten is a trap. */}
      <button
        onClick={() => onViewRot(((viewRot + VIEW_TURN_STEP + 180) % 360) - 180)}
        onDoubleClick={() => onViewRot(0)}
        title={`${t('imageStudio.turnPlane')}${viewRot ? ` · ${Math.round(viewRot)}°` : ''}`}
        aria-label={t('imageStudio.turnPlane')}
        style={{
          ...fitBtnStyle,
          ...(viewRot ? { border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--accent-violet, #7c4dff)' } : {}),
        }}
      >
        <RotateCw size={12} />
      </button>
      <button
        onClick={() => setFreeTurn(v => !v)}
        title={t('imageStudio.turnFree')}
        aria-label={t('imageStudio.turnFree')}
        aria-pressed={freeTurn}
        style={fitBtnStyle}
      >
        {freeTurn ? <LockOpen size={12} /> : <Lock size={12} />}
      </button>
      {freeTurn && (
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={Math.round(viewRot)}
          onChange={e => onViewRot(Number(e.target.value))}
          aria-label={t('imageStudio.turnAngle')}
          style={{ flex: '0 1 120px', minWidth: 72, accentColor: 'var(--accent-violet, #7c4dff)' }}
        />
      )}

      <select
        value={route}
        onChange={e => onRoute(e.target.value as BoardRoute)}
        aria-label={t('imageStudio.route')}
        style={{ ...selectStyle, flex: '0 0 auto', minWidth: 116 }}
      >
        {(routes ?? []).map(r => (
          <option key={r.route} value={r.route}>
            {t(routeLabelKey[r.route])}{r.available ? '' : ' ·'}
          </option>
        ))}
        {!routes && <option value="gemini">…</option>}
      </select>

      {current?.needsModelName ? (
        <input
          value={namedModel}
          onChange={e => onNamedModel(e.target.value)}
          placeholder={t('imageStudio.modelNamePlaceholder')}
          aria-label={t('imageStudio.model')}
          style={{ ...selectStyle, cursor: 'text' }}
        />
      ) : (
        <select
          value={modelId}
          onChange={e => onModelId(e.target.value)}
          disabled={!current?.models.length}
          aria-label={t('imageStudio.model')}
          style={selectStyle}
        >
          {groups
            ? groups.map(g => (
              // 🪤 Chromium paints an unstyled optgroup label in SYSTEM colours:
              // light grey on a white bar inside a dark list, unreadable (field
              // capture 2026-09-29). Both the heading and its rows take the theme.
              <optgroup key={g.vendor || '·'} label={g.vendor || '—'} style={groupStyle}>
                {g.models.map(m => <option key={m.id} value={m.id} style={optionStyle}>{m.label ?? m.id}</option>)}
              </optgroup>
            ))
            : (current?.models ?? []).map(m => (
              <option key={m.id} value={m.id}>{m.label ?? m.id}</option>
            ))}
          {!current?.models.length && <option value="">—</option>}
        </select>
      )}

      <select
        value={aspect}
        onChange={e => onAspect(e.target.value)}
        aria-label={t('imageStudio.aspect')}
        style={{ ...selectStyle, flex: '0 0 auto', minWidth: 88 }}
      >
        <option value="">{t('imageStudio.aspectAuto')}</option>
        {aspects.map(r => <option key={r} value={r}>{r}</option>)}
      </select>

      <select
        value={keepIn}
        onChange={e => onKeepIn(e.target.value)}
        aria-label={t('imageStudio.keepIn')}
        style={selectStyle}
      >
        <option value="">{t('imageStudio.keepNowhere')}</option>
        {vaults.map(v => <option key={v.workspaceId} value={v.workspaceId}>{v.name}</option>)}
      </select>

      {undoLabel && (
        <button
          onClick={onUndo}
          title={`${t('imageStudio.undo')} · ${undoLabel}`}
          aria-label={`${t('imageStudio.undo')} · ${undoLabel}`}
          style={fitBtnStyle}
        >
          <Undo2 size={12} />
        </button>
      )}
      {redoLabel && (
        <button
          onClick={onRedo}
          title={`${t('imageStudio.redo')} · ${redoLabel}`}
          aria-label={`${t('imageStudio.redo')} · ${redoLabel}`}
          style={fitBtnStyle}
        >
          <Redo2 size={12} />
        </button>
      )}

      {errorCount > 0 && (
        <button
          onClick={onClearErrors}
          title={t('imageStudio.clearErrors')}
          aria-label={t('imageStudio.clearErrors')}
          style={clearBtnStyle}
        >
          <Eraser size={12} />
          {errorCount}
        </button>
      )}

      <button
        onClick={onToggleLayers}
        title={t('imageStudio.layers')}
        aria-label={t('imageStudio.layers')}
        aria-pressed={layersOpen}
        style={{
          ...fitBtnStyle,
          ...(layersOpen ? { border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--accent-violet, #7c4dff)' } : {}),
        }}
      >
        <Layers size={12} />
      </button>

      <button onClick={onFit} title={t('imageStudio.fit')} aria-label={t('imageStudio.fit')} style={fitBtnStyle}>
        <Maximize2 size={12} />
      </button>
    </div>
  );
}

/** Wraps on purpose: seven controls do not fit a 520px studio on one line, and
 *  a control pushed past the edge is a control that does not exist. */
const barStyle: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 6, flexShrink: 0 };

/** Danger-tinted, because it removes planes: the count next to the icon says
 *  how many, so the press is never a surprise. */
const clearBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, padding: '5px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11, flexShrink: 0,
  background: 'var(--bg-surface)',
  border: '1px solid var(--accent-danger-text, #ef4444)',
  color: 'var(--accent-danger-text, #ef4444)',
};

const selectStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '5px 8px', borderRadius: 7, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', cursor: 'pointer',
};

/** A maker's heading in a grouped model list: set apart, readable in both themes. */
const groupStyle: React.CSSProperties = {
  background: 'var(--bg-surface)', color: 'var(--accent-violet, #7c4dff)',
  fontWeight: 700, fontStyle: 'normal',
};

const optionStyle: React.CSSProperties = {
  background: 'var(--bg-input)', color: 'var(--text-primary)', fontWeight: 400,
};

const fitBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 7px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
