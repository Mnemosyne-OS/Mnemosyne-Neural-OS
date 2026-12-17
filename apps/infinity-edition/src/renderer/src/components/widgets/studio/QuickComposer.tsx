// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuickComposer — what opens from the far view's target: models, words, go (doc 92 §32-§33).
 *
 * PORTALLED to the body. Everything inside the plane is painted at the board's
 * zoom, and at 30% a text field is three pixels tall; out here it is the field
 * you would get standing next to the window (doc 59 §6.7, the vault menu).
 *
 * CLOUD AND THIS MACHINE ARE TWO PLACES, NOT TWO FILTERS. The first version
 * put them on a small toggle and laid every cloud model in one grid: the
 * credits, a Gemini key and OpenRouter's makers side by side, twins included
 * (field 2026-11-17: "on s'y retrouve pas"). Now each side is a card saying
 * how it runs (all at once / one after another), the cloud shows ONE door at a
 * time, and what is picked across both sits in one row above the words, where
 * a pick can be taken back without hunting for its door.
 *
 * Local lists only models whose weights are on this disk (§33).
 *
 * @module studio/QuickComposer
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Wand2, Undo2, Play, Loader2, Cloud, Cpu, X, Search } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { groupByVendor } from './modelGroups';
import {
  QUICK_MAX_PICKS, doorsOf, filterModels, orderPicks, subLineOf, togglePick, type QuickModel,
} from './quickBatch';
import type { BoardRoute } from './studioBoardStore';
import type { AssistFailure } from './useQuickStudio';
import { CreditPacksWhen } from '../wallet/CreditPacks';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The rewrite was refused for want of credit: the reason, or null. */
function creditOf(failure: AssistFailure | null): AssistFailure['credit'] | null {
  return failure?.credit ?? null;
}

export interface QuickComposerProps {
  /** The target's rectangle on screen, at the moment it was pressed. */
  anchor: DOMRect;
  /** The target that opened it: a press on it toggles, it must not count as outside. */
  insideRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Every model that can draw right now (local: downloaded only). */
  models: readonly QuickModel[];
  picks: readonly string[];
  onPicks: (next: string[]) => void;
  prompt: string;
  onPrompt: (text: string) => void;
  aspect: string;
  onAspect: (aspect: string) => void;
  aspects: readonly string[];
  /** Rewrites the words for drawing. */
  onAssist: () => void;
  assisting: boolean;
  /** The words as typed, while an improved version stands in their place. */
  ownWords: string | null;
  onRestoreWords: () => void;
  /** Why the last rewrite failed, already phrased, and whether buying credit fixes it. */
  assistError: AssistFailure | null;
  onGenerate: () => void;
  /** The brand kit switched on in the studio, by name: it does not ride from here. */
  kitName: string | null;
  /** Steps closer, to the studio where models are installed. */
  onOpenStudio: () => void;
  /** Whether the doors were read: 'loading' and 'error' are not "no model". */
  modelsState: 'loading' | 'error' | 'ready';
  /** Why they could not be read, phrased. */
  modelsError: string | null;
  /** Asks the doors again. */
  onRetryModels: () => void;
  doorLabel: (route: string) => string;
  t: T;
}

const POP_W = 580;
const MARGIN = 12;
/** Past this many models in one door, a filter field appears. */
const FILTER_FROM = 12;

/** The outline of a shape, for the ratio buttons: words would not fit, and a picture says it faster. */
function ShapeIcon({ aspect }: { aspect: string }): ReactNode {
  const m = /^(\d+):(\d+)$/.exec(aspect);
  if (!m) {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2.2 1.6" />
      </svg>
    );
  }
  const a = Number(m[1]);
  const b = Number(m[2]);
  const k = 12 / Math.max(a, b);
  const w = a * k;
  const h = b * k;
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x={8 - w / 2} y={8 - h / 2} width={w} height={h} rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/**
 * The composer that opens from the far view's target: pick models, write the words, start.
 * It is portalled to the body and placed from the target's rectangle, so it is not drawn inside the window's plane.
 */
export default function QuickComposer({
  anchor, insideRef, onClose, models, picks, onPicks, prompt, onPrompt, aspect, onAspect, aspects,
  onAssist, assisting, ownWords, onRestoreWords, assistError, onGenerate, kitName, onOpenStudio, doorLabel, t,
  modelsState, modelsError, onRetryModels,
}: QuickComposerProps): ReactNode {
  const popRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useDismissOnOutside(true, onClose, [popRef, insideRef]);

  const cloudDoors = useMemo(() => doorsOf(models, false), [models]);
  const local = useMemo(() => models.filter(m => m.local), [models]);
  const ordered = useMemo(() => orderPicks(picks, models), [picks, models]);
  const pickedCloud = ordered.filter(m => !m.local);
  const pickedLocal = ordered.filter(m => m.local);

  const [side, setSide] = useState<'cloud' | 'local'>(() =>
    (cloudDoors.length === 0 && local.length > 0) || (pickedCloud.length === 0 && pickedLocal.length > 0) ? 'local' : 'cloud');
  // Opens on the door of the first pick: that is where the person left off.
  const [door, setDoor] = useState<BoardRoute | null>(() => pickedCloud[0]?.route ?? cloudDoors[0]?.route ?? null);
  const [query, setQuery] = useState('');
  const doorModels = useMemo(
    () => (cloudDoors.find(d => d.route === door) ?? cloudDoors[0])?.models ?? [],
    [cloudDoors, door],
  );
  const shownDoor = (cloudDoors.find(d => d.route === door) ?? cloudDoors[0])?.route ?? null;

  // Placed under the target, flipped above when the screen has no room below,
  // and kept on screen sideways: a composer cut by the edge is one you cannot use.
  const [place, setPlace] = useState<{ left: number; top: number; width: number; maxH: number }>(() => ({
    left: MARGIN, top: MARGIN, width: POP_W, maxH: 640,
  }));
  useLayoutEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(POP_W, vw - MARGIN * 2);
    const left = Math.max(MARGIN, Math.min(anchor.left, vw - width - MARGIN));
    const below = vh - anchor.bottom - MARGIN * 2;
    const above = anchor.top - MARGIN * 2;
    const h = popRef.current?.offsetHeight ?? 520;
    const downward = below >= Math.min(h, 460) || below >= above;
    const maxH = Math.max(260, downward ? below : above);
    const top = downward ? anchor.bottom + 8 : Math.max(MARGIN, anchor.top - 8 - Math.min(h, maxH));
    setPlace({ left, top, width, maxH });
  }, [anchor]);

  useEffect(() => {
    fieldRef.current?.focus();
  }, []);

  /** The tiles of what is on screen: one door's models (filtered), or this machine's. */
  const tiles = useMemo(() => {
    if (side === 'local') return local.map(m => ({ model: m, sub: '' }));
    const list = filterModels(doorModels, query);
    // On a door serving many makers, makers stay together.
    const grouped = groupByVendor(list)?.flatMap(g => g.models) ?? list;
    return grouped.map(m => ({ model: m, sub: subLineOf(m, doorModels) }));
  }, [side, local, doorModels, query]);

  const full = picks.length >= QUICK_MAX_PICKS;
  const words = prompt.trim();
  const count = ordered.length;
  const canGo = count > 0 && words.length > 0 && !assisting;
  const rank = (m: QuickModel): number => pickedLocal.findIndex(p => p.key === m.key) + 1;
  const pickedIn = (route: BoardRoute): number => pickedCloud.filter(m => m.route === route).length;

  return createPortal(
    <div
      ref={popRef}
      className="qs-pop"
      role="dialog"
      aria-label={t('imageStudio.quick.open')}
      data-testid="studio-quick-composer"
      style={{ left: place.left, top: place.top, width: place.width, maxHeight: place.maxH }}
      onKeyDown={e => {
        // Keys typed here stop here: the studio's shortcuts listen on the
        // window, and Delete on a focused button must never reach a plane.
        // Escape is therefore handled here, not by the outside-dismiss hook.
        e.stopPropagation();
        if (e.key === 'Escape') { onClose(); return; }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canGo) {
          e.preventDefault();
          onGenerate();
        }
      }}
    >
      {/* ── Where it runs: two places, each saying how ─────────────────── */}
      <div className="qs-sides" role="group">
        <button
          type="button"
          className="qs-side"
          aria-pressed={side === 'cloud'}
          data-testid="studio-quick-tab-cloud"
          onClick={() => setSide('cloud')}
        >
          <Cloud size={18} aria-hidden="true" />
          <span className="qs-side-text">
            <span className="qs-side-name">{t('imageStudio.quick.cloud')}</span>
            <span className="qs-side-sub">{t('imageStudio.quick.cloudSub')}</span>
          </span>
          {pickedCloud.length > 0 && <span className="qs-n">{pickedCloud.length}</span>}
        </button>
        <button
          type="button"
          className="qs-side"
          aria-pressed={side === 'local'}
          data-testid="studio-quick-tab-local"
          onClick={() => setSide('local')}
        >
          <Cpu size={18} aria-hidden="true" />
          <span className="qs-side-text">
            <span className="qs-side-name">{t('imageStudio.quick.local')}</span>
            <span className="qs-side-sub">{t('imageStudio.quick.localSub')}</span>
          </span>
          {pickedLocal.length > 0 && <span className="qs-n">{pickedLocal.length}</span>}
        </button>
      </div>

      {/* ── The cloud, one door at a time ──────────────────────────────── */}
      {side === 'cloud' && cloudDoors.length > 1 && (
        <div className="qs-doors" role="tablist" data-testid="studio-quick-doors">
          {cloudDoors.map(d => (
            <button
              key={d.route}
              type="button"
              role="tab"
              aria-selected={shownDoor === d.route}
              className="qs-door-chip"
              data-testid={`studio-quick-door-${d.route}`}
              onClick={() => { setDoor(d.route); setQuery(''); }}
            >
              {doorLabel(d.route)}
              {pickedIn(d.route) > 0 && <span className="qs-n">{pickedIn(d.route)}</span>}
            </button>
          ))}
        </div>
      )}
      {side === 'cloud' && doorModels.length > FILTER_FROM && (
        <label className="qs-filter">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={t('imageStudio.quick.filter')}
            aria-label={t('imageStudio.quick.filter')}
            data-testid="studio-quick-filter"
            onChange={e => setQuery(e.target.value)}
          />
        </label>
      )}

      {modelsState === 'loading' ? (
        <div className="qs-none" data-testid="studio-quick-models-loading">
          <span><Loader2 className="qs-spin" size={13} aria-hidden="true" /> {t('imageStudio.quick.modelsLoading')}</span>
        </div>
      ) : modelsState === 'error' ? (
        <div className="qs-none" data-testid="studio-quick-models-error">
          <span className="qs-fact bad">{t('imageStudio.quick.modelsFailed', { why: modelsError ?? '' })}</span>
          <button type="button" className="qs-btn" onClick={onRetryModels}>{t('imageStudio.quick.retry')}</button>
        </div>
      ) : (side === 'cloud' ? cloudDoors.length === 0 : local.length === 0) ? (
        <div className="qs-none" data-testid="studio-quick-none">
          <span>{t(side === 'cloud' ? 'imageStudio.quick.noCloud' : 'imageStudio.quick.noLocal')}</span>
          <button type="button" className="qs-btn" onClick={onOpenStudio}>{t('imageStudio.quick.openStudio')}</button>
        </div>
      ) : (
        <div className="qs-models qs-tiles" data-testid="studio-quick-models">
          {tiles.map(({ model: m, sub }) => {
            const chosen = picks.includes(m.key);
            return (
              <button
                key={m.key}
                type="button"
                className={`qs-model${chosen ? ' chosen' : ''}`}
                // ✓ on a cloud pick, its turn on a local one: the order IS the chain.
                data-badge={chosen ? (m.local ? String(rank(m)) : '✓') : undefined}
                data-testid={`studio-quick-model-${m.key}`}
                aria-pressed={chosen}
                disabled={!chosen && full}
                title={!chosen && full ? t('imageStudio.quick.max', { n: QUICK_MAX_PICKS }) : [m.label, sub].filter(Boolean).join(' · ')}
                onClick={() => onPicks(togglePick(picks, m.key))}
              >
                <span className="qs-model-label">{m.label}</span>
                {sub && <span className="qs-model-sub">{sub}</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* ── What will be drawn, across both places ─────────────────────── */}
      {ordered.length > 0 && (
        <div className="qs-picks" data-testid="studio-quick-picks">
          {ordered.map(m => (
            <span key={m.key} className="qs-pick" title={`${doorLabel(m.route)} · ${m.label}`}>
              {m.local ? <Cpu size={12} aria-hidden="true" /> : <Cloud size={12} aria-hidden="true" />}
              {m.local && <span className="qs-pick-rank">{rank(m)}</span>}
              <span className="qs-pick-name">{m.label}</span>
              <button
                type="button"
                aria-label={t('imageStudio.quick.unpick', { name: m.label })}
                data-testid={`studio-quick-unpick-${m.key}`}
                onClick={() => onPicks(togglePick(picks, m.key))}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="qs-prompt">
        <textarea
          ref={fieldRef}
          data-testid="studio-quick-prompt"
          value={prompt}
          placeholder={t('imageStudio.quick.prompt')}
          onChange={e => onPrompt(e.target.value)}
          spellCheck
        />
        <div className="qs-tools">
          {ownWords !== null && (
            <button
              type="button"
              className="qs-btn"
              data-testid="studio-quick-restore"
              title={ownWords}
              onClick={onRestoreWords}
            >
              <Undo2 size={13} aria-hidden="true" />
              {t('imageStudio.quick.restore')}
            </button>
          )}
          <button
            type="button"
            className={`qs-btn${assisting ? ' working' : ''}`}
            data-testid="studio-quick-assist"
            title={t('imageStudio.quick.assistTitle')}
            disabled={!words || assisting}
            onClick={onAssist}
          >
            {assisting
              ? <Loader2 className="qs-spin" size={13} aria-hidden="true" />
              : <Wand2 size={13} aria-hidden="true" />}
            {t('imageStudio.quick.assist')}
          </button>
        </div>
      </div>

      {(assistError || kitName) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {assistError && <span className="qs-fact bad" data-testid="studio-quick-assist-error">{assistError.text}</span>}
          {/* Refused for want of credit: the packs right under the sentence,
              inside the composer, so a press on one is not an outside click. */}
          <CreditPacksWhen when={[creditOf(assistError)]} testId="studio-quick-credit-packs" />
          {kitName && <span className="qs-fact" data-testid="studio-quick-kit">{t('imageStudio.quick.kitHome', { name: kitName })}</span>}
        </div>
      )}

      <div className="qs-row spread">
        <div className="qs-shapes" role="group" aria-label={t('imageStudio.quick.shape')}>
          {['', ...aspects].map(a => (
            <button
              key={a || 'auto'}
              type="button"
              aria-pressed={aspect === a}
              title={a || t('imageStudio.quick.shapeAuto')}
              aria-label={a || t('imageStudio.quick.shapeAuto')}
              data-testid={`studio-quick-shape-${a || 'auto'}`}
              onClick={() => onAspect(a)}
            >
              <ShapeIcon aspect={a} />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="qs-btn primary"
          data-testid="studio-quick-generate"
          disabled={!canGo}
          onClick={onGenerate}
        >
          <Play size={14} aria-hidden="true" />
          {count > 0 ? t('imageStudio.quick.generate', { n: count }) : t('imageStudio.quick.pickOne')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
