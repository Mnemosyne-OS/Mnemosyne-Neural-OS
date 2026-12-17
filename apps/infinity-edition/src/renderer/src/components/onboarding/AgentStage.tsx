// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgentStage — the coding-agent panel (doc 155 lot 3) on the stage of « Ton
 * usage » while its door is open (Tony, 29/10): beside the usage tiles rather
 * than pushing them and Continue down the column. Under it, two cards: the MCP
 * server, with the sentence to give the IDE's agent so it installs it, and the
 * SDK and boilerplate to build one's own apps, from MnemoHub › Dev.
 *
 * @module components/onboarding/AgentStage
 */
import { useState } from 'react';
import { Bot, Copy, Check } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { AgentConnectPanel } from '../agentConnect/AgentConnectPanel';

type Badge = 'mcp' | 'boilerplate' | 'sdk';

const card = { padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--accent-success-text)', display: 'flex', flexDirection: 'column', gap: 10 } as const;
const cardTitle = { fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' } as const;
const cardBody = { margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 } as const;

function Badges({ list }: { list: readonly Badge[] }) {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {list.map(b => (
        <span key={b} style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', padding: '3px 10px', borderRadius: 999, color: 'var(--accent-success-text)', border: '1px solid color-mix(in srgb, var(--accent-success-text) 45%, transparent)', background: 'color-mix(in srgb, var(--accent-success-text) 10%, transparent)' }}>
          {t(`onboarding.agentStage.badge.${b}` as Parameters<typeof t>[0])}
        </span>
      ))}
    </div>
  );
}

export default function AgentStage() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const prompt = t('onboarding.agentStage.prompt');
  const copy = () => {
    navigator.clipboard.writeText(prompt).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1800); },
      (err: unknown) => console.warn('[AgentStage] copy failed:', err),
    );
  };

  return (
    <section data-testid="onboarding-agent-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent-success-text)' }}>
        <Bot size={14} aria-hidden />{t('agentConnect.welcomeTitle')}
      </div>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('agentConnect.welcomeDesc')}</p>
      <AgentConnectPanel />

      {/* The MCP server: the sentence that has the IDE's agent install it. */}
      <div style={card}>
        <Badges list={['mcp']} />
        <div style={cardTitle}>{t('onboarding.agentStage.mcpTitle')}</div>
        <p style={cardBody}>{t('onboarding.agentStage.mcpBody')}</p>
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('onboarding.agentStage.promptLabel')}</div>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <code data-testid="onboarding-agent-prompt" style={{ flex: 1, padding: '10px 12px', borderRadius: 8, fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap', background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
            {prompt}
          </code>
          <button type="button" onClick={copy} aria-label={t('onboarding.agentStage.copy')} title={t('onboarding.agentStage.copy')} style={{ padding: 8, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: copied ? 'var(--accent-success-text)' : 'var(--text-secondary)' }}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
        </div>
      </div>

      {/* One's own apps: no prompt, where to go once installed. */}
      <div style={card}>
        <Badges list={['sdk', 'boilerplate']} />
        <div style={cardTitle}>{t('onboarding.agentStage.buildTitle')}</div>
        <p style={cardBody}>{t('onboarding.agentStage.buildBody')}</p>
        <p style={{ ...cardBody, color: 'var(--text-primary)' }}>{t('onboarding.agentStage.buildWhere')}</p>
      </div>
    </section>
  );
}
