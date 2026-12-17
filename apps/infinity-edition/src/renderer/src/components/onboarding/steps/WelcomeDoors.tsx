// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WelcomeDoors — the declarations a person makes before the usage tiles:
 * coming from another notes app (Obsidian, AFFiNE, Notion) or, for a developer,
 * from graphify (doc 208 §5.11), installing for an organisation, letting a coding agent
 * set the app up. On the usage step since 2026-10-29 (doc 192, Tony): they say
 * what the app is FOR, and the first screen keeps the language and the look.
 *
 * The two declarations are owned by the caller (StepIdentity hands them to the
 * wizard); the agent panel is local to this block.
 *
 * @module components/onboarding/steps/WelcomeDoors
 */
import { useState } from 'react';
import { Bot, Building2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { AgentConnectPanel } from '../../agentConnect/AgentConnectPanel';
import BrandMark, { type BrandName } from '../BrandMark';

export type NotesSource = BrandName;

/** Brand names are not translated; the line under each is. */
const SOURCES: ReadonlyArray<{ id: NotesSource; name: string; color: string }> = [
  { id: 'obsidian', name: 'Obsidian', color: 'var(--accent-obsidian-text)' },
  { id: 'logseq', name: 'Logseq', color: 'var(--accent-success-text)' },
  { id: 'affine', name: 'AFFiNE', color: 'var(--accent-info-text)' },
  { id: 'notion', name: 'Notion', color: 'var(--text-primary)' },
  // Offered to developers only (`dev`): it maps code, not notes.
  { id: 'graphify', name: 'graphify', color: 'var(--accent-info-text)' },
];

interface Props {
  sources: Record<NotesSource, boolean>;
  /** A developer profile is ticked: the graphify tile is offered. */
  dev?: boolean;
  enterprise: boolean;
  onToggleSource: (id: NotesSource) => void;
  onToggleEnterprise: () => void;
  /** When given, the agent panel opens on the stage instead of under the door. */
  onAgentToggle?: (open: boolean) => void;
}

export default function WelcomeDoors({ sources, dev = false, enterprise, onToggleSource, onToggleEnterprise, onAgentToggle }: Props) {
  const { t } = useI18n();
  // The coding-agent door (doc 155 lot 3): the person's agent sets the app up.
  const [agentOpen, setAgentOpen] = useState(false);
  return (
    <div data-testid="welcome-doors" style={{ display: 'flex', flexDirection: 'column', gap: '10px', textAlign: 'left' }}>
      {/* ── Coming from another notes app: Obsidian, Logseq, AFFiNE, Notion (Tony, 30/10).
          One tile each, any number ticked; the stage says what each one becomes. */}
      <div data-testid="welcome-notes-sources" style={{ padding: '11px 14px', borderRadius: '12px', background: 'var(--accent-obsidian-bg)', border: '1.5px solid var(--accent-obsidian-border)' }}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-obsidian-text)', marginBottom: '8px' }}>
          {t('onboarding.notesSources.question')}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
          {SOURCES.filter(src => dev || src.id !== 'graphify').map(src => {
            const on = sources[src.id];
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => onToggleSource(src.id)}
                aria-pressed={on}
                data-testid={`welcome-source-${src.id}`}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', textAlign: 'left',
                  padding: '8px 10px', borderRadius: '10px', cursor: 'pointer',
                  background: on ? 'var(--bg-surface)' : 'transparent',
                  border: `1.5px solid ${on ? 'var(--accent-obsidian-text)' : 'var(--border-subtle)'}`,
                  boxShadow: on ? '0 0 12px var(--accent-obsidian-glow)' : 'none',
                  transition: 'all 180ms ease-out',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <span style={{ color: src.color }}><BrandMark name={src.id} size={15} /></span>{src.name}
                  {on && <span aria-hidden style={{ marginLeft: 'auto', color: 'var(--accent-obsidian-text)' }}>✓</span>}
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                  {t(`onboarding.notesSources.${src.id}Sub` as Parameters<typeof t>[0])}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Enterprise door ───────────────────────────────────────────────
          The self-hosted route (doc 97 §4) was built and then had no way in:
          the first screen an organisation met offered somebody else's cloud,
          and their own server lived four steps later behind a 5-character tab.
          This says it on screen one.

          It is a DECLARATION, not a configuration: nothing here asks for an
          address. All it does is decide which rail the LLM step opens on — and
          that effect is named on the step itself, so the button is never a
          control with no visible consequence. */}
      <button
        onClick={onToggleEnterprise}
        aria-pressed={enterprise}
        data-testid="welcome-enterprise"
        style={{
          display: 'flex', alignItems: 'center', gap: '12px',
          padding: '11px 14px', borderRadius: '12px', cursor: 'pointer',
          width: '100%', textAlign: 'left',
          background: 'var(--accent-info-bg)',
          border: `1.5px solid ${enterprise ? 'var(--accent-info-text)' : 'var(--accent-info-border)'}`,
          boxShadow: enterprise ? '0 0 14px var(--accent-info-border-hover)' : 'none',
          transition: 'all 180ms ease-out',
        }}
      >
        <Building2
          size={18}
          strokeWidth={1.6}
          color="var(--accent-info-text)"
          style={{ flexShrink: 0 }}
          aria-hidden
        />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{
            display: 'block', fontSize: '12px', fontWeight: 600,
            color: 'var(--accent-info-text)', marginBottom: '2px',
          }}>
            {t('welcome.enterprise_title')}
          </span>
          <span style={{
            display: 'block', fontSize: '11px',
            color: 'var(--text-secondary)', lineHeight: 1.4,
          }}>
            {t('welcome.enterprise_desc')}
          </span>
        </span>
        {/* Same radio indicator as the Obsidian callout above: two declarations
            of the same kind must not look like two different mechanisms. */}
        <span style={{
          width: '17px', height: '17px', borderRadius: '50%', flexShrink: 0,
          border: `2px solid ${enterprise ? 'var(--accent-info-text)' : 'var(--border-subtle)'}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 180ms ease-out',
        }}>
          {enterprise && (
            <span style={{
              width: '7px', height: '7px', borderRadius: '50%',
              background: 'var(--accent-info-text)',
            }} />
          )}
        </span>
      </button>

      {/* ── Coding-agent door (doc 155 lot 3) ───────────────────────────────
          A developer's agent (Claude Code, Cursor, Antigravity) can do the
          rest of this wizard: connect it here, then ask it. The panel only
          writes an agent's config on a click inside it. */}
      <button
        onClick={() => { const next = !agentOpen; setAgentOpen(next); onAgentToggle?.(next); }}
        aria-expanded={agentOpen}
        data-testid="welcome-agent"
        style={{
          display: 'flex', alignItems: 'center', gap: '12px',
          padding: '11px 14px', borderRadius: '12px', cursor: 'pointer',
          width: '100%', textAlign: 'left',
          background: 'var(--bg-surface)',
          border: `1.5px solid ${agentOpen ? 'var(--accent-success-text)' : 'var(--border-subtle)'}`,
          transition: 'all 180ms ease-out',
        }}
      >
        <Bot size={18} strokeWidth={1.6} color="var(--accent-success-text)" style={{ flexShrink: 0 }} aria-hidden />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>
            {t('agentConnect.welcomeTitle')}
          </span>
          <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
            {t('agentConnect.welcomeDesc')}
          </span>
        </span>
      </button>
      {agentOpen && !onAgentToggle && <AgentConnectPanel />}
    </div>
  );
}
