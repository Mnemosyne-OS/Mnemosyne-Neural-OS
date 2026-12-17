// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgentConnectPanel — connect the person's coding agent to the app, so the
 * agent can set it up (doc 155 lot 3). Shown on the wizard's first screen and
 * in Settings › Agents.
 *
 * One row per agent. Cursor and Antigravity: a "Connect" button that writes
 * the app's two MCP servers into their config (main keeps every other server
 * of the file). Claude Code: the two `claude mcp add` lines to copy, because
 * the app never writes `~/.claude.json`. Then one sentence to say to the agent.
 *
 * 🎭 Three states (loading, error, data), and an AppImage install says why
 * only the npx line is offered.
 *
 * Style: glass rows and buttons, the chosen state in green (style-cartouche).
 * @module agentConnect/AgentConnectPanel
 */
import type { CSSProperties } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { useAgentConnect, type AgentConnectState, type AgentConnectStatus as Status } from './useAgentConnect';

type Translate = ReturnType<typeof useI18n>['t'];
type Ide = Status['ides'][number];

const glass: CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 22%, transparent)',
  borderRadius: '9px',
};
const button: CSSProperties = { ...glass, padding: '6px 12px', fontSize: '12px', cursor: 'pointer', color: 'var(--text-primary)', whiteSpace: 'nowrap' };
const chosen: CSSProperties = {
  ...button, cursor: 'default', fontWeight: 600, color: 'var(--accent-success-text)',
  background: 'color-mix(in srgb, var(--accent-success-text) 18%, transparent)',
  border: '1px solid color-mix(in srgb, var(--accent-success-text) 60%, transparent)',
};
const code: CSSProperties = {
  ...glass, display: 'block', padding: '7px 9px', fontSize: '11px', fontFamily: 'var(--font-mono, monospace)',
  color: 'var(--text-primary)', overflowX: 'auto', whiteSpace: 'pre', textAlign: 'left',
};

export function AgentConnectPanel() {
  const { t } = useI18n();
  const state = useAgentConnect(t);
  const { status, loadError } = state;

  if (loadError) {
    return <div data-testid="agent-connect" style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{t('agentConnect.statusFailed')}</div>;
  }
  if (!status) {
    return <div data-testid="agent-connect" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>…</div>;
  }
  return <AgentConnectRows status={status} state={state} t={t} />;
}

/** The loaded panel: the build warnings, one row per agent, then the sentence to say. */
function AgentConnectRows({ status, state, t }: { status: Status; state: AgentConnectState; t: Translate }) {
  const { busy, copied } = state;
  const anyConnected = status.ides.some((i) => i.state === 'connected');
  // 2026-11-14 (AGT-4): Claude Code has no « Connected » state here (the app
  // does not read ~/.claude.json), so a copied line is the gesture that makes
  // the next step current: « Restart the agent » is no longer greyed after it.
  const nextStepReady = anyConnected || copied !== null;
  const canWrite = busy === null && status.bundled && status.stable && status.packaged;

  return (
    <div data-testid="agent-connect" style={{ display: 'flex', flexDirection: 'column', gap: '10px', textAlign: 'left' }}>
      <BuildWarnings status={status} t={t} />
      {status.ides.map((ide) => (
        <AgentRow key={ide.id} ide={ide} status={status} state={state} canWrite={canWrite} t={t} />
      ))}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span data-testid="agent-connect-then" style={{ fontSize: '12px', color: nextStepReady ? 'var(--text-primary)' : 'var(--text-muted)' }}>{t('agentConnect.then')}</span>
        <code data-testid="agent-connect-prompt" style={code}>{t('agentConnect.prompt')}</code>
      </div>
    </div>
  );
}

/** No bundled server, a dev build, an unstable path (AppImage): each said above the rows. */
function BuildWarnings({ status, t }: { status: Status; t: Translate }) {
  return (
    <>
      {!status.bundled && <span style={{ fontSize: '12px', color: 'var(--accent-warning-text)' }}>{t('agentConnect.noBundle')}</span>}
      {!status.packaged && <span style={{ fontSize: '12px', color: 'var(--accent-warning-text)' }}>{t('agentConnect.err.DEV_BUILD')}</span>}
      {!status.stable && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <span style={{ fontSize: '12px', color: 'var(--accent-warning-text)' }}>{t('agentConnect.unstable')}</span>
          <code style={code}>{status.npxFallback}</code>
        </div>
      )}
    </>
  );
}

interface AgentRowProps { ide: Ide; status: Status; state: AgentConnectState; canWrite: boolean; t: Translate }

/** One agent: its name and Connect state, its notes, its error, and Claude Code's lines. */
function AgentRow({ ide, status, state, canWrite, t }: AgentRowProps) {
  const { rowError } = state;
  return (
    <div data-testid={`agent-connect-${ide.id}`} style={{ ...glass, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>{ide.label}</span>
        {ide.kind === 'json' && ide.state === 'connected' && <span style={chosen}>✓ {t('agentConnect.connected')}</span>}
        {ide.kind === 'json' && ide.state !== 'connected' && ide.state !== null && (ide.present || ide.state !== 'none') && (
          <button
            type="button"
            disabled={!canWrite}
            onClick={() => void state.connect(ide.id)}
            style={{ ...button, opacity: canWrite ? 1 : 0.5 }}
          >
            {t('agentConnect.connect')}
          </button>
        )}
      </div>
      <AgentRowNotes ide={ide} t={t} />
      {rowError[ide.id] && <span role="status" style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>{rowError[ide.id]}</span>}
      {/* AGT-4: « Copy » / « Copied » as words; the glyph « ⧉ » alone said nothing. */}
      {ide.kind === 'cli' && status.claudeCommands.map((line) => (
        <CommandLine key={line} line={line} state={state} t={t} />
      ))}
    </div>
  );
}

/** What a JSON-config agent's state means: unreadable, absent, or someone else's entry. */
function AgentRowNotes({ ide, t }: { ide: Ide; t: Translate }) {
  return (
    <>
      {ide.kind === 'json' && ide.state === null && (
        <span style={{ fontSize: '11px', color: 'var(--accent-warning-text)' }}>{t('agentConnect.err.UNREADABLE_CONFIG')}</span>
      )}
      {ide.kind === 'json' && ide.state === 'none' && !ide.present && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('agentConnect.notFound')}</span>
      )}
      {ide.kind === 'json' && (ide.state === 'foreign' || ide.state === 'partial' || ide.state === 'stale') && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t(`agentConnect.state.${ide.state}`)}</span>
      )}
    </>
  );
}

/** One `claude mcp add` line with its Copy button, and the clipboard's refusal under it. */
function CommandLine({ line, state, t }: { line: string; state: AgentConnectState; t: Translate }) {
  const { copied, copyRefused } = state;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
        <code style={{ ...code, flex: 1, minWidth: 0 }}>{line}</code>
        <button type="button" onClick={() => void state.copy(line)} style={copied === line && copyRefused !== line ? chosen : button}>
          {copied === line && copyRefused !== line ? `✓ ${t('agentConnect.copied')}` : t('agentConnect.copy')}
        </button>
      </div>
      {copyRefused === line && (
        <span role="status" data-testid="agent-connect-copy-refused" style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>
          {t('agentConnect.copyRefused')}
        </span>
      )}
    </div>
  );
}
