// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Spine type statistics panel — shows per-spine chronicle counts with
 * vectorization progress, Neural Map color overrides, custom directory
 * classification rules, and the reclassify action.
 * Palette + helpers imported from lib/spineColors.ts.
 */
import { useEffect, useRef, useState } from 'react';
import CustomSelect from '../../../ui/CustomSelect';
import { Loader2, Zap } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { getSpineColor, getStoredColorOverrides, saveColorOverrides } from '../../../../lib/spineColors';
import { card, type VaultManifest } from './vaultTypes';
import { mirrorDirRules } from './dirRulesMirror';

/**
 * A transient banner and how it should READ.
 *
 * Severity used to be inferred from the message itself (`text.startsWith('✓')`),
 * which made the palette depend on where a translator put the checkmark: zh
 * ends its success line with it, so a successful reclassification was painted
 * as an error, and "nothing to reclassify" — a perfectly fine outcome — was
 * painted red in all seven languages.
 */
type Banner = { tone: 'ok' | 'info' | 'error'; text: string };

/** Palette per tone — chosen by the CODE that knows the outcome, never by the prose. */
const BANNER_TONE: Record<Banner['tone'], { bg: string; border: string; color: string }> = {
  ok:    { bg: 'var(--accent-success-bg, rgba(0,230,118,0.08))',  border: 'var(--accent-success-border, rgba(0,230,118,0.2))',  color: 'var(--accent-success-text, hsla(160,60%,60%,1))' },
  info:  { bg: 'var(--bg-surface, rgba(255,255,255,0.04))', border: 'var(--border-subtle)', color: 'var(--text-secondary)' },
  error: { bg: 'var(--accent-danger-bg, rgba(220,80,80,0.08))',  border: 'var(--accent-danger-border, rgba(220,80,80,0.2))',  color: 'var(--accent-danger-text, hsla(0,70%,65%,1))' },
};

/**
 * Renders the spine-type stats and configuration card for a vault.
 *
 * Takes only the two fields it actually reads, not a whole manifest: it is mounted
 * from the shared vault panel, whose manifest type is deliberately narrower than
 * the settings one. Asking for more than it uses would force a cast at the call
 * site — a cast that would then silently outlive whatever made it true.
 */
export function SpineManager({ vault }: { vault: Pick<VaultManifest, 'id' | 'absolutePath'> }) {
  const { t } = useI18n();
  type SpineStat = { spine_type: string; total: number; vectorized: number };
  const [stats,       setStats]       = useState<SpineStat[]>([]);
  const [loading,     setLoading]     = useState(false);
  /** Set when the engine could not be asked. An unread vault is NOT an empty one. */
  const [statsError,  setStatsError]  = useState<string | null>(null);
  const [reclassing,  setReclassing]  = useState(false);
  const [banner,      setBanner]      = useState<Banner | null>(null);
  /** Dry-run result awaiting the human's second click (null = nothing pending). */
  const [pending,     setPending]     = useState<{ reclassified: number; skipped: number; declared: number } | null>(null);
  const [colors,      setColors]      = useState<Record<string, string>>(getStoredColorOverrides);
  /** The banner's own dismissal timer, so a stale one cannot erase a fresh message. */
  const bannerTimer = useRef<number | null>(null);

  /** Show a banner and let it expire — replacing whatever was on screen, timer included. */
  const flash = (b: Banner, ms: number) => {
    if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
    setBanner(b);
    bannerTimer.current = window.setTimeout(() => { bannerTimer.current = null; setBanner(null); }, ms);
  };
  useEffect(() => () => { if (bannerTimer.current !== null) clearTimeout(bannerTimer.current); }, []);

  const load = async () => {
    setLoading(true);
    setStatsError(null);
    try {
      const res = await window.mnemo.vault.spineStats(vault.absolutePath);
      // A refusal must not fall through to the empty list: "we could not read
      // this vault" and "this vault holds nothing" are opposite sentences, and
      // the second one is the frightening one to read about your own memory.
      if (res?.success) setStats(res.stats ?? []);
      else setStatsError(res?.error?.trim() || t('common.errNoReason'));
    } catch (err) {
      console.warn('[SPINE] could not read the spine statistics:', err);
      setStatsError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  // Load once per mount; vault identity changes remount the panel.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  // ── Dir Rules state ──────────────────────────────────────────────────────
  const DIR_RULES_KEY = `mnemo:dir_rules:${vault.id}`;
  /**
   * Rules the human typed, which nothing can rebuild for them.
   *
   * An unreadable store is put ASIDE rather than replaced: the next `saveDirRules`
   * would otherwise overwrite whatever was there, so a value we merely failed to
   * PARSE would be destroyed by the act of reporting it. `rulesLost` is what the
   * panel says out loud, because a silently empty rule list reads as "I never
   * made any".
   */
  function loadDirRules(): { rules: Record<string, string>; lost: boolean } {
    let raw: string | null = null;
    try { raw = localStorage.getItem(DIR_RULES_KEY); } catch (err) {
      console.warn('[SPINE] could not read the directory rules:', err);
      return { rules: {}, lost: true };
    }
    if (!raw) return { rules: {}, lost: false };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      return { rules: parsed as Record<string, string>, lost: false };
    } catch (err) {
      console.warn('[SPINE] directory rules unreadable, set aside:', err);
      try { localStorage.setItem(`${DIR_RULES_KEY}:unreadable`, raw); } catch { /* nothing more we can do */ }
      return { rules: {}, lost: true };
    }
  }
  // LAZY initializer: passed as a reference, so React calls it exactly once.
  // `useState(loadDirRules())` would re-read the store on every render — and
  // re-run the set-aside WRITE on every render while the store is unreadable.
  const [rulesState, setRulesState] = useState(loadDirRules);
  const dirRules = rulesState.rules;
  const rulesLost = rulesState.lost;
  const [newDirName,  setNewDirName] = useState('');
  const [newDirSpine, setNewDirSpine] = useState('SOURCE_CODE');
  const [showDirEditor, setShowDirEditor] = useState(false);

  function saveDirRules(r: Record<string, string>) {
    try {
      localStorage.setItem(DIR_RULES_KEY, JSON.stringify(r));
    } catch (err) {
      // A rule that did not reach the store must not look like it did.
      console.warn('[SPINE] could not save the directory rules:', err);
      flash({ tone: 'error', text: t('common.saveFailed') }, 8000);
      return;
    }
    setRulesState({ rules: r, lost: false });
    sendDirRules(r);
    // The dry-run count was measured against the OLD rules; keeping it would put
    // a number in front of the human that the second click no longer produces.
    setPending(null);
  }
  /**
   * Mirrors the rules to main so every ingest door applies them, not only the
   * Reclassify button (doc 57 §11.3). A failed mirror is said: the rule is kept
   * here, but new notes would be filed without it.
   */
  function sendDirRules(r: Record<string, string>) {
    void mirrorDirRules(vault.id, r).then(ok => {
      if (!ok) flash({ tone: 'error', text: t('vaultManager.dirRulesMirrorFailed') }, 10000);
    });
  }
  // Once per mount: rules typed before the mirror existed reach main the first
  // time this panel opens. An unreadable store mirrors NOTHING — an unknown is
  // not an empty rule list, and sending `{}` would erase main's copy. Nor
  // does a store that never held rules for this vault (a personal interface on
  // another origin starts empty, open interface prep lot 6): main keeps its own.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!rulesLost && storeHoldsDirRules()) sendDirRules(dirRules); }, []);
  function storeHoldsDirRules(): boolean {
    try { return localStorage.getItem(DIR_RULES_KEY) !== null; } catch (err) {
      console.warn('[SPINE] could not read the directory rules, nothing is mirrored:', err);
      return false;
    }
  }
  function addDirRule() {
    if (!newDirName.trim()) return;
    saveDirRules({ ...dirRules, [newDirName.trim().toLowerCase()]: newDirSpine });
    setNewDirName('');
  }
  function removeDirRule(k: string) {
    const next = { ...dirRules };
    delete next[k];
    saveDirRules(next);
  }
  // ── Colors ───────────────────────────────────────────────────────────────
  function setColor(spineType: string, color: string) {
    const next = { ...colors, [spineType]: color };
    setColors(next);
    saveColorOverrides(next);
  }

  function resetColor(spineType: string) {
    const next = { ...colors };
    delete next[spineType];
    setColors(next);
    saveColorOverrides(next);
  }

  /**
   * Reclassify, in two steps: count first, write only on the second click.
   *
   * The rewrite is NOT reversible — the previous spine type is overwritten, and
   * for anything the pipeline cannot re-ingest it is simply gone. So the first
   * click is a dry run that states what would change and what stays untouched,
   * and the human commits with the numbers in front of them.
   */
  /** The refusal, worded: a handler that gave no reason must still say something. */
  const reclassFailed = (error: string | undefined): Banner => ({
    tone: 'error',
    text: t('vaultManager.reclassMsgError').replace('{error}', error?.trim() || t('common.errNoReason')),
  });

  /** " N stay on the topic you declared." — or nothing: never a silent skip (doc 161 §13). */
  const declaredNote = (n: number | undefined): string =>
    n && n > 0 ? ` ${t('vaultManager.reclassDeclared').replace('{count}', String(n))}` : '';

  async function reclassify() {
    if (!pending) {
      setReclassing(true); setBanner(null);
      try {
        const res = await window.mnemo.vault.reclassify(vault.absolutePath, dirRules, { dryRun: true });
        if (!res?.success) { flash(reclassFailed(res?.error), 8000); return; }
        if ((res.reclassified ?? 0) === 0) {
          // Nothing to do is an ANSWER, not a failure — it must not be red.
          flash({ tone: 'info', text: `${t('vaultManager.reclassNothing')}${declaredNote(res.declared)}` }, 6000);
          return;
        }
        setPending({ reclassified: res.reclassified ?? 0, skipped: res.skipped ?? 0, declared: res.declared ?? 0 });
      } catch (err) {
        flash(reclassFailed(err instanceof Error ? err.message : String(err)), 8000);
      } finally { setReclassing(false); }
      return;
    }

    setPending(null);
    setReclassing(true); setBanner(null);
    try {
      const res = await window.mnemo.vault.reclassify(vault.absolutePath, dirRules);
      if (!res?.success) { flash(reclassFailed(res?.error), 8000); return; }
      const breakdown = res.breakdown ? Object.entries(res.breakdown as Record<string, number>)
        .map(([k, v]) => `${k}:${v}`).join(' ') : '';
      const head = t('vaultManager.reclassMsgSuccess')
        .replace('{reclassified}', String(res.reclassified ?? 0))
        .replace('{total}', String(res.total ?? 0));
      flash({ tone: 'ok', text: `${head}${declaredNote(res.declared)}${breakdown ? ` | ${breakdown}` : ''}` }, 8000);
      await load();
    } catch (err) {
      flash(reclassFailed(err instanceof Error ? err.message : String(err)), 8000);
    } finally { setReclassing(false); }
  }

  const totalAll = stats.reduce((s, r) => s + r.total, 0);
  const SPINE_OPTIONS = ['SOURCE_CODE','ARCHITECTURE','DOCUMENT','BUGFIX','FEATURE','SECURITY','REFACTOR','GIT_HISTORY','SESSION'];

  return (
    <div style={card}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase', flex: 1 }}>
          {t('vaultManager.spineTypesInDb')}
        </div>
        <button onClick={load} title={t('watchedFolders.refresh')} aria-label={t('watchedFolders.refresh')} style={{
          padding: '3px 8px', borderRadius: '5px', cursor: 'pointer', fontSize: '11px',
          background: 'transparent', border: '1px solid var(--border-subtle)',
          color: 'var(--text-muted)', transition: 'all 160ms',
        }}>⟳</button>
        <button
          onClick={reclassify}
          disabled={reclassing}
          title={t('vaultManager.reclassifyTooltip')}
          style={{
            padding: '3px 10px', borderRadius: '5px', cursor: reclassing ? 'wait' : 'pointer',
            fontSize: '11px', fontFamily: 'monospace',
            background: pending
              ? 'var(--accent-danger-bg, rgba(220,80,80,0.12))'
              : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 7%, transparent)',
            border: `1px solid ${pending
              ? 'var(--accent-danger-border, rgba(220,80,80,0.4))'
              : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 25%, transparent)'}`,
            color: pending ? 'var(--accent-danger-text, hsla(0,70%,68%,1))' : 'var(--accent-violet, #7c4dff)',
            transition: 'all 160ms',
            display: 'inline-flex', alignItems: 'center', gap: '5px',
          }}
        >
          {reclassing
            ? <><Loader2 size={11} className="mnemo-spin" /> {t('vaultManager.reclassifying')}</>
            : pending
              ? <>{t('vaultManager.reclassConfirm').replace('{count}', String(pending.reclassified))}</>
              : <><Zap size={11} /> {t('vaultManager.reclassify')}</>}
        </button>
      </div>

      {/* What the dry run found, in front of the human before they commit — the
          rewrite overwrites the previous spine type and cannot be undone. */}
      {pending && (
        <div style={{
          marginBottom: '10px', padding: '7px 10px', borderRadius: '6px', fontSize: '11px', lineHeight: 1.5,
          background: 'var(--accent-danger-bg, rgba(220,80,80,0.08))',
          border: '1px solid var(--accent-danger-border, rgba(220,80,80,0.25))',
          color: 'var(--text-secondary)',
        }}>
          {t('vaultManager.reclassPreview')
            .replace('{count}', String(pending.reclassified))
            .replace('{skipped}', String(pending.skipped))}
          {declaredNote(pending.declared)}
          <button
            onClick={() => setPending(null)}
            style={{
              marginLeft: '8px', padding: '1px 8px', borderRadius: '6px', cursor: 'pointer',
              fontSize: '10.5px', background: 'transparent',
              border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
            }}
          >{t('vaultManager.rebuildCancel')}</button>
        </div>
      )}

      {banner && (
        <div style={{
          marginBottom: '10px', padding: '5px 10px', borderRadius: '6px',
          fontSize: '11px', fontFamily: 'monospace',
          background: BANNER_TONE[banner.tone].bg,
          border: `1px solid ${BANNER_TONE[banner.tone].border}`,
          color: BANNER_TONE[banner.tone].color,
        }}>{banner.text}</div>
      )}

      {rulesLost && (
        <div style={{ marginBottom: '10px', fontSize: '11px', color: 'var(--accent-warning-text, hsla(48,90%,60%,1))', lineHeight: 1.5 }}>
          {t('vaultManager.dirRulesUnreadable')}
        </div>
      )}

      {/* 3 states: loading / could-not-read / the list */}
      {loading && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('vaultManager.loading')}</div>}
      {!loading && statsError && (
        <div style={{
          padding: '7px 10px', borderRadius: '6px', fontSize: '11px', lineHeight: 1.5,
          background: BANNER_TONE.error.bg, border: `1px solid ${BANNER_TONE.error.border}`,
          color: BANNER_TONE.error.color, wordBreak: 'break-word',
        }}>
          {t('vaultManager.spineStatsError').replace('{error}', statsError)}
        </div>
      )}

      {/* Spine list */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {stats.map(({ spine_type, total, vectorized }) => {
          const pct = total > 0 ? Math.round((vectorized / total) * 100) : 0;
          const share = totalAll > 0 ? Math.round((total / totalAll) * 100) : 0;
          const defaultColor = getSpineColor(spine_type);
          const currentColor = colors[spine_type] ?? defaultColor;
          const isOverridden = !!colors[spine_type];

          return (
            <div key={spine_type} style={{
              display: 'grid', gridTemplateColumns: '14px 1fr auto auto auto',
              alignItems: 'center', gap: '8px',
              padding: '6px 8px', borderRadius: '7px',
              background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
            }}>
              {/* Color dot — resolved via getSpineColor (same palette as NeuralGraph) */}
              <div style={{
                width: '12px', height: '12px', borderRadius: '50%',
                background: currentColor, flexShrink: 0,
                boxShadow: `0 0 6px ${currentColor}60`,
              }} />

              {/* Type + bar */}
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontFamily: 'monospace', color: 'var(--text-primary)', fontWeight: 500 }}>
                    {spine_type}
                  </span>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {total} · {share}%
                  </span>
                </div>
                {/* Vectorization bar */}
                <div style={{ marginTop: '3px', height: '3px', borderRadius: '2px', background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: '2px', transition: 'width 400ms ease',
                    width: `${pct}%`,
                    background: pct === 100 ? currentColor : `linear-gradient(90deg, ${currentColor}80, ${currentColor})`,
                  }} />
                </div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '1px' }}>
                  {t('vaultManager.vectorizedCount').replace('{vectorized}', String(vectorized)).replace('{total}', String(total)).replace('{pct}', String(pct))}
                </div>
              </div>

              {/* Color picker */}
              <div style={{ position: 'relative' }} title={t('vaultManager.colorChangeTooltip')}>
                <input
                  type="color"
                  value={currentColor}
                  onChange={e => setColor(spine_type, e.target.value)}
                  style={{
                    width: '28px', height: '24px', padding: '1px', cursor: 'pointer',
                    borderRadius: '4px', border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-void)',
                  }}
                />
              </div>

              {/* Reset color */}
              <button
                onClick={() => resetColor(spine_type)}
                disabled={!isOverridden}
                title={t('vaultManager.colorResetTooltip')}
                style={{
                  padding: '2px 6px', borderRadius: '4px', cursor: isOverridden ? 'pointer' : 'default',
                  fontSize: '10px', background: 'transparent',
                  border: `1px solid ${isOverridden ? 'var(--border-subtle)' : 'transparent'}`,
                  color: isOverridden ? 'var(--text-muted)' : 'transparent',
                  transition: 'all 160ms',
                }}
              >↺</button>
            </div>
          );
        })}

        {/* "No chronicle" only when the engine ANSWERED that there is none. */}
        {stats.length === 0 && !loading && !statsError && (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>
            {t('vaultManager.noChronicle')}
          </div>
        )}
      </div>

      {/* ── Dir Rules Editor ─────────────────────────────────────────────── */}
      <div style={{ marginTop: '12px', borderTop: '1px solid var(--border-subtle)', paddingTop: '10px' }}>
        <button
          onClick={() => setShowDirEditor(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
            background: 'transparent', border: 'none', cursor: 'pointer', padding: 0,
            fontSize: '11px', color: 'var(--text-muted)', textAlign: 'left',
          }}
        >
          <span style={{ opacity: 0.7 }}>{showDirEditor ? '▾' : '▸'}</span>
          <span style={{ letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            {t('vaultManager.dirRules')}
          </span>
          {Object.keys(dirRules).length > 0 && (
            <span style={{
              padding: '1px 6px', borderRadius: '10px', fontSize: '10px',
              background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)', color: 'var(--accent-violet, #7c4dff)',
            }}>{t('vaultManager.dirRulesCount').replace('{n}', String(Object.keys(dirRules).length))}</span>
          )}
        </button>

        {showDirEditor && (
          <div style={{ marginTop: '8px' }}>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '8px', lineHeight: 1.5 }}>
              {t('vaultManager.dirRulesHint')}<br/>
              <code style={{ fontFamily: 'monospace' }}>{t('vaultManager.dirRulesExample')}</code>
            </div>

            {/* User rules */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' }}>
              {Object.entries(dirRules).map(([dir, spine]) => (
                <div key={dir} style={{
                  display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '4px 8px', borderRadius: '6px',
                  background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)',
                }}>
                  <span style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--text-primary)', flex: 1 }}>
                    {dir}
                  </span>
                  <span style={{
                    fontSize: '10px', padding: '1px 6px', borderRadius: '4px',
                    background: 'var(--bg-void)', color: getSpineColor(spine),
                    border: `1px solid ${getSpineColor(spine)}40`,
                    fontFamily: 'monospace',
                  }}>{spine}</span>
                  <button onClick={() => removeDirRule(dir)} style={{
                    padding: '1px 5px', borderRadius: '4px', cursor: 'pointer',
                    fontSize: '11px', background: 'transparent',
                    border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
                  }}>✕</button>
                </div>
              ))}
            </div>

            {/* Add rule */}
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input
                type="text"
                placeholder={t('vaultManager.dirRulesPlaceholder')}
                value={newDirName}
                onChange={e => setNewDirName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addDirRule()}
                style={{
                  flex: 1, padding: '4px 8px', borderRadius: '5px', fontSize: '11px',
                  fontFamily: 'monospace',
                  background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)', outline: 'none',
                }}
              />
              <CustomSelect
                width="150px"
                value={newDirSpine}
                onChange={setNewDirSpine}
                options={SPINE_OPTIONS.map(s => ({ value: s, label: s }))}
              />
              <button onClick={addDirRule} style={{
                padding: '4px 10px', borderRadius: '5px', cursor: 'pointer', fontSize: '11px',
                background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)',
                color: 'var(--accent-violet, #7c4dff)',
              }}>{t('vaultManager.dirRulesAdd')}</button>
            </div>

            <div style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)' }}>
              {t('vaultManager.dirRulesApplyHint')}
            </div>
          </div>
        )}
      </div>

      <div style={{ marginTop: '8px', fontSize: '10px', color: 'var(--text-muted)' }}>
        {t('vaultManager.colorApplyHint')}
      </div>
    </div>
  );
}
