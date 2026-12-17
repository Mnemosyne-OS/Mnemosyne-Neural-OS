// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * IngestWavePrompt — governance gate for large DocWatch catch-up waves.
 *
 * When a rescan census counts a backlog above the configured threshold, the
 * engine holds pass 2 (embeds) and asks the human: start now, start slowed
 * down, or defer to a later boot. This stack of cards IS that question.
 * Non-modal by design — the governance tenet says the memory perceives and
 * the human governs, so the question must never hold the app hostage.
 *
 * [POLICY] A standing auto-approve rule can admit part of a gated wave without
 * a click. That admission is never an invisible door: it surfaces here as its
 * own card ("auto-approved by your rule", per-rule counts, revocable), and the
 * pending card says how many files already entered by rule.
 */
import { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../../i18n/useI18n';
import IngestGapCard from './IngestGapCard';

type Decision = 'start' | 'throttled' | 'defer';

const cardBtn = (accent: boolean): React.CSSProperties => ({
  flex: accent ? 1.2 : 1,
  padding: '6px 8px', borderRadius: 7, cursor: 'pointer',
  fontSize: 11, fontWeight: accent ? 600 : 400, whiteSpace: 'nowrap',
  background: accent ? 'rgba(167,139,250,0.16)' : 'var(--bg-surface)',
  border: accent ? '1px solid rgba(167,139,250,0.45)' : '1px solid var(--border-subtle)',
  color: accent ? 'hsla(258,85%,78%,1)' : 'var(--text-secondary)',
});

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

export default function IngestWavePrompt() {
  const { t } = useI18n();
  const [pending, setPending] = useState<IngestWaveState[]>([]);
  const [policyCards, setPolicyCards] = useState<IngestWaveEvent[]>([]);
  /**
   * [GAPS] Vaults whose wave just settled. The card decides for itself
   * whether it has anything honest to say and calls onEmpty otherwise, so
   * this list is 'waves that finished', not 'waves with a problem'.
   */
  const [gapVaults, setGapVaults] = useState<Array<{ vaultId: string; vaultName: string }>>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const etaText = useCallback((seconds: number | null): string | null => {
    if (seconds === null) return null;
    return seconds >= 90
      ? t('ingestWave.etaMin').replace('{n}', String(Math.round(seconds / 60)))
      : t('ingestWave.etaSec').replace('{n}', String(Math.max(1, Math.round(seconds))));
  }, [t]);

  // A wave that went pending before this component mounted (boot ordering)
  // must still get its prompt — rebuild from the live snapshots.
  useEffect(() => {
    let alive = true;
    window.mnemo.docwatch.getWaves()
      .then(res => {
        if (!alive) return;
        if (res.success && res.data) {
          setPending(res.data.waves.filter(w => w.status === 'pending'));
        } else if (res.error) {
          console.warn('[WAVE-PROMPT] getWaves failed:', res.error);
        }
      })
      .catch(err => console.warn('[WAVE-PROMPT] getWaves failed:', err));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const stop = window.mnemo.docwatch.onWave((evt: IngestWaveEvent) => {
      if (evt.kind === 'pending') {
        setPending(prev => [
          ...prev.filter(w => w.vaultId !== evt.vaultId),
          evt,
        ]);
        return;
      }
      // [POLICY] The rule-admission trace card — one per settle, dismissable.
      if (evt.kind === 'policy') {
        setPolicyCards(prev => [
          ...prev.filter(c => c.vaultId !== evt.vaultId),
          evt,
        ]);
        return;
      }
      // Any other lifecycle step means the question is answered or void.
      if (evt.kind === 'started' || evt.kind === 'deferred' || evt.kind === 'completed') {
        setPending(prev => prev.filter(w => w.vaultId !== evt.vaultId));
      }
      // [GAPS] A wave that FINISHED is the one moment the human is already
      // thinking about what just entered memory, so it is the only moment
      // "here is what did not" costs them nothing.
      if (evt.kind === 'completed') {
        setGapVaults(prev => [
          ...prev.filter(g => g.vaultId !== evt.vaultId),
          { vaultId: evt.vaultId, vaultName: evt.vaultName },
        ]);
      }
    });
    return () => { stop?.(); };
  }, []);

  const decide = useCallback(async (vaultId: string, decision: Decision) => {
    setBusy(prev => ({ ...prev, [vaultId]: true }));
    try {
      const res = await window.mnemo.docwatch.resolveWave(vaultId, decision);
      if (!res.success) {
        setErrors(prev => ({ ...prev, [vaultId]: res.error ?? 'unknown' }));
      } else {
        // resolved:false = the wave settled/was rebuilt meanwhile — either way
        // the question is gone; the wave events keep the panel truthful.
        setPending(prev => prev.filter(w => w.vaultId !== vaultId));
        setErrors(prev => {
          const next = { ...prev };
          delete next[vaultId];
          return next;
        });
      }
    } catch (err) {
      setErrors(prev => ({ ...prev, [vaultId]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(prev => ({ ...prev, [vaultId]: false }));
    }
  }, []);

  // [POLICY] Revoking from the trace card edits the manifest and hot-wires the
  // watcher — the rule is gone for every future census. The card stays until
  // dismissed so the human sees the revocation actually landed.
  const revoke = useCallback(async (vaultId: string, targetPath: string) => {
    const busyKey = `${vaultId}::revoke`;
    setBusy(prev => ({ ...prev, [busyKey]: true }));
    try {
      const res = await window.mnemo.docwatch.revokeAutoApprove(vaultId, targetPath);
      if (!res.success) {
        setErrors(prev => ({ ...prev, [vaultId]: res.error ?? 'unknown' }));
      } else {
        setPolicyCards(prev => prev.map(c => c.vaultId === vaultId
          ? { ...c, policy: c.policy?.filter(d => d.targetPath !== targetPath) }
          : c));
        setErrors(prev => {
          const next = { ...prev };
          delete next[vaultId];
          return next;
        });
      }
    } catch (err) {
      setErrors(prev => ({ ...prev, [vaultId]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(prev => ({ ...prev, [busyKey]: false }));
    }
  }, []);

  if (pending.length === 0 && policyCards.length === 0 && gapVaults.length === 0) return null;

  return (
    <div style={{
      // Placement belongs to ShellCardStack; this stack of cards only knows its
      // own shape. `pointerEvents` opts back in over the stack's `none`.
      pointerEvents: 'auto',
      display: 'flex', flexDirection: 'column', gap: 10, width: '100%',
    }}>
      {gapVaults.map(g => (
        <IngestGapCard
          key={`gap-${g.vaultId}`}
          vaultId={g.vaultId}
          vaultName={g.vaultName}
          onDismiss={() => setGapVaults(prev => prev.filter(x => x.vaultId !== g.vaultId))}
          onEmpty={() => setGapVaults(prev => prev.filter(x => x.vaultId !== g.vaultId))}
        />
      ))}
      {policyCards.map(card => (
        <div key={`policy-${card.vaultId}`} style={{
          background: 'var(--bg-menu)', border: '1px solid rgba(74,222,128,0.35)',
          borderRadius: 12, padding: '13px 14px',
          boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
          display: 'flex', flexDirection: 'column', gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14 }}>⚖</span>
            <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('ingestWave.policyTitle').replace('{vault}', card.vaultName)}
            </span>
            <button
              onClick={() => setPolicyCards(prev => prev.filter(c => c.vaultId !== card.vaultId))}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
              aria-label={t('ingestWave.policyDismiss')}
            >×</button>
          </div>
          <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {t('ingestWave.policyBody').replace('{count}', String(card.policyAdmitted))}
            {card.policyImmature > 0 && (
              <> {t('ingestWave.policyImmature').replace('{count}', String(card.policyImmature))}</>
            )}
          </div>
          {errors[card.vaultId] && (
            <div style={{
              fontSize: 10.5, lineHeight: 1.4, padding: '6px 8px', borderRadius: 6,
              color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
              border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
            }}>
              {t('ingestWave.error').replace('{error}', errors[card.vaultId] ?? '')}
            </div>
          )}
          {(card.policy ?? []).map(detail => (
            <div key={detail.targetPath} style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '5px 8px', borderRadius: 7, background: 'rgba(255,255,255,0.03)',
            }}>
              <span style={{
                flex: 1, fontSize: 10, fontFamily: 'monospace', color: 'var(--text-muted)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }} title={detail.targetPath}>
                {detail.patterns.join(', ')}
              </span>
              <button
                disabled={!!busy[`${card.vaultId}::revoke`]}
                onClick={() => void revoke(card.vaultId, detail.targetPath)}
                style={{ ...cardBtn(false), flex: 'none', fontSize: 10, padding: '4px 8px' }}
              >
                {busy[`${card.vaultId}::revoke`] ? t('ingestWave.policyRevoking') : t('ingestWave.policyRevoke')}
              </button>
            </div>
          ))}
        </div>
      ))}
      {pending.map(wave => {
        const eta = etaText(wave.etaSeconds);
        const decisionError = errors[wave.vaultId];
        return (
          <div key={wave.vaultId} style={{
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            borderRadius: 12, padding: '13px 14px',
            boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14 }}>⚖</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {t('ingestWave.title').replace('{vault}', wave.vaultName)}
              </span>
            </div>
            <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {t('ingestWave.body')
                .replace('{count}', String(wave.fileCount))
                .replace('{size}', mb(wave.totalBytes))}
              {eta && <> {t('ingestWave.eta').replace('{eta}', eta)}</>}
            </div>
            {/* [POLICY] What the standing rule already let through, stated on
                the question itself — the human decides on the true remainder. */}
            {wave.policyAdmitted > 0 && (
              <div style={{ fontSize: 10.5, color: 'hsla(140,60%,60%,1)' }}>
                {t('ingestWave.policyPending').replace('{admitted}', String(wave.policyAdmitted))}
                {wave.policyImmature > 0 && (
                  <> {t('ingestWave.policyPendingImmature').replace('{immature}', String(wave.policyImmature))}</>
                )}
              </div>
            )}
            {wave.previouslyDeferredAt && (
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {t('ingestWave.previouslyDeferred')
                  .replace('{date}', new Date(wave.previouslyDeferredAt).toLocaleDateString())}
              </div>
            )}
            {decisionError && (
              <div style={{
                fontSize: 10.5, lineHeight: 1.4, padding: '6px 8px', borderRadius: 6,
                color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
                border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
              }}>
                {t('ingestWave.error').replace('{error}', decisionError)}
              </div>
            )}
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                disabled={!!busy[wave.vaultId]}
                onClick={() => void decide(wave.vaultId, 'start')}
                style={cardBtn(true)}
              >{t('ingestWave.start')}</button>
              <button
                disabled={!!busy[wave.vaultId]}
                onClick={() => void decide(wave.vaultId, 'throttled')}
                style={cardBtn(false)}
              >{t('ingestWave.startThrottled')}</button>
              <button
                disabled={!!busy[wave.vaultId]}
                onClick={() => void decide(wave.vaultId, 'defer')}
                style={cardBtn(false)}
              >{t('ingestWave.defer')}</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
