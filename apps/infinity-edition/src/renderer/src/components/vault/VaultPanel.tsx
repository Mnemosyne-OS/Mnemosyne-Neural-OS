// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultPanel — everything you can do to ONE vault, in one component, mounted by
 * both hosts (the Pad's slide-over and Settings › Vaults' vault page).
 *
 * Before this, the same job was done by two components — `widgets/VaultPanel` and
 * `settings/pages/vault/VaultDetail` — each holding roughly 60% of the features
 * and neither the same 60%. The Pad could purge an app's memory but not delete a
 * vault; Settings could delete one but not set its attention; one confirmed an
 * unlock inline, the other through a native `window.confirm`. Nothing was broken;
 * the user simply could not learn either surface, because neither was the answer
 * to "where do I manage my vaults".
 *
 * The fix is structural rather than a feature copy: one component, two hosts, so
 * a feature added tomorrow lands on both by construction. `dense` is the only
 * concession to the 320px host — it trims paddings and type sizes, never actions.
 *
 * 2026-11-14 (field report: deleting a vault took far too long to find). Deleting a
 * vault took: find the panel, scroll to its last section, unfold « Governance »
 * (a 9 px capital label), then press a 10 px button. The delete button now sits
 * in the identity row, in both hosts, and opens the same typed-name dialog. In
 * Settings the sections are cards side by side with Settings-sized titles; the
 * Pad keeps its folds, with readable labels. The way back to the list is named.
 *
 * @module components/vault/VaultPanel
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useHoverTip } from '../widgets/chat/useHoverTip';
import WeightSlider from '../widgets/WeightSlider';
import { OPAQUE_PANEL_BG } from '../widgets/widgetShellStyles';
import { formatBytes, vaultAccent, withAlpha } from '../widgets/vaultTileUtils';
import { vaultLabel, isKnowledgePack, vaultGroupKey, type ResolvedTileMetric, type SpineStatRow } from '../widgets/vaultTypes';
import { SpineManager } from '../settings/pages/vault/SpineManager';
import { SpineAssignPanel } from '../settings/pages/vault/SpineAssignPanel';
import { panelCard } from '../settings/panelStyles';
import VaultSourcesSection from './VaultSourcesSection';
import VaultStatusCard from './VaultStatusCard';
import VaultDangerZone, { VaultDeleteDialog } from './VaultDangerZone';
import { HairlineToggle } from '../ui/HairlineToggle';
import { emitVaultTreeChanged } from '../../lib/vaultEvents';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { isLexicalOnly, isProvisional, offersDreamSwitch, type PanelVaultManifest, type VaultDescendant } from './vaultPanelTypes';
import { withDeadline } from '../../../../shared/lib/withDeadline';

/** The manifest write returns before the index build it starts (background), so 15 s is a refusal, not a slow build. */
const LEXICAL_ONLY_WRITE_DEADLINE_MS = 15_000;

/** Which sections start folded, remembered across sessions. */
const FOLDED_KEY = 'mnemo:vaultpanel_folded';

/** Sections that are folded by default on a first run. */
const DEFAULT_FOLDED = ['spines', 'governance'];

function readFolded(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDED_KEY);
    return new Set(raw ? JSON.parse(raw) as string[] : DEFAULT_FOLDED);
  } catch { return new Set(DEFAULT_FOLDED); }
}

interface SectionProps {
  id: string;
  title: string;
  folded: boolean;
  onToggle: (id: string) => void;
  /** Short readout on the header row (source count, chronicle count…). */
  badge?: string;
  dense: boolean;
  /**
   * Settings host only: false draws the card always open, with no fold. The
   * Pad folds every section, its column is 320 px tall at most.
   */
  foldable?: boolean;
  children: ReactNode;
}

/**
 * One section. In the Pad, the hairline fold its groups use; in Settings, a
 * card of the Settings pages (13 px title, sentence case), which folds only
 * where `foldable`.
 */
function Section({ id, title, folded, onToggle, badge, dense, foldable = true, children }: SectionProps) {
  const canFold = dense || foldable;
  const open = !canFold || !folded;
  const chevron = (
    <span aria-hidden style={{
      display: 'inline-block', fontSize: dense ? '9px' : '10px', lineHeight: 1,
      transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms',
    }}>▸</span>
  );
  const badgeNode = badge && (
    <span style={{ fontSize: dense ? '10.5px' : '12px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)' }}>
      {badge}
    </span>
  );

  if (!dense) {
    return (
      <section
        aria-label={title}
        data-section={id}
        style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}
      >
        {canFold ? (
          <button
            onClick={() => onToggle(id)}
            aria-expanded={open}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: 0,
              background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
              color: 'var(--text-primary)', minHeight: 22,
            }}
          >
            {chevron}
            <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{title}</span>
            {badgeNode}
          </button>
        ) : (
          <header style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 22 }}>
            <h3 style={{ flex: 1, margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</h3>
            {badgeNode}
          </header>
        )}
        {open && children}
      </section>
    );
  }

  return (
    <div data-section={id}>
      <button
        onClick={() => onToggle(id)}
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: '7px', width: '100%',
          background: 'transparent', border: 'none',
          borderBottom: '1px solid var(--border-subtle)',
          padding: '5px 2px 6px', cursor: 'pointer', textAlign: 'left',
          color: 'var(--text-secondary)', transition: 'color 140ms',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
      >
        {chevron}
        <span style={{ flex: 1, fontSize: '11px', fontWeight: 600 }}>{title}</span>
        {badgeNode}
      </button>
      {open && <div style={{ paddingTop: '8px' }}>{children}</div>}
    </div>
  );
}

export interface VaultPanelProps {
  vault: PanelVaultManifest;
  /** RAG attention, 0–100. */
  weight: number;
  memBytes?: number;
  /** Host-resolved metrics (app-declared ones, or the chronicle count). */
  tileMetrics?: ResolvedTileMetric[];
  /** appId → app-declared name, so the header matches MnemoHub (app vaults only). */
  appNames?: Record<string, string>;
  /** Raw per-spine chronicle counts — feeds the purge's "what dies" count. */
  spineStats?: SpineStatRow[];
  /** Back to the host's list: an arrow in the Pad, a named button in Settings. */
  onBack?: () => void;
  /** The sub-vaults deleted with this one, named by the delete dialog (`descendantsOf`). */
  descendants?: VaultDescendant[];
  onRefresh: () => void;
  /** The vault no longer exists — the host must drop its selection. */
  onDeleted: () => void;
  onWeightChange: (id: string, value: number) => void;
  /** Offered only where sub-vault creation has a host to render its modal. */
  onCreateSub?: (parentDir: string, parentId: string) => void;
  /** Narrow host (320px slide-over): tighter metrics, same actions. */
  dense?: boolean;
}

/**
 * Renders the full management surface for one vault.
 */
export default function VaultPanel({
  vault,
  weight,
  memBytes,
  tileMetrics,
  appNames,
  spineStats,
  onBack,
  descendants,
  onRefresh,
  onDeleted,
  onWeightChange,
  onCreateSub,
  dense = false,
}: VaultPanelProps) {
  const { t } = useI18n();
  const tip = useHoverTip();
  const [folded, setFolded] = useState<Set<string>>(readFolded);
  /** Debounce timer for the color picker — a ref, not state, so clearing it
   *  on unmount never depends on a render having happened first. */
  const colorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (colorTimerRef.current) clearTimeout(colorTimerRef.current);
  }, []);
  /** Draft of the vault's description — committed on blur, not on every keystroke. */
  const [descDraft, setDescDraft] = useState(vault.description ?? '');
  useEffect(() => { setDescDraft(vault.description ?? ''); }, [vault.id, vault.description]);

  /**
   * The delete dialog, mounted HERE and not in the danger zone: the zone lives
   * in a section that unmounts when folded, and the identity row's button must
   * open the dialog whatever is folded.
   */
  const [deleteOpen, setDeleteOpen] = useState(false);
  useEffect(() => { setDeleteOpen(false); }, [vault.id]);

  const toggleSection = useCallback((id: string) => {
    setFolded(prev => toggledSections(prev, id));
  }, []);

  const isApp = Boolean(vault.appSandbox);
  // A Memory Pack is written by its app too (doc 135 §6.6): no watched folder
  // and no index switch offered, or personal files would enter knowledge.
  const isPack = isKnowledgePack(vault);
  const appOwned = isApp || isPack;
  const walled = isProvisional(vault);
  const accent = vaultAccent(vault);
  const muted = weight === 0;
  const isProtected = vault.permissions?.protection === 'MAXIMUM';
  const lexicalOnly = isLexicalOnly(vault);
  /** Set while the words-only write is in flight — the switch must not be flipped twice. */
  const [lexicalOnlyBusy, setLexicalOnlyBusy] = useState(false);
  const [lexicalOnlyError, setLexicalOnlyError] = useState<string | null>(null);
  useEffect(() => { setLexicalOnlyError(null); }, [vault.id]);

  /**
   * [LEXICAL-ONLY] Writes the flag through the manifest channel (doc 84 §17).
   * The screen never assumes the new state: it re-reads the tree (the host's
   * refresh) and shows what is in force. A refused write is SAID under the
   * switch, never swallowed — a toggle that silently springs back reads as a
   * dead control.
   */
  const toggleLexicalOnly = useCallback(
    () => writeLexicalOnly({ lexicalOnly, lexicalOnlyBusy, onRefresh, t, vault: { absolutePath: vault.absolutePath, id: vault.id }, setLexicalOnlyBusy, setLexicalOnlyError }),
    [lexicalOnly, lexicalOnlyBusy, onRefresh, t, vault.absolutePath, vault.id],
  );

  // [DREAM-OPT-OUT] Same write path as the words-only switch (doc 193 §6).
  // Shown on an unlocked app sandbox too: that is where Founders Console fed
  // the dream with bug reports.
  const dreamSwitch = offersDreamSwitch(vault);
  const dreamOn = vault.dreamExcluded !== true;
  const [dreamBusy, setDreamBusy] = useState(false);
  const [dreamError, setDreamError] = useState<string | null>(null);
  useEffect(() => { setDreamError(null); }, [vault.id]);
  const toggleDream = useCallback(
    () => writeDream({ dreamBusy, dreamOn, onRefresh, t, vault: { absolutePath: vault.absolutePath, id: vault.id }, setDreamBusy, setDreamError }),
    [dreamBusy, dreamOn, onRefresh, t, vault.absolutePath, vault.id],
  );
  const displayName = vaultLabel(vault as never, appNames);

  const pad = dense ? '10px' : '14px';
  /** Settings text size in the wide host; the 320 px Pad keeps a smaller one. */
  const small = dense ? '10.5px' : '12px';
  /** A row label (attention, words only, dream): sentence case, readable. */
  const rowLabel: CSSProperties = {
    fontSize: small, fontWeight: 500, color: 'var(--text-secondary)',
    cursor: 'help', borderBottom: '1px dotted var(--border-subtle)',
  };
  const rowBox: CSSProperties = {
    padding: dense ? '8px 10px' : '10px 12px', borderRadius: '10px',
    background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
  };
  const deleteLabel = t('vaultManager.deleteVault');


  const view: PanelView = {
    t, tip, vault, descDraft, setDescDraft, onRefresh, dense, walled, isApp, isPack, accent, spineStats, tileMetrics, small,
    memBytes, rowBox, rowLabel, weight, onWeightChange, muted, appOwned, lexicalOnly, lexicalOnlyBusy, toggleLexicalOnly,
    lexicalOnlyError, dreamSwitch, dreamOn, dreamBusy, toggleDream, dreamError, folded, toggleSection, displayName, descendants,
    onDeleted, setDeleteOpen, onBack, colorTimerRef, isProtected, deleteLabel, pad,
  };

  // ── What this vault is, how much it is heard, how it is indexed ───────────
  const general = generalBlock(view);

  // ── The sections ──────────────────────────────────────────────────────────
  const sources = sourcesSection(view);

  const spines = spinesSection(view);

  // Protection and destruction. Open in Settings (a short card); folded in the
  // Pad, whose identity row carries the delete button anyway.
  const governance = governanceSection(view);

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        display: 'flex', flexDirection: 'column',
        height: dense ? '100%' : undefined,
        // The slide-over covers the tile grid: at 96% alpha the tiles read
        // through the panel's own text. Opaque in the dense host — the user's
        // panel colour composited over the canvas base, never replaced (see
        // OPAQUE_PANEL_BG) — and transparent in Settings, where its cards
        // paint themselves on the page.
        background: dense ? OPAQUE_PANEL_BG : 'transparent',
      }}
    >
      {/* ── The way back, named (Settings) ───────────────────────────────── */}
      {onBack && !dense && (
        <button
          onClick={onBack}
          data-testid="vault-back"
          style={{
            alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6,
            marginBottom: 12, padding: '6px 12px 6px 8px', borderRadius: 8, cursor: 'pointer',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', fontSize: 12.5,
          }}
        >
          <ArrowLeft size={14} aria-hidden />
          {t('vaultPanel.backToList')}
        </button>
      )}

      {/* ── Identity ─────────────────────────────────────────────────────── */}
      {identityRow(view)}

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      {dense ? (
        <div style={{
          flex: 1, overflow: 'auto', padding: `10px ${pad}`,
          display: 'flex', flexDirection: 'column', gap: '10px',
        }}>
          {general}
          {sources}
          {spines}
          {governance}
        </div>
      ) : (
        // Settings: the cards side by side as soon as two fit (style-cartouche
        // §4), the vault's settings first, then its sources.
        <div
          data-testid="vault-page-cards"
          style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))',
            gap: 16, alignItems: 'start',
          }}
        >
          <section
            aria-label={t('vaultPanel.sectionSettings')}
            data-section="settings"
            style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}
          >
            <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', minHeight: 22, display: 'flex', alignItems: 'center' }}>
              {t('vaultPanel.sectionSettings')}
            </h3>
            {general}
          </section>
          {sources}
          {spines}
          {governance}
        </div>
      )}

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      {onCreateSub && footerRow(view, onCreateSub)}

      {deleteOpen && (
        <VaultDeleteDialog vault={vault} name={displayName} descendants={descendants} onDeleted={onDeleted} onClose={() => setDeleteOpen(false)} />
      )}
      {tip.node}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the panel's blocks read. */
interface PanelView {
  t: Translate;
  tip: ReturnType<typeof useHoverTip>;
  vault: PanelVaultManifest;
  descDraft: string; setDescDraft: (v: string) => void;
  onRefresh: () => void; dense: boolean; walled: boolean; isApp: boolean; isPack: boolean; accent: string;
  spineStats: VaultPanelProps['spineStats']; tileMetrics: VaultPanelProps['tileMetrics']; small: string;
  memBytes: number | undefined; rowBox: CSSProperties; rowLabel: CSSProperties;
  weight: number; onWeightChange: VaultPanelProps['onWeightChange']; muted: boolean; appOwned: boolean;
  lexicalOnly: boolean; lexicalOnlyBusy: boolean; toggleLexicalOnly: () => Promise<void>; lexicalOnlyError: string | null;
  dreamSwitch: boolean; dreamOn: boolean; dreamBusy: boolean; toggleDream: () => Promise<void>; dreamError: string | null;
  folded: Set<string>; toggleSection: (id: string) => void; displayName: string;
  descendants: VaultPanelProps['descendants']; onDeleted: () => void; setDeleteOpen: (v: boolean) => void;
  onBack: VaultPanelProps['onBack']; colorTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  isProtected: boolean; deleteLabel: string; pad: string;
}

/** One section folded or unfolded, the set stored (a refused write only warns). */
function toggledSections(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id); else next.add(id);
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
  } catch (err) {
    // Non-fatal: the fold state just does not survive the reload this time.
    console.warn('[VaultPanel] could not persist folded sections:', err);
  }
  return next;
}

/** What the words-only write reads and sets. */
interface LexicalOnlyWrite {
  lexicalOnly: boolean;
  lexicalOnlyBusy: boolean;
  onRefresh: () => void;
  t: Translate;
  vault: Pick<PanelVaultManifest, 'absolutePath' | 'id'>;
  setLexicalOnlyBusy: (v: boolean) => void;
  setLexicalOnlyError: (v: string | null) => void;
}

/**
 * [LEXICAL-ONLY] Writes the flag through the manifest channel (doc 84 §17).
 * The screen never assumes the new state: it re-reads the tree (the host's
 * refresh) and shows what is in force. A refused write is SAID under the
 * switch, never swallowed — a toggle that silently springs back reads as a
 * dead control.
 */
async function writeLexicalOnly(d: LexicalOnlyWrite): Promise<void> {
  const { lexicalOnly, lexicalOnlyBusy, onRefresh, t, vault, setLexicalOnlyBusy, setLexicalOnlyError } = d;
  if (lexicalOnlyBusy) return;
  setLexicalOnlyBusy(true);
  setLexicalOnlyError(null);
  try {
    // Rule 9: a bridge that never answers would leave the switch busy for the
    // life of the panel, a control that looks alive and does nothing.
    const res = await withDeadline(
      'vault.updateManifest(lexicalOnly)',
      LEXICAL_ONLY_WRITE_DEADLINE_MS,
      window.mnemo.vault.updateManifest(vault.absolutePath, { lexicalOnly: !lexicalOnly }),
    );
    if (!res?.success) throw new Error(res?.error ?? 'updateManifest refused');
    emitVaultTreeChanged({ reason: 'lexicalOnly', vaultId: vault.id });
    onRefresh();
  } catch (err) {
    console.error('[VaultPanel] lexicalOnly update failed:', err);
    setLexicalOnlyError(t('vaultPanel.lexicalOnlyFailed'));
  } finally {
    setLexicalOnlyBusy(false);
  }
}

/** What the dream write reads and sets. */
interface DreamWrite {
  dreamBusy: boolean;
  dreamOn: boolean;
  onRefresh: () => void;
  t: Translate;
  vault: Pick<PanelVaultManifest, 'absolutePath' | 'id'>;
  setDreamBusy: (v: boolean) => void;
  setDreamError: (v: string | null) => void;
}

/** [DREAM-OPT-OUT] Same write path as the words-only switch (doc 193 §6). */
async function writeDream(d: DreamWrite): Promise<void> {
  const { dreamBusy, dreamOn, onRefresh, t, vault, setDreamBusy, setDreamError } = d;
  if (dreamBusy) return;
  setDreamBusy(true);
  setDreamError(null);
  try {
    const res = await withDeadline(
      'vault.updateManifest(dreamExcluded)',
      LEXICAL_ONLY_WRITE_DEADLINE_MS,
      window.mnemo.vault.updateManifest(vault.absolutePath, { dreamExcluded: dreamOn }),
    );
    if (!res?.success) throw new Error(res?.error ?? 'updateManifest refused');
    emitVaultTreeChanged({ reason: 'dreamExcluded', vaultId: vault.id });
    onRefresh();
  } catch (err) {
    console.error('[VaultPanel] dreamExcluded update failed:', err);
    setDreamError(t('vaultPanel.dreamFailed'));
  } finally {
    setDreamBusy(false);
  }
}

/** What this vault is, how much it is heard, how it is indexed. */
function generalBlock(view: PanelView): JSX.Element {
  const { t, tip, vault, descDraft, setDescDraft, onRefresh, dense, walled, isApp, isPack, accent, spineStats, tileMetrics, small, memBytes, rowBox, rowLabel, weight, onWeightChange, muted, appOwned, lexicalOnly, lexicalOnlyBusy, toggleLexicalOnly, lexicalOnlyError, dreamSwitch, dreamOn, dreamBusy, toggleDream, dreamError } = view;
  return (
    <>
      {/* What this vault is FOR, in the human's own words.
          Settings could set it at creation and never again; the Pad could not
          set it at all — so a vault named "Notes" stayed unexplained forever,
          to the human AND to every agent that lists vaults to choose one. */}
      <input
        value={descDraft}
        onChange={e => setDescDraft(e.target.value)}
        onBlur={() => {
          const next = descDraft.trim();
          if (next === (vault.description ?? '').trim()) return;
          withIpcTimeout(window.mnemo.vault.updateManifest(vault.absolutePath, { description: next }), 'vault.updateManifest')
            .then(() => onRefresh())
            .catch(err => console.warn('[VaultPanel] description update failed:', err));
        }}
        placeholder={t('vaultPanel.describeVault')}
        aria-label={t('vaultPanel.describeVault')}
        style={{
          width: '100%', boxSizing: 'border-box',
          background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
          borderRadius: '8px', padding: dense ? '6px 9px' : '9px 12px',
          color: 'var(--text-primary)', fontSize: dense ? '11px' : '13px',
          outline: 'none',
        }}
      />

      {/* Provisional / permanent — shown only while it says something */}
      {/* Not on a pack: its walls never lift, so a promote/unlock card would offer nothing true. */}
      {(walled || isApp) && !isPack && (
        <VaultStatusCard
          vault={vault}
          accent={accent}
          spineStats={spineStats}
          onRefresh={onRefresh}
        />
      )}

      {/* Metrics */}
      {tileMetrics && tileMetrics.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {tileMetrics.map(metric => (
            <span key={metric.label} style={{
              display: 'inline-flex', alignItems: 'baseline', gap: '4px',
              background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
              borderRadius: '8px', padding: dense ? '3px 8px' : '4px 10px',
              fontSize: small, color: 'var(--text-secondary)',
              fontVariantNumeric: 'tabular-nums',
            }}>
              <span style={{ fontWeight: 600, fontSize: dense ? '11px' : '13px', color: 'var(--text-primary)' }}>
                {metric.value ?? '…'}
              </span>
              {metric.label}
            </span>
          ))}
          <span style={{
            display: 'inline-flex', alignItems: 'center',
            fontSize: small, color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums', padding: '3px 2px',
          }}>
            {formatBytes(memBytes)}
          </span>
        </div>
      )}

      {/* Attention */}
      <div style={{ ...rowBox, display: 'flex', alignItems: 'center', gap: '10px' }}>
        {/* "RAG attention" is house vocabulary. The control was legible; what it
            DID was not — and now that the multiplier is really wired, saying so
            is the difference between a slider people move and one they avoid. */}
        <span
          style={{ ...rowLabel, flexShrink: 0 }}
          onMouseEnter={e => tip.show(e, t('vaultPanel.attentionTip'), 'bottom')}
          onMouseLeave={tip.hide}
        >
          {t('vaultWidget.ragAttention')}
        </span>
        <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
          <WeightSlider
            vaultId={vault.id}
            vaultType={vault.type}
            weight={weight}
            memBytes={memBytes}
            trackWidth={dense ? 110 : 160}
            onChange={onWeightChange}
          />
        </div>
        <button
          onClick={() => onWeightChange(vault.id, muted ? 100 : 0)}
          style={{
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            borderRadius: '8px', padding: dense ? '3px 9px' : '5px 11px', cursor: 'pointer',
            color: 'var(--text-secondary)', fontSize: dense ? '10px' : '12px', flexShrink: 0,
            transition: 'color 140ms, border-color 140ms',
          }}
        >
          {/* A verb, the act the button does (audit VLT-18): it said « Off »
              while the vault answered, and « Max » while it was muted. */}
          {muted ? t('vaultPanel.unmuteAction') : t('vaultPanel.muteAction')}
        </button>
      </div>

      {/* Words only — how the vault is INDEXED, next to how much it is heard.
          Not offered on an app sandbox or a pack: its app writes it, and decides. */}
      {!appOwned && (
        <div style={{ ...rowBox, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{ ...rowLabel, flex: 1, alignSelf: 'flex-start' }}
              onMouseEnter={e => tip.show(e, t('vaultPanel.lexicalOnlyHint'), 'bottom')}
              onMouseLeave={tip.hide}
            >
              {t('vaultPanel.lexicalOnly')}
            </span>
            <HairlineToggle on={lexicalOnly} disabled={lexicalOnlyBusy} onToggle={toggleLexicalOnly} label={t('vaultPanel.lexicalOnly')} />
          </div>
          {lexicalOnlyError && (
            <span role="alert" style={{ fontSize: small, color: 'var(--accent-danger-text)' }}>
              {lexicalOnlyError}
            </span>
          )}
        </div>
      )}

      {/* Dream — whether this vault's memories are linked to the others' (doc 193 §6). */}
      {dreamSwitch && (
        <div style={{ ...rowBox, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{ ...rowLabel, flex: 1, alignSelf: 'flex-start' }}
              onMouseEnter={e => tip.show(e, t('vaultPanel.dreamHint'), 'bottom')}
              onMouseLeave={tip.hide}
            >
              {t('vaultPanel.dream')}
            </span>
            <HairlineToggle on={dreamOn} disabled={dreamBusy} onToggle={toggleDream} label={t('vaultPanel.dream')} />
          </div>
          {dreamError && (
            <span role="alert" style={{ fontSize: small, color: 'var(--accent-danger-text)' }}>
              {dreamError}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/** Where the vault's files come from. */
function sourcesSection(view: PanelView): JSX.Element {
  const { t, vault, onRefresh, dense, isPack, small, appOwned, folded, toggleSection } = view;
  return (
    <Section
      id="sources"
      title={t('vaultPanel.sectionSources')}
      badge={String(vault.docWatchTargets.length)}
      folded={folded.has('sources')}
      onToggle={toggleSection}
      dense={dense}
      foldable={false}
    >
      {appOwned ? (
        <div style={{ fontSize: small, lineHeight: 1.5, color: 'var(--text-muted)' }}>
          {t(isPack ? 'vaultPanel.packNoSources' : 'vaultPanel.appVaultNoSources')}
        </div>
      ) : (
        <>
          {/* A vault stays empty until a folder feeds it. That sentence was
              nowhere, and the action lived in a tab called "Detail". */}
          <div style={{
            fontSize: small, lineHeight: 1.5, color: 'var(--text-muted)', marginBottom: '8px',
          }}>
            {t('vaultPanel.sourcesExplainer')}
          </div>
          <VaultSourcesSection vault={vault} onRefresh={onRefresh} dense={dense} />
        </>
      )}
    </Section>
  );
}

/** The spines: what they are, the manager, the assignment from vectors. */
function spinesSection(view: PanelView): JSX.Element {
  const { t, vault, dense, isApp, spineStats, small, folded, toggleSection } = view;
  return (
    <Section
      id="spines"
      title={t('vaultPanel.sectionSpines')}
      folded={folded.has('spines')}
      onToggle={toggleSection}
      dense={dense}
    >
      {(spineStats && spineStats.length > 0) || !isApp ? (
        <>
          {/* "Spine" is the most-used word in this app and the least defined. */}
          <div style={{
            fontSize: small, lineHeight: 1.5, color: 'var(--text-muted)', marginBottom: '8px',
          }}>
            {t('vaultPanel.spinesExplainer')}
          </div>
          <SpineManager vault={{ id: vault.id, absolutePath: vault.absolutePath }} />
          {/* Assign spines from the vectors already in the base — the
              alternative was purging and re-ingesting the whole vault. */}
          <SpineAssignPanel vault={{ id: vault.id, absolutePath: vault.absolutePath }} dense={dense} />
        </>
      ) : (
        <div style={{ fontSize: small, color: 'var(--text-muted)' }}>
          {t('vaultWidget.emptyAppVault')}
        </div>
      )}
    </Section>
  );
}

/** Protection and destruction. */
function governanceSection(view: PanelView): JSX.Element {
  const { t, vault, onRefresh, dense, folded, toggleSection, displayName, descendants, onDeleted, setDeleteOpen } = view;
  return (
    <Section
      id="governance"
      title={t('vaultPanel.sectionGovernance')}
      folded={folded.has('governance')}
      onToggle={toggleSection}
      dense={dense}
      foldable={false}
    >
      <VaultDangerZone
        vault={vault}
        name={displayName}
        descendants={descendants}
        onUpdate={onRefresh}
        onDeleted={onDeleted}
        onAskDelete={() => setDeleteOpen(true)}
        dense={dense}
      />
    </Section>
  );
}

/** Identity: the way back (Pad), the colour, the name, the chips, the delete button. */
function identityRow(view: PanelView): JSX.Element {
  const { t, tip, vault, onRefresh, dense, isApp, isPack, accent, muted, lexicalOnly, displayName, setDeleteOpen, onBack, colorTimerRef, isProtected, deleteLabel } = view;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: dense ? '8px' : '10px',
      padding: dense ? '8px 10px' : '0 0 14px',
      borderBottom: dense ? '1px solid var(--border-subtle)' : 'none',
      flexShrink: 0, flexWrap: dense ? 'nowrap' : 'wrap',
    }}>
      {onBack && dense && (
        <button
          onClick={onBack}
          aria-label={t('vaultWidget.back')}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('vaultWidget.back'), 'bottom'); }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-secondary)'; tip.hide(); }}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-secondary)', fontSize: '15px', lineHeight: 1,
            padding: '2px 4px', transition: 'color 140ms',
          }}
        >←</button>
      )}

      {/* The accent dot IS the setting — a native RGB picker writing the manifest
          color every tile and wash derives from. */}
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(vault.color ?? '') ? vault.color : '#8e8e93'}
        aria-label={t('vaultWidget.pickColor')}
        onPointerDown={e => e.stopPropagation()}
        onMouseEnter={e => tip.show(e, t('vaultWidget.pickColor'), 'bottom')}
        onMouseLeave={tip.hide}
        onChange={e => {
          const color = e.target.value;
          if (colorTimerRef.current) clearTimeout(colorTimerRef.current);
          // Debounced: the native picker streams changes while dragging.
          colorTimerRef.current = setTimeout(() => {
            window.mnemo.vault.updateManifest(vault.absolutePath, { color })
              .then(() => onRefresh())
              .catch(err => console.warn('[VaultPanel] color update failed:', err));
          }, 350);
        }}
        style={{
          width: dense ? 14 : 20, height: dense ? 14 : 20, padding: 0, border: 'none',
          borderRadius: '50%', background: 'none', cursor: 'pointer', flexShrink: 0,
          opacity: muted ? 0.45 : 1,
        }}
      />

      <div style={{ flex: 1, minWidth: dense ? 0 : 200 }}>
        <div style={{
          fontSize: dense ? '13px' : '18px', fontWeight: 600, letterSpacing: '-0.01em',
          color: 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {displayName}
        </div>
        {!dense && (
          <div style={{
            fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
            title={vault.absolutePath}
          >
            {vault.absolutePath}
          </div>
        )}
      </div>

      {isProtected && (
        <span
          style={{ fontSize: dense ? '10px' : '13px', flexShrink: 0 }}
          onMouseEnter={e => tip.show(e, `${t('vaultWidget.protection')}: MAXIMUM`, 'bottom')}
          onMouseLeave={tip.hide}
        >🔒</span>
      )}
      {lexicalOnly && (
        <span
          data-testid="vault-lexical-only-chip"
          style={{
            fontSize: dense ? '9.5px' : '11px', fontWeight: 600,
            padding: '2px 7px', borderRadius: '8px', flexShrink: 0,
            border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}
          onMouseEnter={e => tip.show(e, t('vaultPanel.lexicalOnlyHint'), 'bottom')}
          onMouseLeave={tip.hide}
        >
          {t('vaultPanel.lexicalOnlyChip')}
        </span>
      )}
      {/* The type in the app's language, as « New vault » names it, never the
          raw manifest value (CUSTOM, DEV, library). A type the app does not
          know reads as the family its tile sits in on the list (vaultGroupKey). */}
      <span data-testid="vault-type-chip" style={{
        fontSize: dense ? '9.5px' : '11px', fontWeight: 600,
        padding: '2px 7px', borderRadius: '8px', flexShrink: 0,
        background: withAlpha(accent, 0.12),
        border: `1px solid ${withAlpha(accent, 0.45)}`,
        color: 'var(--text-secondary)',
      }}>
        {isApp
          ? `🧪 ${t('vaultWidget.appSandboxLabel')}`
          : isPack ? `📚 ${t('vaultWidget.knowledgeLabel')}` : t(`vaultWidget.typeLabels.${vaultGroupKey(vault)}`)}
      </span>

      {/* Delete — in sight in both hosts, the typed-name dialog unchanged.
          It used to sit at the end of the last section, folded. */}
      {dense ? (
        <button
          onClick={() => setDeleteOpen(true)}
          data-testid="vault-header-delete"
          aria-label={deleteLabel}
          onMouseEnter={e => tip.show(e, deleteLabel, 'bottom')}
          onMouseLeave={tip.hide}
          style={{
            width: 26, height: 26, padding: 0, borderRadius: 7, flexShrink: 0, cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: '1px solid var(--accent-danger-border, var(--border-subtle))',
            color: 'var(--accent-danger-text)',
          }}
        >
          <Trash2 size={14} aria-hidden />
        </button>
      ) : (
        <button
          onClick={() => setDeleteOpen(true)}
          data-testid="vault-header-delete"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, cursor: 'pointer',
            padding: '7px 14px', borderRadius: 8, fontSize: 12.5, fontWeight: 500,
            background: 'var(--accent-danger-bg, transparent)',
            border: '1px solid var(--accent-danger-border, var(--border-subtle))',
            color: 'var(--accent-danger-text)',
          }}
        >
          <Trash2 size={14} aria-hidden />
          {deleteLabel}
        </button>
      )}
    </div>
  );
}

/** Footer: the size and the new sub-vault button. */
function footerRow(view: PanelView, onCreateSub: (parentDir: string, parentId: string) => void): JSX.Element {
  const { t, vault, dense, memBytes, pad } = view;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '8px',
      padding: dense ? `8px ${pad}` : '14px 0 0',
      borderTop: '1px solid var(--border-subtle)',
      marginTop: dense ? 0 : '14px',
      flexShrink: 0,
    }}>
      <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
        {formatBytes(memBytes)}
      </span>
      <span style={{ flex: 1 }} />
      <button
        onClick={() => onCreateSub(vault.absolutePath, vault.id)}
        style={{
          background: 'var(--bg-void)', border: '1px dashed var(--border-subtle)',
          borderRadius: '8px', padding: '4px 10px', cursor: 'pointer',
          color: 'var(--text-secondary)', fontSize: '10px',
          transition: 'color 140ms, border-color 140ms',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.color = 'var(--text-primary)';
          e.currentTarget.style.borderColor = 'var(--border-active, var(--text-muted))';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.color = 'var(--text-secondary)';
          e.currentTarget.style.borderColor = 'var(--border-subtle)';
        }}
      >
        {t('vaultWidget.newSubVault')}
      </button>
    </div>
  );
}
