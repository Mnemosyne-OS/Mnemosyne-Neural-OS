// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SubmitAppForm — the MnemoHub creator flow (doc 38 §10.2).
 *
 * Two paths: "Submit" a premium app (private repo, gate-served, validator review)
 * or "Link" a public app (dev's own public repo, thin listing). On submit the host
 * signs the payload with the dev's sovereign wallet (EIP-191) in the MAIN process
 * and POSTs it to the gate's /api/submissions (doc 39 §6); drafts stay local.
 *
 * @module widgets/mnemohub/SubmitAppForm
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { IconPicker } from './IconPicker';
import { STORE_CATEGORIES, DEFAULT_SUBMIT_CATEGORY } from './appCatalog';
import { StoreEconomyTeaser, ECONOMY_CSS } from './StoreEconomyTeaser';
import { ResourcesPanel } from './ResourcesPanel';
import { HairlineToggleVisual } from '../../ui/HairlineToggle';
import { submitErrorText } from './submissionShared';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';

/** Creator-flow segments. Only 'publish' produces submissions. */
export type SubmitPath = 'publish' | 'economy' | 'resources';

/** Persisted submission tier — kept as 'submit' | 'link' (premium | free/public)
 *  so drafts saved before the merged form keep rendering correctly. */
type SubmissionTier = 'submit' | 'link';

export interface SubmissionInput {
  path: SubmissionTier;
  name: string;
  appId: string;
  category: string;
  icon: string;
  description: string;
  repoUrl: string;
}

interface Props {
  onCancel: () => void;
  onSubmit: (input: SubmissionInput, status: 'draft' | 'submitted') => void;
  /**
   * Sign + submit for the animated flow: returns the gate's verdict so the form
   * can drive the staged pipeline (sign → send → submitted) and only celebrate
   * on a real success. Distinct from `onSubmit`, which stays the sync draft save.
   */
  onSubmitAsync: (input: SubmissionInput) => Promise<{ ok: boolean; error?: string }>;
  /**
   * Version-update mode: prefilled from the already-listed submission so the
   * dev only reviews/edits the copy. The appId is LOCKED — an update targets
   * the same catalog entry by definition; free-tier installs pull the repo,
   * so the dev pushes the new version there, then submits this for re-review.
   */
  prefill?: SubmissionInput;
  /**
   * Fresh-publish seed (from a linked cartridge's manifest). Prefills the fields
   * like `prefill` but does NOT lock the appId or show the update banner — this
   * is a brand-new listing, not an update. Ignored when `prefill` is set.
   */
  seed?: SubmissionInput;
  /** The segment the flow opens on (the Dev section's tiles open economy or dev apps). */
  initialPath?: SubmitPath;
}

const labelStyle: CSSProperties = { display: 'block', fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '5px' };
const inputStyle: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '9px 12px',
  fontSize: '0.82rem', color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
};

export function SubmitAppForm({ onCancel, onSubmit, onSubmitAsync, prefill, seed, initialPath }: Props) {
  const { t } = useI18n();
  // Submission flow phase for the staged confirm → animate → celebrate overlay.
  // `stepDone` = how many pipeline steps are lit (Draft, Signed, In review).
  const [phase, setPhase] = useState<'idle' | 'confirm' | 'running' | 'done' | 'error'>('idle');
  const [stepDone, setStepDone] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // `prefill` (update, locks appId) wins over `seed` (fresh publish, editable).
  const init = prefill ?? seed;
  const [path, setPath] = useState<SubmitPath>(initialPath ?? 'publish');
  const [tier, setTier] = useState<SubmissionTier>(init?.path ?? 'link');
  const [name, setName] = useState(init?.name ?? '');
  const [appId, setAppId] = useState(init?.appId ?? '@mnemosyne-plugins/');
  const [category, setCategory] = useState<string>(init?.category ?? DEFAULT_SUBMIT_CATEGORY);
  const [icon, setIcon] = useState(init?.icon ?? '🧩');
  const [description, setDescription] = useState(init?.description ?? '');
  const [repoUrl, setRepoUrl] = useState(init?.repoUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  // Embedded-icon detection: if the app being submitted is installed/dev-linked
  // locally AND declares its own icon (manifest.icon → resolved data-URI), the
  // creator can use it instead of picking an emoji. Delivery to the SIGNED catalog
  // stays founder-side (approve-submission --icon-file); here we only detect,
  // preview, and default the choice.
  const [embeddedIcon, setEmbeddedIcon] = useState<string | null>(null);
  const [useEmbedded, setUseEmbedded] = useState(true);
  // The cartridge's own EN/FR/ES store descriptions (manifest.descriptionI18n),
  // surfaced for the creator to VERIFY every language before publishing. They
  // reach the signed catalog from the manifest (approve-submission --manifest),
  // so this panel is read-only — the manifest is the source of truth.
  const [embeddedDescI18n, setEmbeddedDescI18n] = useState<{ en?: string; fr?: string; es?: string } | null>(null);

  useEffect(() => {
    const id = appId.trim();
    if (!id || id === '@mnemosyne-plugins/') { setEmbeddedIcon(null); setEmbeddedDescI18n(null); return; }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await window.mnemo.plugins.getInstalled();
        if (!active) return;
        const found = res.success && res.plugins ? res.plugins.find(p => p.id === id) : undefined;
        setEmbeddedIcon(found?.iconUrl ?? null);
        const di = (found?.manifest as { descriptionI18n?: { en?: string; fr?: string; es?: string } } | undefined)?.descriptionI18n;
        setEmbeddedDescI18n(di && (di.en || di.fr || di.es) ? di : null);
        // The manifest names its public repository: fill the field when the
        // creator has not typed one, so a typed id brings its URL like a seed does.
        const repo = (found?.manifest as { repository?: unknown } | undefined)?.repository;
        if (typeof repo === 'string' && repo.trim()) setRepoUrl(prev => prev.trim() ? prev : repo.trim());
      } catch (err) {
        console.error('[SubmitAppForm] embedded-metadata detection failed:', err);
        if (active) { setEmbeddedIcon(null); setEmbeddedDescI18n(null); }
      }
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [appId]);

  const collect = (): SubmissionInput => ({ path: tier, name: name.trim(), appId: appId.trim(), category, icon: icon.trim() || '🧩', description: description.trim(), repoUrl: repoUrl.trim() });

  // "Signer & soumettre" → validate, then ASK before signing (a signature is a
  // deliberate act) rather than firing immediately.
  const submit = () => {
    const data = collect();
    if (!data.name || !data.appId || data.appId === '@mnemosyne-plugins/' || !data.repoUrl) {
      setError(t('hub.submit.validationError'));
      return;
    }
    setError(null);
    setSubmitError(null);
    setStepDone(0);
    setPhase('confirm');
  };

  // The staged run: light the pipeline step by step while the real sign + POST
  // happens, then celebrate only on a genuine success.
  const runSubmit = async () => {
    const data = collect();
    setPhase('running');
    setStepDone(1);                                        // Draft → here
    await new Promise(r => setTimeout(r, 550));
    setStepDone(2);                                        // Signed (wallet)
    await new Promise(r => setTimeout(r, 550));            // now "sending to the validator"
    const res = await onSubmitAsync(data);
    if (res.ok) {
      setStepDone(3);                                      // In review
      setPhase('done');
    } else {
      setSubmitError(res.error ?? 'UNKNOWN');
      setPhase('error');
    }
  };

  // Update mode reframes the rail's endpoints: the draft does not threaten the
  // live entry, and "published" means REPLACING it — the middle steps are the
  // same signed-review pipeline either way.
  const steps: Array<{ key: string; label: string; desc: string; state: 'now' | 'next' }> = [
    { key: 'draft', label: t('hub.submit.stepDraft'), desc: prefill ? t('hub.submit.stepDraftUpdateNow') : t('hub.submit.stepDraftNow'), state: 'now' },
    { key: 'signed', label: t('hub.submit.stepSigned'), desc: t('hub.submit.stepSignedDesc'), state: 'next' },
    { key: 'review', label: t('hub.submit.stepReview'), desc: t('hub.submit.stepReviewDesc'), state: 'next' },
    { key: 'listed', label: t('hub.submit.stepListed'), desc: prefill ? t('hub.submit.stepListedUpdateDesc') : t('hub.submit.stepListedDesc'), state: 'next' },
  ];

  const segBtn = (p: SubmitPath, _label: string): CSSProperties => ({
    padding: '7px 16px', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 500, cursor: 'pointer',
    border: 'none', outline: 'none',
    background: path === p ? 'var(--active-bg)' : 'transparent',
    color: path === p ? 'var(--text-primary)' : 'var(--text-secondary)',
  });

  return (
    <div style={{ position: 'absolute', inset: 0, background: OPAQUE_PANEL_BG, zIndex: 30, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <style>{ECONOMY_CSS}</style>
      {/* Every segment gets desktop width; the shared sticky-rail layout keeps
          the primary actions visible without scrolling. */}
      <div style={{ padding: '24px 28px', maxWidth: '1500px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px' }}>
          <div>
            <h1 style={{ margin: '0 0 4px 0', fontSize: '1.3rem', fontWeight: 500, color: 'var(--text-primary)' }}>{t('hub.submit.title')}</h1>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t('hub.submit.subtitle')}</p>
          </div>
          <button onClick={onCancel} className="hub-action-btn" style={{ background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '6px', padding: '7px 14px', fontSize: '0.8rem', cursor: 'pointer', outline: 'none' }}>
            ✕ {t('hub.submit.close')}
          </button>
        </div>

        {/* Segments */}
        <div style={{ display: 'inline-flex', gap: '3px', background: 'var(--bg-surface)', borderRadius: '999px', padding: '3px', border: '1px solid var(--border-subtle)' }}>
          <button onClick={() => setPath('publish')} style={segBtn('publish', t('hub.submit.pathPublish'))}>{t('hub.submit.pathPublish')}</button>
          <button onClick={() => setPath('economy')} style={segBtn('economy', t('hub.submit.pathEconomy'))}>{t('hub.submit.pathEconomy')}</button>
          <button onClick={() => setPath('resources')} style={segBtn('resources', t('hub.submit.pathResources'))}>{t('hub.submit.pathResources')}</button>
        </div>
        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', margin: '8px 2px 18px' }}>
          {path === 'publish' ? t('hub.submit.hintPublish')
            : path === 'economy' ? t('hub.submit.hintEconomy')
            : t('hub.submit.hintResources')}
        </div>

        {path === 'economy' && <StoreEconomyTeaser onStartPublishing={() => setPath('publish')} />}
        {path === 'resources' && <ResourcesPanel />}

        {path === 'publish' && <>

        {/* Tier — ONE form, one option: the switch flips public (default) ↔ premium.
            OFF = free public repo; ON = premium served by the gate. */}
        {(() => { const premium = tier === 'submit'; return (
        <div
          onClick={() => setTier(premium ? 'link' : 'submit')}
          role="switch"
          aria-checked={premium}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px', padding: '11px 14px', background: 'var(--bg-surface)', border: '1px solid ' + (premium ? 'var(--active-border)' : 'var(--border-subtle)'), borderRadius: '10px', cursor: 'pointer' }}
        >
          <HairlineToggleVisual on={premium} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('hub.submit.premiumToggle')}</div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{premium ? t('hub.submit.hintSubmit') : t('hub.submit.hintLink')}</div>
          </div>
        </div>
        ); })()}

        {error && (
          <div style={{ padding: '8px 14px', marginBottom: '14px', background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', borderRadius: '6px', color: 'var(--hub-red)', fontSize: '0.78rem' }}>
            ⚠️ {error}
          </div>
        )}

        {prefill && (
          <div style={{ padding: '8px 14px', marginBottom: '14px', background: 'color-mix(in srgb, var(--hub-accent-2) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent-2) 22%, transparent)', borderRadius: '6px', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
            📤 {t('hub.submit.updateMode')} <b style={{ color: 'var(--text-primary)' }}>{prefill.appId}</b> — {t('hub.submit.updateModeHint')}
          </div>
        )}

        <div className="mnemo-eco-layout">
          {/* Form */}
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={labelStyle}>{t('hub.submit.name')}</label>
                <input style={inputStyle} value={name} onChange={e => setName(e.target.value)} placeholder="Dream Weaver" />
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={labelStyle}>{t('hub.submit.appId')}</label>
                <input
                  style={{ ...inputStyle, ...(prefill ? { opacity: 0.55, cursor: 'not-allowed' } : {}) }}
                  value={appId}
                  onChange={e => setAppId(e.target.value)}
                  placeholder="@mnemosyne-plugins/dream-weaver"
                  disabled={!!prefill}
                  title={prefill ? t('hub.submit.updateAppIdLocked') : undefined}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={labelStyle}>{t('hub.submit.category')}</label>
                <select style={inputStyle} value={category} onChange={e => setCategory(e.target.value)}>
                  {STORE_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{t(`hub.cat.${cat.toLowerCase()}`)}</option>
                  ))}
                </select>
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={labelStyle}>{t('hub.submit.icon')}</label>
                {embeddedIcon ? (
                  <div style={{ border: '1px solid var(--active-border)', background: 'var(--active-bg)', borderRadius: '6px', padding: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <img src={embeddedIcon} width={22} height={22} alt="" aria-hidden="true" style={{ objectFit: 'contain', borderRadius: '4px', display: 'block' }} />
                      <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('hub.submit.embeddedIconDetected')}</span>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '9px', cursor: 'pointer', fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      <input type="checkbox" checked={useEmbedded} onChange={e => setUseEmbedded(e.target.checked)} />
                      {t('hub.submit.embeddedIconUse')}
                    </label>
                    {useEmbedded
                      ? <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginTop: '7px', lineHeight: 1.45 }}>{t('hub.submit.embeddedIconHint')}</div>
                      : <div style={{ marginTop: '9px' }}><IconPicker value={icon} onChange={setIcon} /></div>}
                  </div>
                ) : (
                  <IconPicker value={icon} onChange={setIcon} />
                )}
              </div>
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label style={labelStyle}>{t('hub.submit.description')}</label>
              {embeddedDescI18n ? (
                <div style={{ border: '1px solid var(--active-border)', background: 'var(--active-bg)', borderRadius: '6px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t('hub.submit.descI18nNote')}</div>
                  {(['fr', 'en', 'es'] as const).map(lc => {
                    const val = embeddedDescI18n[lc];
                    return (
                      <div key={lc} style={{ display: 'flex', gap: '8px' }}>
                        <span style={{ flexShrink: 0, width: '26px', fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', paddingTop: '1px' }}>{lc}</span>
                        {val
                          ? <div style={{ flex: 1, fontSize: '0.74rem', lineHeight: 1.45, color: 'var(--text-secondary)' }}>{val}</div>
                          : <div style={{ flex: 1, fontSize: '0.72rem', color: 'var(--hub-amber)' }}>⚠ {t('hub.submit.descI18nMissing')}</div>}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <textarea style={{ ...inputStyle, resize: 'none' }} rows={2} value={description} onChange={e => setDescription(e.target.value)} />
              )}
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label style={labelStyle}>{tier === 'submit' ? t('hub.submit.repoUrlSubmit') : t('hub.submit.repoUrlLink')}</label>
              <input style={inputStyle} value={repoUrl} onChange={e => setRepoUrl(e.target.value)} placeholder="github.com/yaka/dream-weaver" />
            </div>
            {tier === 'submit' && (
              <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: '6px', padding: '14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                ⬆ {t('hub.submit.signedBuild')}
              </div>
            )}
          </div>

          {/* Sidebar — sticky rail: publisher identity, pipeline, and the actions */}
          <div className="mnemo-eco-side" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <PublisherIdentityCard />

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px' }}>
              <style>{`
                @keyframes mnemo-pop { 0%{transform:scale(0.5);opacity:0} 60%{transform:scale(1.2)} 100%{transform:scale(1);opacity:1} }
                @keyframes mnemo-spin { to { transform: rotate(360deg) } }
                @keyframes mnemo-rise { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
                @keyframes mnemo-glow { 0%,100%{filter:brightness(1)} 50%{filter:brightness(1.28)} }
              `}</style>
              <div style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '4px' }}>{t('hub.submit.pipeline')}</div>
              {steps.map((s, i) => {
                // During a submission the pipeline animates in place: earlier steps
                // tick done, the current one spins. Otherwise it shows where we are.
                const submitting = phase === 'running' || phase === 'done';
                const st: 'done' | 'active' | 'now' | 'next' = submitting
                  ? (i < stepDone ? 'done' : (i === stepDone && phase === 'running' ? 'active' : 'next'))
                  : (s.state === 'now' ? 'now' : 'next');
                const lit = st === 'done' || st === 'active' || st === 'now';
                return (
                  <div key={s.key} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '8px 0' }}>
                    <div style={{
                      width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0, marginTop: '1px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.6rem',
                      background: (st === 'done' || st === 'now') ? 'var(--active-bg)' : 'transparent',
                      border: '1px solid ' + (lit ? 'var(--active-border)' : 'var(--border-subtle)'),
                      color: st === 'done' ? 'var(--hub-accent-2)' : (st === 'now' ? 'var(--text-primary)' : 'var(--text-muted)'),
                    }}>
                      {st === 'done' ? <span style={{ animation: 'mnemo-pop 300ms ease-out' }}>✓</span>
                        : st === 'active' ? <span style={{ width: '9px', height: '9px', border: '2px solid var(--border-subtle)', borderTopColor: 'var(--hub-accent-2)', borderRadius: '50%', animation: 'mnemo-spin 700ms linear infinite' }} />
                        : st === 'now' ? '●' : i + 1}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', fontWeight: lit ? 500 : 400, color: lit ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{s.label}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{s.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Actions — a single stateful button: submit → confirm → sign → 🎉.
                The pipeline above animates in place; no modal. */}
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px' }}>
              {phase === 'idle' && (<>
                <button onClick={submit} className="mnemo-eco-cta">{t('hub.submit.submit')}</button>
                <button
                  onClick={() => onSubmit(collect(), 'draft')}
                  className="hub-action-btn"
                  style={{ width: '100%', marginTop: '8px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', borderRadius: '999px', padding: '9px 16px', fontSize: '0.8rem', fontWeight: 500, cursor: 'pointer', outline: 'none' }}
                >
                  {t('hub.submit.saveDraft')}
                </button>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '10px', lineHeight: 1.5 }}>{t('hub.submit.terms')}</div>
              </>)}

              {phase === 'confirm' && (<>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>{t('hub.submit.confirmTitle')}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '10px' }}>{t('hub.submit.confirmBody')}</div>
                <button onClick={() => { void runSubmit(); }} className="mnemo-eco-cta" style={{ animation: 'mnemo-glow 1.4s ease-in-out infinite' }}>🔑 {t('hub.submit.confirmCta')}</button>
                <button
                  onClick={() => setPhase('idle')}
                  className="hub-action-btn"
                  style={{ width: '100%', marginTop: '8px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '999px', padding: '9px 16px', fontSize: '0.8rem', cursor: 'pointer', outline: 'none' }}
                >
                  {t('hub.submit.close')}
                </button>
              </>)}

              {phase === 'running' && (
                <button disabled className="mnemo-eco-cta" style={{ opacity: 0.85, cursor: 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <span style={{ width: '12px', height: '12px', border: '2px solid rgba(0,0,0,0.3)', borderTopColor: 'var(--hub-on-accent)', borderRadius: '50%', animation: 'mnemo-spin 700ms linear infinite' }} />
                  {stepDone < 2 ? t('hub.submit.progressSigning') : t('hub.submit.progressSending')}
                </button>
              )}

              {phase === 'done' && (
                <div style={{ textAlign: 'center', animation: 'mnemo-rise 400ms ease-out' }}>
                  <div style={{ fontSize: '1.9rem', animation: 'mnemo-pop 500ms ease-out' }}>🎉</div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--hub-accent-2)', marginTop: '2px' }}>{t('hub.submit.progressDone')}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '6px 0 10px' }}>{t('hub.submit.progressDoneHint')}</div>
                  <button onClick={onCancel} className="mnemo-eco-cta">{t('hub.submit.close')}</button>
                </div>
              )}

              {phase === 'error' && (<>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--hub-red)', marginBottom: '4px' }}>⚠️ {t('hub.submit.progressError')}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '10px', wordBreak: 'break-word' }}>
                  {/* The gate answers with codes, not prose: the same wording as the card's failed line. */}
                  {submitErrorText(submitError ?? undefined, t)}
                </div>
                <button onClick={() => { void runSubmit(); }} className="mnemo-eco-cta">{t('hub.submit.retry')}</button>
                <button
                  onClick={() => setPhase('idle')}
                  className="hub-action-btn"
                  style={{ width: '100%', marginTop: '8px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '999px', padding: '9px 16px', fontSize: '0.8rem', cursor: 'pointer', outline: 'none' }}
                >
                  {t('hub.submit.close')}
                </button>
              </>)}
            </div>
          </div>
        </div>
        </>}
      </div>
    </div>
  );
}

type AliasCheckState = 'idle' | 'checking' | 'ok' | 'taken' | 'invalid';

/**
 * Publisher identity card — the sovereign wallet plus the PUBLIC hub alias.
 * Unclaimed: live availability check (debounced) + one-click signed claim.
 * Claimed: the permanent @alias (the store shows this name; the wallet signs).
 */
function PublisherIdentityCard() {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<HubProfileRecord | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [alias, setAlias] = useState('');
  const [check, setCheck] = useState<AliasCheckState>('idle');
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await window.mnemo.hubProfile.me();
        if (!active) return;
        if (res.success && res.data) setProfile(res.data.profile);
        else setProfileError(res.error === 'WALLET_LOCKED' ? t('hub.submit.walletLockedNotice') : t('hub.profile.loadFailed'));
      } catch (err) {
        console.error('[SubmitAppForm] hubProfile.me failed:', err);
        if (active) setProfileError(t('hub.profile.loadFailed'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [t]);

  // Debounced live availability check while typing.
  useEffect(() => {
    const candidate = alias.trim().toLowerCase();
    if (!candidate) {
      setCheck('idle');
      return;
    }
    let active = true;
    setCheck('checking');
    const timer = setTimeout(async () => {
      try {
        const res = await window.mnemo.hubProfile.check(candidate);
        if (!active) return;
        if (!res.success || !res.data) setCheck('invalid');
        else setCheck(!res.data.valid ? 'invalid' : res.data.available ? 'ok' : 'taken');
      } catch (err) {
        console.error('[SubmitAppForm] hubProfile.check failed:', err);
        if (active) setCheck('invalid');
      }
    }, 450);
    return () => { active = false; clearTimeout(timer); };
  }, [alias]);

  const claim = async () => {
    setClaiming(true);
    try {
      const res = await window.mnemo.hubProfile.claim(alias.trim());
      if (res.success && res.data) {
        setProfile(res.data.profile);
      } else if (res.data?.profile) {
        // wallet_has_alias — the wallet already owns a name; show it.
        setProfile(res.data.profile);
      } else if (res.error === 'WALLET_LOCKED') {
        setProfileError(t('hub.submit.walletLockedNotice'));
      } else {
        setCheck(res.error === 'alias_taken' ? 'taken' : 'invalid');
      }
    } catch (err) {
      console.error('[SubmitAppForm] hubProfile.claim failed:', err);
    } finally {
      setClaiming(false);
    }
  };

  const checkLine: Record<AliasCheckState, { text: string; color: string } | null> = {
    idle: null,
    checking: { text: t('hub.profile.checking'), color: 'var(--text-muted)' },
    ok: { text: `✓ ${t('hub.profile.available')}`, color: 'var(--hub-green)' },
    taken: { text: `✗ ${t('hub.profile.taken')}`, color: 'var(--hub-red)' },
    invalid: { text: t('hub.profile.invalid'), color: 'var(--hub-amber)' },
  };
  const line = checkLine[check];

  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px' }}>
      <div style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '6px' }}>{t('hub.submit.publisher')}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 25%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.85rem' }}>🔑</div>
        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{t('hub.submit.publisherWallet')}</div>
      </div>

      {loading && (
        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '10px' }}>{t('hub.profile.checking')}</div>
      )}

      {!loading && profile && (
        <div style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'color-mix(in srgb, var(--hub-accent-2) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent-2) 20%, transparent)' }}>
          <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--hub-accent-2)' }}>@{profile.alias}</div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '3px', lineHeight: 1.45 }}>{t('hub.profile.claimedNote')}</div>
        </div>
      )}

      {!loading && !profile && !profileError && (
        <div style={{ marginTop: '10px' }}>
          <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '5px' }}>{t('hub.profile.aliasLabel')}</label>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '7px 10px', fontSize: '0.78rem', color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
              value={alias}
              onChange={e => setAlias(e.target.value)}
              placeholder={t('hub.profile.aliasPlaceholder')}
              maxLength={20}
            />
            <button
              onClick={() => { void claim(); }}
              disabled={check !== 'ok' || claiming}
              className="hub-action-btn"
              style={{ flexShrink: 0, background: check === 'ok' && !claiming ? 'var(--active-bg)' : 'transparent', border: '1px solid ' + (check === 'ok' && !claiming ? 'var(--active-border)' : 'var(--border-subtle)'), borderRadius: '6px', color: check === 'ok' && !claiming ? 'var(--text-primary)' : 'var(--text-muted)', fontSize: '0.76rem', padding: '7px 12px', cursor: check === 'ok' && !claiming ? 'pointer' : 'default', outline: 'none' }}
            >
              {claiming ? t('hub.profile.claiming') : t('hub.profile.claim')}
            </button>
          </div>
          {line && (
            <div style={{ fontSize: '0.7rem', marginTop: '5px', color: line.color }}>{line.text}</div>
          )}
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.45 }}>{t('hub.profile.claimHint')}</div>
        </div>
      )}

      {!loading && profileError && (
        <div style={{ fontSize: '0.72rem', color: 'var(--hub-amber)', marginTop: '10px' }}>{profileError}</div>
      )}

      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '10px', lineHeight: 1.5 }}>{t('hub.submit.publisherNote')}</div>
    </div>
  );
}
