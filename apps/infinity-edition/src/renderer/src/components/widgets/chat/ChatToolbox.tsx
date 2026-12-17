// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatToolbox — the chat widget's tool panel ("boîte à outils").
 *
 * A single trigger that opens an organised panel of every chat control, with the
 * unified "Mode de pensée" (thinking mode) as the centerpiece: three presets
 * (Rigorous / Balanced / Visionary) that drive BOTH retrieval (MMR λ) and
 * generation (prompt), plus an advanced Précision↔Exploration slider.
 *
 * Presentational + props-driven: all state and setters are owned by ChatWidget.
 * All UI strings go through `t()` (i18n EN/FR/ES); colours via CSS variables.
 */
import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { THINKING_MODES, getThinkingMode, type ThinkingMode } from './thinkingModes';
import { GlyphGear, GlyphMode, GlyphMind, HairlineToggle } from './ChatGlyphs';
import { useHoverTip } from './useHoverTip';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

export interface ChatToolboxProps {
  t: (key: string) => string;
  // Thinking mode (drives MMR λ + prompt)
  thinkingMode: ThinkingMode;
  lambda: number;
  onThinkingMode: (mode: ThinkingMode, lambda: number) => void;
  onLambda: (lambda: number) => void;
  // Retrieval
  topK: number;
  maxSafeK: number;
  onTopK: (k: number) => void;
  queryMode: 'HYBRID' | 'UNIFIED';
  onQueryMode: (m: 'HYBRID' | 'UNIFIED') => void;
  // [RAG-FOCUS] Memory down-selection. 'auto' = driven by the thinking mode.
  ragStrategy: 'auto' | 'topk' | 'mmr' | 'phyllotaxis';
  onRagStrategy: (s: 'auto' | 'topk' | 'mmr' | 'phyllotaxis') => void;
  ragFocusK: 'auto' | number;
  onRagFocusK: (k: 'auto' | number) => void;
  // Memory / RAG
  vecMode: string;
  onVecMode: (m: string) => void;
  vaultList: Array<{ id: string; name: string }>;
  targetVaultId: string;
  onTargetVault: (id: string) => void;
  onVectorizeNow?: () => void;
  isVectorizing?: boolean;
  // Web search (opt-in, sovereign): off | auto (system decides) | on (always)
  webMode: 'off' | 'auto' | 'on';
  onWebMode: (m: 'off' | 'auto' | 'on') => void;
  /** True when the web provider is configured (Settings → Web). */
  webConfigured: boolean;
  // "Open mind" — let the model use its own general knowledge beyond memory (opt-in)
  openMind: boolean;
  onOpenMind: (v: boolean) => void;
  // Companion (recall) voice for text replies — default ON, blind-validated 2026-08-03.
  companionVoice: boolean;
  onCompanionVoice: (v: boolean) => void;
  // Live thinking: a reasoning model's thought is written out as it streams.
  liveThinking: boolean;
  onLiveThinking: (v: boolean) => void;
}

const K_OPTIONS = [1, 3, 5, 10, 15, 25, 50, 100];

/** Panel width, shared by the layout maths and the rendered box. */
const PANEL_W = 280;

const section: React.CSSProperties = { padding: '10px 12px', borderTop: '1px solid var(--border-subtle)' };
const sectionLabel: React.CSSProperties = { fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '8px' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '6px' };
const selectStyle: React.CSSProperties = {
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', borderRadius: '4px',
  color: 'var(--text-secondary)', fontSize: '11px', padding: '2px 6px', outline: 'none', cursor: 'pointer',
};

type Tip = ReturnType<typeof useHoverTip>;
interface SectionProps { props: ChatToolboxProps; tip: Tip }

/**
 * A label followed by a « ? » that explains it on hover. These controls are
 * retrieval mechanics (K, MMR, gearbox): their names say nothing to a person,
 * and the field report was « even I don't know what this is ».
 */
function helpLabelOf(t: ChatToolboxProps['t'], tip: Tip) {
  return function labelWithHelp(label: string, helpKey: string): JSX.Element {
    return (
      <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
        {label}
        <span
          data-testid={`toolbox-help-${helpKey}`}
          aria-label={t(`chat.${helpKey}`)}
          role="img"
          onMouseEnter={e => tip.show(e, t(`chat.${helpKey}`), 'left')}
          onMouseLeave={tip.hide}
          style={{
            width: 13, height: 13, borderRadius: '50%', flexShrink: 0, cursor: 'help',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '9px', fontWeight: 600, lineHeight: 1,
            border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}
        >
          ?
        </span>
      </span>
    );
  };
}

export function ChatToolbox(props: ChatToolboxProps): JSX.Element {
  const { t } = props;
  const tip = useHoverTip();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** The portalled panel — needed by the outside-click test, see below. */
  const panelRef = useRef<HTMLDivElement>(null);

  /**
   * Where to draw the panel, in viewport coordinates.
   *
   * It is portalled to <body> rather than positioned against the trigger, because
   * every ancestor between them clips: the settings rail is 42px wide and the
   * chat's content row is `overflow: hidden`. Anchored normally, the panel was
   * sliced to a sliver — it opened, and showed nothing.
   */
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number } | null>(null);

  useEffect(() => {
    if (!open) { setPos(null); return; }
    const place = (): void => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const maxH = Math.min(520, window.innerHeight - 16);
      setPos({
        // Opens leftwards, clamped so it never leaves the window on a narrow one.
        left: Math.max(8, r.left - PANEL_W - 8),
        // Aligned on the trigger, then pushed up just enough to fit.
        top: Math.min(Math.max(8, r.top - 8), window.innerHeight - maxH - 8),
        maxH,
      });
    };
    place();
    // The chat widget is draggable and resizable under the open panel.
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  // Close on outside click / Escape.
  //
  // ⚠️ The panel is portalled to <body>, so it is NOT a descendant of rootRef:
  // testing only the root would treat every click on a slider or a select inside
  // the panel as "outside" and slam it shut on first use. Both nodes count.
  useDismissOnOutside(open, () => setOpen(false), [rootRef, panelRef]);

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex' }}>
      {/* Trigger — a cog, sized like every other button in the rail it now lives in. */}
      <button
        ref={triggerRef}
        onClick={() => setOpen(o => !o)}
        onMouseEnter={e => tip.show(e, open ? '' : (t('chat.toolbox') || 'Tools'), 'left')}
        onMouseLeave={tip.hide}
        style={{
          // Matches ChatQuickRail's BTN — this trigger lives in that column.
          width: 26, height: 26, borderRadius: 7, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: open ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)' : 'var(--bg-surface)',
          border: `1px solid ${open ? 'var(--accent)' : 'var(--border-subtle)'}`,
          color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
          transition: 'all 150ms',
        }}
      >
        <GlyphGear size={13} />
      </button>

      {open && pos && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'fixed', left: pos.left, top: pos.top, zIndex: 11000,
            width: PANEL_W, maxHeight: pos.maxH, overflowY: 'auto',
            background: 'var(--bg-panel, #15161a)', border: '1px solid var(--border-subtle)',
            borderRadius: '10px', boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
          }}
        >
          {/* ── Thinking mode (centerpiece) ────────────────────────── */}
          <ThinkingSection props={props} tip={tip} />

          {/* ── Advanced — retrieval mechanics (collapsed) ──────────────
              The Mode de pensée above drives strategy + λ automatically; these are
              expert overrides + the focus test-bench, folded away to keep the
              surface about intent, not mechanism. */}
          <AdvancedSection props={props} tip={tip} />

          {/* ── Memory ─────────────────────────────────────────────── */}
          <MemorySection props={props} tip={tip} />

          {/* ── Web (opt-in) ───────────────────────────────────────── */}
          <WebSection props={props} />

          {/* ── Open mind (opt-in) ─────────────────────────────────────────────
              Ignored in Rigorous mode (the suffix is never applied there). Reflect
              that in the UI so the toggle doesn't look active when it has no effect:
              greyed out, forced to the OFF position, and non-interactive. The user's
              stored preference is preserved — leaving Rigorous restores it. */}
          <OpenMindSection props={props} />

          {/* ── Companion voice (default on) ───────────────────────────────────
              The recall voice for text replies: warm, addresses the user's own
              past, delivery only. Blind-validated (17/24 best, 0 worst). Voice
              mode carries it regardless; this toggle governs text replies. */}
          <VoiceSection props={props} />

          {/* ── Live thinking (default on) ─────────────────────────────────────
              Lives here, not under Settings > local model: cloud models reason
              too, and it is how the chat reads, like the two toggles above. */}
          <ReasoningSection props={props} />
        </div>,
        document.body,
      )}

      {tip.node}
    </div>
  );
}

/** The thinking mode, centerpiece of the panel: three presets and what the chosen one does. */
function ThinkingSection({ props, tip }: SectionProps): JSX.Element {
  const { t } = props;
  const current = getThinkingMode(props.thinkingMode);
  return (
    <div style={{ padding: '12px' }}>
      <div style={sectionLabel}>{t('chat.toolbox_thinking') || 'Mode de pensée'}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
        {THINKING_MODES.map(m => {
          const active = m.id === props.thinkingMode;
          return (
            <button
              key={m.id}
              onClick={() => props.onThinkingMode(m.id, m.lambda)}
              onMouseEnter={e => tip.show(e, t(m.descKey), 'top')}
              onMouseLeave={tip.hide}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px',
                padding: '8px 4px', borderRadius: '8px', cursor: 'pointer', transition: 'all 150ms',
                background: active ? 'var(--accent-soft)' : 'transparent',
                border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <span style={{ display: 'inline-flex' }}><GlyphMode id={m.id} size={15} /></span>
              <span style={{ fontSize: '10px', fontWeight: active ? 600 : 400 }}>{t(m.labelKey)}</span>
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '8px', minHeight: '26px', lineHeight: 1.4 }}>
        {t(current.descKey)}
      </div>
    </div>
  );
}

/** Advanced: the retrieval mechanics the thinking mode drives, folded away (expert overrides). */
function AdvancedSection({ props, tip }: SectionProps): JSX.Element {
  const { t } = props;
  const labelWithHelp = helpLabelOf(t, tip);
  return (
    <details style={section}>
      <summary style={{ ...sectionLabel, marginBottom: 0, cursor: 'pointer', listStyle: 'none' }}>
        ▸ {t('chat.toolbox_advanced') || 'Avancé — récupération'}
      </summary>
      <div style={{ marginTop: '8px' }}>
        <div style={row}>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('chat.precision') || 'Précision'}</span>
          {/* The slider reads EXPLORATION, i.e. 1 − λ. In MMR a high λ is
              relevance (Rigorous = 0.85), so wiring λ straight to a slider
              whose right end says « Exploration » drew every mode on the
              wrong side: Rigorous sat near Exploration, Visionary near
              Precision, and dragging towards a word did its opposite. */}
          <input
            data-testid="toolbox-lambda"
            type="range" min={0} max={1} step={0.05} value={Math.round((1 - props.lambda) * 100) / 100}
            onChange={e => props.onLambda(Math.round((1 - Number(e.target.value)) * 100) / 100)}
            onMouseEnter={e => tip.show(e, `λ = ${props.lambda.toFixed(2)}`, 'top')}
            onMouseLeave={tip.hide}
            style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer', margin: '0 8px' }}
          />
          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('chat.exploration') || 'Exploration'}</span>
          {labelWithHelp('', 'help_lambda')}
        </div>
        <div style={row}>
        {labelWithHelp(t('chat.contextK') || 'Contexte (K)', 'help_contextK')}
        <select style={selectStyle} value={props.topK} onChange={e => props.onTopK(Number(e.target.value))}>
          {K_OPTIONS.map(k => <option key={k} value={k} disabled={k > props.maxSafeK}>K: {k}</option>)}
        </select>
      </div>
      {props.webMode !== 'off' && (
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
          {t('chat.contextKWebCapped') || 'Limited while web search is on (keeps the prompt small).'}
        </div>
      )}
      <div style={row}>
        {labelWithHelp(t('chat.queryModeLabel') || 'Mode RAG', 'help_queryMode')}
        <select style={selectStyle} value={props.queryMode} onChange={e => props.onQueryMode(e.target.value as 'HYBRID' | 'UNIFIED')}>
          <option value="HYBRID">{t('chat.queryMode_hybrid') || 'Hybride'}</option>
          <option value="UNIFIED">{t('chat.queryMode_unified') || 'Unifié'}</option>
        </select>
      </div>
      {/* [RAG-FOCUS] How the retrieved pool is down-selected before injection.
          'auto' follows the Mode de pensée; 'topk' injects everything. */}
      <div style={row}>
        {labelWithHelp(t('chat.focusLabel') || 'Focus mémoire', 'help_focus')}
        <select style={selectStyle} value={props.ragStrategy} onChange={e => props.onRagStrategy(e.target.value as 'auto' | 'topk' | 'mmr' | 'phyllotaxis')}>
          <option value="auto">{t('chat.focus_auto') || 'Auto (mode de pensée)'}</option>
          <option value="topk">{t('chat.focus_topk') || 'Tout injecter'}</option>
          <option value="mmr">{t('chat.focus_mmr') || 'Couverture (MMR)'}</option>
          <option value="phyllotaxis">{t('chat.focus_phyllotaxis') || 'Phyllotaxie'}</option>
        </select>
      </div>
      {props.ragStrategy !== 'topk' && (
        <div style={row}>
          {labelWithHelp(t('chat.focusK') || 'Souvenirs injectés', 'help_focusK')}
          <select
            style={selectStyle}
            value={String(props.ragFocusK)}
            onChange={e => props.onRagFocusK(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}
          >
            <option value="auto">{t('chat.focusK_auto') || 'Auto (gearbox)'}</option>
            {[5, 8, 12, 20, 30].map(k => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
      )}
      </div>
    </details>
  );
}

/** Memory: how replies are vectorized, into which vault, and the on-demand run. */
function MemorySection({ props, tip }: SectionProps): JSX.Element {
  const { t } = props;
  const labelWithHelp = helpLabelOf(t, tip);
  return (
    <div style={section}>
      <div style={sectionLabel}>{t('chat.toolbox_memory') || 'Mémoire'}</div>
      <div style={row}>
        {labelWithHelp(t('chat.vectorization') || 'Vectorisation', 'help_memory')}
        <select style={selectStyle} value={props.vecMode} onChange={e => props.onVecMode(e.target.value)}>
          <option value="live">{t('chat.vecMode_live')}</option>
          <option value="on-demand">{t('chat.vecMode_ondemand')}</option>
          <option value="disabled">{t('chat.vecMode_disabled')}</option>
        </select>
      </div>
      {props.vaultList.length > 0 && props.vecMode !== 'disabled' && (
        <div style={row}>
          {/* WRITE target only — which vault this conversation is memorized into.
              The retrieval READ scope is the separate ChatScopePill in the chat
              header; the two used to share one state, which silently locked
              recall to a single vault. No "disable RAG" here — that's a read
              concern, and memory-off is the Vectorisation → Désactivée above. */}
          {labelWithHelp(t('chat.targetVault') || 'Vault de mémorisation', 'help_targetVault')}
          <select style={{ ...selectStyle, maxWidth: '130px' }} value={props.targetVaultId} onChange={e => props.onTargetVault(e.target.value)}>
            {/* '' = auto: main routes to the dedicated Conversations vault
                (the old label said "all active vaults" but the code dumped
                into whichever vault mounted first). */}
            <option value="">{t('chat.targetVaultAuto')}</option>
            {props.vaultList.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
      )}
      {props.vecMode === 'on-demand' && props.onVectorizeNow && (
        <button
          onClick={props.onVectorizeNow}
          disabled={props.isVectorizing}
          style={{
            marginTop: '8px', width: '100%', padding: '6px', borderRadius: '6px', cursor: 'pointer',
            background: 'var(--accent-soft)', border: '1px solid var(--accent)',
            color: 'var(--text-primary)', fontSize: '11px', opacity: props.isVectorizing ? 0.6 : 1,
          }}
        >
          {props.isVectorizing ? (t('chat.vectorizing') || 'Vectorisation…') : (t('chat.vectorizeNow') || 'Vectoriser maintenant')}
        </button>
      )}
      {/* The three conversation actions (facts, tasks, the last request)
          left this panel for ChatActionBar, above the composer. */}
    </div>
  );
}

/** Web search, opt-in: off, auto, or always, and what the choice does. */
function WebSection({ props }: { props: ChatToolboxProps }): JSX.Element {
  const { t } = props;
  return (
    <div style={section}>
      <div style={sectionLabel}>{t('chat.toolbox_web') || 'Web'}</div>
      <div style={row}>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{t('chat.webSearch') || 'Recherche web'}</span>
        <select
          style={{ ...selectStyle, opacity: props.webConfigured ? 1 : 0.45, cursor: props.webConfigured ? 'pointer' : 'not-allowed' }}
          value={props.webMode}
          disabled={!props.webConfigured}
          onChange={e => props.onWebMode(e.target.value as 'off' | 'auto' | 'on')}
        >
          <option value="off">{t('chat.webModeOff') || 'Off'}</option>
          <option value="auto">{t('chat.webModeAuto') || 'Auto'}</option>
          <option value="on">{t('chat.webModeOn') || 'On'}</option>
        </select>
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
        {!props.webConfigured
          ? (t('chat.webNotConfigured') || 'Configure a provider in Settings → Web.')
          : props.webMode === 'auto'
            ? (t('chat.webModeAutoHint') || 'The system searches the web only when memory is insufficient or the question is time-sensitive.')
            : props.webMode === 'on'
              ? (t('chat.webHint') || 'Mix memory + web. Searches are shown under each answer.')
              : (t('chat.webModeOffHint') || 'Memory only — no web.')}
      </div>
    </div>
  );
}

/** The companion voice for text replies. */
function VoiceSection({ props }: { props: ChatToolboxProps }): JSX.Element {
  const { t } = props;
  return (
    <div style={section}>
      <div style={sectionLabel}>{t('chat.toolbox_voice') || 'Voice'}</div>
      <div style={row}>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{t('chat.companionVoice') || 'Companion voice'}</span>
        <HairlineToggle
          on={props.companionVoice}
          onToggle={() => props.onCompanionVoice(!props.companionVoice)}
        />
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
        {t('chat.companionVoiceHint') || 'Remembers out loud, like someone who knows you — changes how answers sound, never what they claim.'}
      </div>
    </div>
  );
}

/** Live thinking: a reasoning model's thought written out as it streams. */
function ReasoningSection({ props }: { props: ChatToolboxProps }): JSX.Element {
  const { t } = props;
  return (
    <div style={section}>
      <div style={sectionLabel}>{t('chat.toolbox_reasoning')}</div>
      <div style={row}>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{t('chat.liveThinking')}</span>
        <HairlineToggle
          on={props.liveThinking}
          onToggle={() => props.onLiveThinking(!props.liveThinking)}
        />
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
        {t('chat.liveThinkingHint')}
      </div>
    </div>
  );
}

/**
 * Open mind, opt-in. Ignored in Rigorous mode (the suffix is never applied there),
 * so the toggle shows greyed, forced OFF and inert there; the stored preference
 * is kept and comes back on leaving Rigorous.
 */
function OpenMindSection({ props }: { props: ChatToolboxProps }): JSX.Element {
  const { t } = props;
    const openMindOff = props.thinkingMode === 'rigorous';
    const effectiveOn = props.openMind && !openMindOff;
    return (
      <div style={{ ...section, opacity: openMindOff ? 0.5 : 1 }}>
        <div style={sectionLabel}>{t('chat.toolbox_knowledge') || 'Knowledge'}</div>
        <div style={row}>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}><GlyphMind size={11} /> {t('chat.openMind') || 'Open mind'}</span>
          <HairlineToggle
            on={effectiveOn}
            disabled={openMindOff}
            onToggle={() => props.onOpenMind(!props.openMind)}
          />
        </div>
        <div style={{ fontSize: '10px', color: openMindOff ? 'var(--accent-warning-text)' : 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
          {openMindOff
            ? (t('chat.openMindIgnoredRigorous') || 'Ignored in Rigorous mode — switch to Balanced or Visionary to use it.')
            : (t('chat.openMindHint') || "Let the AI complete with its own general knowledge when memory doesn't cover it — clearly labeled. Ignored in Rigorous mode.")}
        </div>
      </div>
    );
}
