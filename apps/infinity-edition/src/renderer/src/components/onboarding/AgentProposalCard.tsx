// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgentProposalCard — the first-run plan an agent proposed, shown over the
 * wizard (doc 155 lot 2). The person uses it or ignores it.
 *
 * 🚨 "Use" fills the wizard's screens; it writes nothing. The person still
 * walks each screen, and the wizard's own final save writes the setup.
 *
 * 🚨 The folder numbers come from the APP (main measured them), never from
 * the agent. A walk that stopped early prints "at least".
 *
 * Style: glass card on a dark veil, the main action tinted green
 * (style-cartouche §1, §5). Labels of one or two words.
 * @module onboarding/AgentProposalCard
 */
import { useEffect, type CSSProperties } from 'react';
import { useI18n, LANGUAGES, type LangCode } from '../../i18n/useI18n';
import { formatMeasure, planForWizard, type AgentPlan } from './agentPlan';
import { CLOUD_PROVIDERS, LLM_LOCAL_OPTIONS } from '../settings/api/models.catalog';
import { SPINE_FULL_NAME } from '../../lib/spineColors';

export interface AgentProposal {
  id: string;
  plan: AgentPlan;
  measures: Array<{ path: string; files: number; bytes: number; partial: boolean }>;
}

interface Props {
  proposal: AgentProposal;
  enterprise: boolean;
  onUse: () => void;
  onIgnore: () => void;
}

/** Glass over the veil, from the theme's own text colour (light on dark, dark on light). */
const veilGlass: CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 9%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 22%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 30%, transparent)',
};
const button: CSSProperties = {
  ...veilGlass, padding: '9px 18px', borderRadius: '9px', fontSize: '13px', cursor: 'pointer', color: 'var(--text-primary)',
};
const primary: CSSProperties = {
  ...button, fontWeight: 600,
  background: 'color-mix(in srgb, var(--accent-success-text) 24%, transparent)',
  border: '1px solid color-mix(in srgb, var(--accent-success-text) 60%, transparent)',
};

function modelLabel(id: string): string {
  return LLM_LOCAL_OPTIONS.find((o) => o.value === id)?.label ?? CLOUD_PROVIDERS[id]?.label ?? id;
}

export default function AgentProposalCard({ proposal, enterprise, onUse, onIgnore }: Props) {
  const { t, lang } = useI18n();
  const { plan } = proposal;

  // Escape answers "Ignore", like the other review dialogs; a click outside does nothing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onIgnore(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onIgnore]);
  const { patch, dropped } = planForWizard(plan, enterprise);
  const rows: Array<{ label: string; value: string[] }> = [];

  if (patch.userName) rows.push({ label: t('onboarding.agentPlan.userName'), value: [patch.userName] });
  if (patch.aiName) rows.push({ label: t('onboarding.agentPlan.aiName'), value: [patch.aiName] });
  if (plan.language) rows.push({ label: t('onboarding.agentPlan.language'), value: [LANGUAGES[plan.language as LangCode]?.label ?? plan.language] });
  if (patch.identity) {
    rows.push({
      label: t('onboarding.agentPlan.identity'),
      value: [patch.identity.map((k) => t(`onboarding.identity.options.${k}.label` as Parameters<typeof t>[0]) || k).join(', ')],
    });
  }
  if (proposal.measures.length > 0) {
    rows.push({
      label: t('onboarding.agentPlan.folders'),
      value: proposal.measures.map((m) => {
        const f = formatMeasure(m, lang);
        const numbers = t(f.partial ? 'onboarding.agentPlan.folderSizeAtLeast' : 'onboarding.agentPlan.folderSize', { files: f.files, size: f.size });
        return `${m.path} · ${numbers}`;
      }),
    });
  }
  if (patch.workspaceRepos) rows.push({ label: t('onboarding.agentPlan.repos'), value: patch.workspaceRepos });
  if (patch.llmModel) rows.push({ label: t('onboarding.agentPlan.model'), value: [modelLabel(patch.llmModel)] });
  if (typeof patch.voiceEnabled === 'boolean') {
    rows.push({ label: t('onboarding.agentPlan.voice'), value: [t(patch.voiceEnabled ? 'onboarding.agentPlan.voiceOn' : 'onboarding.agentPlan.voiceOff')] });
  }
  if (patch.spinePreferences) {
    rows.push({ label: t('onboarding.agentPlan.spines'), value: [patch.spinePreferences.primary.map((s) => SPINE_FULL_NAME[s] ?? s).join(', ')] });
  }
  if (dropped.length > 0) {
    rows.push({
      label: t('onboarding.agentPlan.ignored'),
      value: dropped.map((d) => `${d.value} · ${t(`onboarding.agentPlan.reason.${d.reason}` as Parameters<typeof t>[0])}`),
    });
  }

  return (
    <div
      data-testid="agent-proposal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-proposal-title"
      style={{
        position: 'fixed', inset: 0, zIndex: 60,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'color-mix(in srgb, var(--bg-void) 55%, transparent)', backdropFilter: 'blur(4px)',
      }}
    >
      <div style={{
        ...veilGlass, width: 'min(560px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 64px)', overflowY: 'auto',
        borderRadius: '16px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px', boxSizing: 'border-box',
      }}>
        <h2 id="agent-proposal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('onboarding.agentPlan.title')}
        </h2>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(90px, auto) 1fr', gap: '8px 14px', fontSize: '12.5px' }}>
          {rows.map((r) => (
            <div key={r.label} style={{ display: 'contents' }}>
              <dt style={{ color: 'var(--text-muted)' }}>{r.label}</dt>
              <dd style={{ margin: 0, color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: '3px', overflowWrap: 'anywhere' }}>
                {r.value.map((v) => <span key={v}>{v}</span>)}
              </dd>
            </div>
          ))}
        </dl>
        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{t('onboarding.agentPlan.youConfirm')}</span>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" onClick={onIgnore} style={button}>{t('onboarding.agentPlan.ignore')}</button>
          <button type="button" onClick={onUse} style={primary} autoFocus>{t('onboarding.agentPlan.use')}</button>
        </div>
      </div>
    </div>
  );
}
