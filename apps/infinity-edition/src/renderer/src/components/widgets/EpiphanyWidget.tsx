// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EpiphanyWidget — Active Cognitive Synthesis widget (the epiphany engine)
 * Connected to the NeuralGraph via the 'mnemo:focus-link' event.
 * Lets the user explore cross-vault connections and generate live AI interpretations.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import WidgetShell from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import EpiphanyAnalysisView from './epiphany/EpiphanyAnalysisView';
import { CreditPacksWhen } from './wallet/CreditPacks';
import { creditRefusalOf, type CreditRefusal } from '../../lib/creditRefusal';
import { vaultPill, tileLabel, recursiveExtract, type EpiphanySpark } from './epiphany/epiphanyTypes';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

export default function EpiphanyWidget(props: Props) {
  const { t, lang } = useI18n();
  const [epiphanies, setEpiphanies] = useState<EpiphanySpark[]>([]);
  const [activeSpark, setActiveSpark] = useState<EpiphanySpark | null>(null);
  const [interpretation, setInterpretation] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  /** The last synthesis was refused for want of Mnemosyne credit: the packs show under its line. */
  const [creditRefused, setCreditRefused] = useState<CreditRefusal | null>(null);

  // [DREAM-INTERPRET] Cost-guarded structured verdict (separate from the free-form synthesis).
  const [verdict, setVerdict] = useState<{ actionable: boolean; kind: string; summary: string; confidence: number; model: string } | null>(null);
  const [vBusy, setVBusy] = useState<boolean>(false);
  const [vMsg, setVMsg] = useState<string>('');
  const [dreaming, setDreaming] = useState<boolean>(false);

  // Load all epiphanies
  const loadEpiphanies = useCallback(async function loadEpiphaniesImpl() {
    setLoadingList(true);
    try {
      const res = await window.mnemo.neural.getEpiphanies();
      if (res?.success && res.epiphanies) {
        setEpiphanies(res.epiphanies);
      }
    } catch (err) {
      console.error('Failed to load epiphanies:', err);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadEpiphanies();
  }, [loadEpiphanies]);

  // Trigger a dream scan on demand (instead of waiting for idle), then refresh.
  const runDream = useCallback(async () => {
    setDreaming(true);
    try {
      await window.mnemo.dream.forceScan();
      await loadEpiphanies();
    } catch (err) {
      console.error('Dream scan failed:', err);
    } finally {
      setDreaming(false);
    }
  }, [loadEpiphanies]);

  // Listen to 'mnemo:focus-link' event from the SpatialCanvas or Neural Map
  useEffect(() => {
    const handleFocusLink = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && detail.spark) {
        setActiveSpark(detail.spark);
        setInterpretation('');
        setCreditRefused(null);
        setLoading(false);
      } else if (detail) {
        // If only sourceId/targetId are passed, lookup in the loaded epiphanies list
        const found = epiphanies.find(
          (ep) =>
            (ep.sourceId === Number(detail.sourceId) && ep.targetId === Number(detail.targetId)) ||
            (ep.sourceId === Number(detail.targetId) && ep.targetId === Number(detail.sourceId))
        );
        if (found) {
          setActiveSpark(found);
          setInterpretation('');
          setCreditRefused(null);
          setLoading(false);
        }
      }
    };

    window.addEventListener('mnemo:focus-link', handleFocusLink as EventListener);
    return () => {
      window.removeEventListener('mnemo:focus-link', handleFocusLink as EventListener);
    };
  }, [epiphanies]);

  // Clean up LLM stream on unmount only
  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  // Abort active LLM stream
  const stopGeneration = useCallback(() => {
    // An abort that fails leaves a stream running behind a widget that already
    // says it stopped; swallowing it made that indistinguishable from a clean
    // stop (rule 7 — every catch logs, surfaces, or re-throws).
    window.mnemo.model.abort().catch((err: unknown) => {
      console.error('[EpiphanyWidget] abort failed — the stream may still be running:', err);
    });
    cleanupRef.current?.();
    cleanupRef.current = null;
    setLoading(false);
  }, []);

  // Generate conceptual explanation using active LLM model
  const generateSynthesis = useCallback(async function generateSynthesisImpl() {
    if (!activeSpark || loading) return;
    setLoading(true);
    setInterpretation('');
    setCreditRefused(null);

    const textA = recursiveExtract(activeSpark.sourceContent || '');
    const textB = recursiveExtract(activeSpark.targetContent || '');

    let systemPrompt = '';
    let prompt = '';

    if (lang === 'fr') {
      systemPrompt = `Tu es le moteur de synthèse cognitive de Mnemosyne OS. Ton rôle est d'analyser deux extraits de pensée, de code ou d'articles scientifiques provenant de coffres différents et d'expliquer de façon concise (2 à 3 phrases claires) le lien conceptuel ou l'idée commune inattendue qui les unit. Écris directement ta réponse en français de manière élégante et inspirante, sans préambule ni formules d'introduction.`;
      prompt = `Élément A [${activeSpark.sourceVault} - ${activeSpark.sourceSpine}] : "${textA.slice(0, 1000)}"

Élément B [${activeSpark.targetVault} - ${activeSpark.targetSpine}] : "${textB.slice(0, 1000)}"

Similarité sémantique : ${activeSpark.similarity}%

Explique le lien conceptuel :`;
    } else if (lang === 'es') {
      systemPrompt = `Eres el motor de síntesis cognitiva de Mnemosyne OS. Tu función es analizar dos fragmentos de pensamientos, código o artículos científicos de diferentes cofres y explicar de forma concisa (2 a 3 frases claras) el vínculo conceptual o la idea común inesperada que los une. Escribe tu respuesta directamente en español de una manera elegante e inspiradora, sin preámbulos ni fórmulas de introducción.`;
      prompt = `Elemento A [${activeSpark.sourceVault} - ${activeSpark.sourceSpine}]: "${textA.slice(0, 1000)}"

Elemento B [${activeSpark.targetVault} - ${activeSpark.targetSpine}]: "${textB.slice(0, 1000)}"

Similitud semántica: ${activeSpark.similarity}%

Explica el vínculo conceptual:`;
    } else {
      // Default to English (app-wide fallback language)
      systemPrompt = `You are the cognitive synthesis engine of Mnemosyne OS. Your role is to analyze two excerpts of thoughts, code, or scientific articles from different vaults and concisely explain (2 to 3 clear sentences) the conceptual link or unexpected common idea that unites them. Write your response directly in English in an elegant and inspiring way, without preamble or introductory phrases.`;
      prompt = `Element A [${activeSpark.sourceVault} - ${activeSpark.sourceSpine}]: "${textA.slice(0, 1000)}"

Element B [${activeSpark.targetVault} - ${activeSpark.targetSpine}]: "${textB.slice(0, 1000)}"

Semantic similarity: ${activeSpark.similarity}%

Explain the conceptual link:`;
    }

    // Listen to token chunks
    const unsub = window.mnemo.model.onChunk((chunk: { text: string; done: boolean }) => {
      if (chunk.done) {
        setLoading(false);
        cleanupRef.current = null;
        unsub();
        return;
      }
      if (chunk.text) {
        setInterpretation((prev) => prev + chunk.text);
      }
    });

    cleanupRef.current = unsub;

    try {
      const result = await window.mnemo.model.infer({
        prompt,
        systemPrompt,
        stream: true,
        temperature: 0.72,
        maxTokens: 1800,
        topK: 3,
        queryMode: 'HYBRID',
        // [VAULT-GOV] This prompt splices ~1000 characters of each vault's content
        // verbatim, assembled HERE. Main cannot see that by looking at the string, so
        // the caller declares its sources and main resolves their protection.
        promptVaults: [activeSpark.sourceVault, activeSpark.targetVault].filter(Boolean),
      }) as { success: boolean; error?: string; text?: string; errorCode?: string } | undefined;

      if (result && result.success === false) {
        unsub();
        setCreditRefused(creditRefusalOf(result.errorCode));
        setInterpretation(`⚠ ${t('synapse.errGeneration', { reason: result.error || t('synapse.errUnknown') })}`);
        setLoading(false);
        cleanupRef.current = null;
      } else if (result?.text) {
        setInterpretation(result.text);
        setLoading(false);
        cleanupRef.current = null;
        unsub();
      }
    } catch (err) {
      unsub();
      setInterpretation(`⚠ ${t('synapse.errGeneric', { reason: err instanceof Error ? err.message : String(err) })}`);
      setLoading(false);
      cleanupRef.current = null;
    }
  }, [activeSpark, loading, lang, t]);

  // Reset the structured verdict whenever the focused spark changes.
  useEffect(() => { setVerdict(null); setVMsg(''); setVBusy(false); }, [activeSpark?.id]);

  // [DREAM-INTERPRET] On-demand, cost-guarded interpretation → structured verdict.
  const interpretLead = useCallback(async function interpretLeadImpl() {
    if (!activeSpark?.sourceVaultId || !activeSpark?.targetVaultId || vBusy) return;
    setVBusy(true); setVMsg(''); setVerdict(null);
    try {
      const res = await window.mnemo.dream.interpretLead({
        aVault: activeSpark.sourceVaultId, aId: activeSpark.sourceId,
        bVault: activeSpark.targetVaultId, bId: activeSpark.targetId,
      });
      if (res.success && res.data?.verdict) setVerdict(res.data.verdict);
      else if (res.data?.skipped === 'disabled') setVMsg(t('synapse.interpretDisabled'));
      else if (res.data?.skipped === 'cap') setVMsg(t('synapse.interpretCap'));
      else if (res.data?.skipped) setVMsg(t('synapse.interpretNone'));
      else setVMsg(res.error ?? t('synapse.interpretNone'));
    } catch (e) {
      setVMsg(String(e));
    } finally {
      setVBusy(false);
    }
  }, [activeSpark, vBusy, t]);

  const selectAndFocusSpark = useCallback((spark: EpiphanySpark) => {
    setActiveSpark(spark);
    setInterpretation('');
    setCreditRefused(null);
    setLoading(false);

    // Broadcast focus to Neural Map
    window.dispatchEvent(
      new CustomEvent('mnemo:focus-link', {
        // Chronicle ids repeat across vaults: the vault names travel with
        // them so the map resolves the right two memories (focusLinkTargets).
        detail: {
          sourceId: spark.sourceId, targetId: spark.targetId,
          sourceVault: spark.sourceVault, targetVault: spark.targetVault,
          spark,
        }
      })
    );
  }, []);


  return (
    <WidgetShell
      {...props}
      icon="⏣"
      title={t('synapse.title')}
      initW={420}
      initH={520}
      minW={320}
      minH={300}
      canMaximize={false}
      canResize={true}
    >
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        background: 'var(--bg-surface)', overflowY: 'auto',
        padding: '14px', gap: '12px', minHeight: 0,
        color: 'var(--text-secondary)'
      }}>
        {/* Style block for local keyframes */}
        <style>{`
          @keyframes orb-glow {
            0%, 100% { box-shadow: 0 0 10px var(--synapse-pink-border), inset 0 0 5px var(--synapse-pink-bg); }
            50% { box-shadow: 0 0 25px var(--synapse-pink), inset 0 0 10px var(--synapse-pink-border); }
          }
          .orb-pulse-neon {
            width: 14px; height: 14px; borderRadius: 50%;
            background: var(--synapse-pink);
            animation: orb-glow 1.5s infinite ease-in-out;
            flex-shrink: 0;
          }
        `}</style>

        {activeSpark === null ? (
          // ── DASHBOARD VIEW (list all detected sparks) ──────────────────────
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold', letterSpacing: '0.05em', color: 'var(--text-primary)' }}>
                {t('synapse.sparksDetected').replace('{count}', String(epiphanies.length))}
              </span>
              <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                <button
                  onClick={runDream}
                  disabled={dreaming}
                  style={{
                    background: 'none', border: 'none', color: 'var(--synapse-cyan)',
                    fontSize: '11px', cursor: dreaming ? 'default' : 'pointer',
                    fontFamily: 'monospace', opacity: dreaming ? 0.6 : 1,
                  }}
                >
                  {dreaming ? t('synapse.dreaming') : t('synapse.dreamNow')}
                </button>
                <button
                  onClick={loadEpiphanies}
                  disabled={loadingList}
                  style={{
                    background: 'none', border: 'none', color: 'var(--synapse-pink)',
                    fontSize: '11px', cursor: 'pointer', fontFamily: 'monospace',
                  }}
                >
                  {loadingList ? t('synapse.refreshing') : t('synapse.refresh')}
                </button>
              </div>
            </div>

            {epiphanies.length === 0 ? (
              <div style={{
                padding: '36px 20px', textAlign: 'center', border: '1px dashed var(--border-subtle)',
                borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'center'
              }}>
                <span style={{ fontSize: '28px' }}>🌙</span>
                <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-muted)', maxWidth: '260px', lineHeight: 1.5 }}>
                  {t('synapse.emptyDashboard')}
                </span>
                <button
                  onClick={runDream}
                  disabled={dreaming}
                  style={{
                    background: 'var(--synapse-btn-bg)', border: '1px solid var(--synapse-btn-border)',
                    borderRadius: '8px', color: 'var(--synapse-btn-text)', fontSize: '12px',
                    fontFamily: 'monospace', fontWeight: 'bold', padding: '9px 22px',
                    cursor: dreaming ? 'default' : 'pointer', opacity: dreaming ? 0.6 : 1,
                    boxShadow: 'var(--synapse-btn-shadow)',
                  }}
                >
                  {dreaming ? t('synapse.dreaming') : `🌙 ${t('synapse.dreamNow')}`}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {epiphanies.map((ep) => {
                  const isDream = ep.kind === 'dream';
                  return (
                    <div
                      key={ep.id}
                      onClick={() => selectAndFocusSpark(ep)}
                      style={{
                        background: 'var(--synapse-card-bg)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '10px', padding: '12px 14px',
                        cursor: 'pointer', display: 'flex', flexDirection: 'column',
                        gap: '9px', transition: 'border-color 150ms, background-color 150ms'
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--synapse-pink)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; }}
                    >
                      {/* Kind badge + connection strength */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{
                          fontSize: '9px', fontWeight: 'bold', fontFamily: 'monospace',
                          padding: '2px 8px', borderRadius: '999px',
                          background: isDream ? 'rgba(170,59,255,0.15)' : 'var(--synapse-pink-bg)',
                          color: isDream ? 'var(--accent-obsidian-text)' : 'var(--synapse-pink)',
                          border: `1px solid ${isDream ? 'rgba(170,59,255,0.4)' : 'var(--synapse-pink-border)'}`,
                        }}>
                          {isDream ? `💭 ${t('synapse.kindDream')}` : `🔗 ${t('synapse.kindEcho')}`}
                        </span>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                          {isDream && ep.dbs != null ? `DBS ${ep.dbs}` : t('synapse.proximity').replace('{pct}', String(ep.similarity))}
                          {ep.offerable ? '  🔍' : ''}
                        </span>
                      </div>

                      {/* Endpoint A */}
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                        <span style={vaultPill('var(--synapse-pink)')}>{ep.sourceVault}</span>
                        <span style={tileLabel}>{ep.sourceLabel}</span>
                      </div>

                      {/* Connector */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: '2px' }}>
                        <span style={{ color: 'var(--synapse-cyan)', fontSize: '11px' }}>↕</span>
                        <div style={{ flex: 1, height: '1px', background: 'linear-gradient(to right, var(--synapse-pink-border), var(--synapse-cyan-border))' }} />
                      </div>

                      {/* Endpoint B */}
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                        <span style={vaultPill('var(--synapse-cyan)')}>{ep.targetVault}</span>
                        <span style={tileLabel}>{ep.targetLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          // ── ANALYSIS VIEW (focused epiphany details) ──────────────────────
          <>
          <EpiphanyAnalysisView
            activeSpark={activeSpark}
            onBack={() => setActiveSpark(null)}
            verdict={verdict}
            vBusy={vBusy}
            vMsg={vMsg}
            onInterpretLead={interpretLead}
            interpretation={interpretation}
            loading={loading}
            onGenerateSynthesis={generateSynthesis}
            onStopGeneration={stopGeneration}
          />
          {/* The synthesis card is the view's last block: the packs land right under its error line. */}
          <CreditPacksWhen when={[creditRefused, !loading]} testId="epiphany-credit-packs" />
          </>
        )}
      </div>
    </WidgetShell>
  );
}
