// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpaceTab — the Hub's third section, the developer's space: plug a coding
 * agent into the memory, open the dev tools, then the creator's own apps.
 *
 * It builds nothing new: every tool here already exists (the Dev desktop and
 * its windows, doc 131; Ariadne, doc 93; Settings › Agents, doc 133; the
 * creator dashboard). This section is the one place that gathers them.
 *
 * Field, 07/10: the tools come FIRST (they are what a developer comes back for),
 * and the agent setup folds away once it is done — « once it's done there's no
 * need to see it again ». The fold is remembered on this machine; folded, the
 * live connection line stays, so the person still sees the agent is plugged in.
 *
 * 🚨 The connection line says what the host MEASURES: that the MCP server has
 * N connections open on the SDK door. It never says which agent holds them.
 *
 * @module widgets/mnemohub/DevSpaceTab
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AGENT_TARGETS, DEFAULT_AGENT, agentPromptParts, mcpLiveFrom, type AgentId, type AgentSnippet, type McpLiveState } from './agentConnect';
import { openDevDesktop, openDevWindow, type DevWindowId } from '../../../lib/hubDeepLink';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { launchAppById } from '../launchApp';
import { copyToClipboard } from '../../../utils/clipboard';
import { DevSpotlight, type DevSlide } from './DevSpotlight';
import type { SubmitPath } from './SubmitAppForm';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Rule 9: a bridge that never answers ends the loading state. */
const BRIDGE_DEADLINE_MS = 15_000;
/** How long « Copied » stays on a button. */
const COPIED_MS = 1_800;
const ARIADNE_ID = '@mnemosyne-plugins/ariadne';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The agent setup folded away (a per-machine convenience: lost, it is simply open again). */
const FOLD_KEY = 'mnemo:hub.devSpace.connectFolded';
function readFolded(): boolean {
  try { return localStorage.getItem(FOLD_KEY) === '1'; } catch (e) { console.warn('[MnemoHub] fold not readable', e); return false; }
}
function writeFolded(on: boolean): void {
  try { if (on) localStorage.setItem(FOLD_KEY, '1'); else localStorage.removeItem(FOLD_KEY); } catch (e) { console.warn('[MnemoHub] fold not saved: it will be open next time', e); }
}

const sectionTitle: React.CSSProperties = {
  fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase',
  color: 'var(--text-secondary)', margin: '0 0 10px',
};

/**
 * The Hub's Dev section. It plugs no agent in itself (the person pastes the
 * block or the briefing) and never claims which agent holds a connection.
 */
export function DevSpaceTab({ t, compact, onOpenDashboard, onOpenCreatorFlow, children }: {
  t: T;
  compact: boolean;
  onOpenDashboard: () => void;
  /** Opens the creator flow on one of its segments (economy, linked dev apps). */
  onOpenCreatorFlow: (path: SubmitPath) => void;
  /** The creator's publications, rendered by the Hub (it owns their state). */
  children?: ReactNode;
}) {
  const [live, setLive] = useState<McpLiveState>({ kind: 'loading' });
  const [agent, setAgent] = useState<AgentId>(DEFAULT_AGENT.id);
  const [copied, setCopied] = useState<string | null>(null);
  /** Which briefing: a first contact, or sorting a large development history. */
  const [briefing, setBriefing] = useState<'start' | 'projects'>('start');
  const [copyError, setCopyError] = useState<string | null>(null);
  const [toolNote, setToolNote] = useState<string | null>(null);
  const [ariadneBusy, setAriadneBusy] = useState(false);
  const [folded, setFolded] = useState(readFolded);
  const toggleFold = () => setFolded((v) => { writeFolded(!v); return !v; });
  const alive = useRef(true);

  const readLive = useCallback(() => {
    setLive({ kind: 'loading' });
    withDeadlineCode(window.mnemo.sdkApps.list(), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      if (r.success) setLive(mcpLiveFrom(r.data));
      else setLive({ kind: 'error', error: r.error ?? 'NO_DATA' });
    }, (e: unknown) => { if (alive.current) setLive({ kind: 'error', error: errText(e) }); });
  }, []);

  useEffect(() => {
    alive.current = true;
    readLive();
    return () => { alive.current = false; };
  }, [readLive]);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);

  // The host's clipboard first (utils/clipboard): the web API rejects with
  // « Write permission denied » whenever this window is not focused.
  const copy = (key: string, text: string) => {
    setCopyError(null);
    void copyToClipboard(text).then((ok) => {
      if (!alive.current) return;
      if (ok) setCopied(key);
      else setCopyError(t('hub.devSpace.copyFailedReason'));
    });
  };

  // Rule 9: a launcher that never answers ends the busy state and says so.
  const launchAriadne = () => {
    if (ariadneBusy) return;
    setToolNote(null);
    setAriadneBusy(true);
    withDeadlineCode(launchAppById(ARIADNE_ID), 'LAUNCH_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      setAriadneBusy(false);
      if (r.success) return;
      setToolNote(r.error === 'NOT_INSTALLED' ? t('hub.devSpace.tool.ariadneMissing') : `${t('hub.devSpace.tool.launchFailed')} ${r.detail ?? r.error ?? ''}`);
    }, (e: unknown) => {
      console.error('[MnemoHub] Ariadne launch failed:', e);
      if (!alive.current) return;
      setAriadneBusy(false);
      setToolNote(`${t('hub.devSpace.tool.launchFailed')} ${errText(e)}`);
    });
  };

  // The board answers in the event's detail: a refusal is SAID, never a press with no effect.
  const goDevDesktop = () => {
    setToolNote(null);
    const outcome = openDevDesktop();
    if (outcome === 'ambiguous') setToolNote(t('nav.devDesktopAmbiguous'));
    else if (outcome === 'full') setToolNote(t('nav.devDesktopFull'));
    // `license`: the license wall is up and says why; a note here would contradict it
    else if (outcome === 'unheard') setToolNote(t('hub.devSpace.tool.unheard'));
  };
  const goDevWindow = (id: DevWindowId) => {
    setToolNote(null);
    if (openDevWindow(id) !== 'opened') setToolNote(t('hub.devSpace.tool.unheard'));
  };

  const target = AGENT_TARGETS.find(a => a.id === agent) ?? DEFAULT_AGENT;

  // Economy, building, then what a plugged-in agent already does here.
  const slides: DevSlide[] = [
    { id: 'economy', icon: '💸', accent: 'var(--hub-green)', eyebrowKey: 'hub.devSpace.slide.economy.eyebrow', titleKey: 'hub.devSpace.slide.economy.title', bodyKey: 'hub.devSpace.slide.economy.body',
      cta: { labelKey: 'hub.devSpace.slide.economy.cta', onClick: () => onOpenCreatorFlow('economy') } },
    { id: 'cartridge', icon: '🧩', accent: 'var(--hub-accent)', eyebrowKey: 'hub.devSpace.slide.cartridge.eyebrow', titleKey: 'hub.devSpace.slide.cartridge.title', bodyKey: 'hub.devSpace.slide.cartridge.body',
      code: 'npm install @mnemosyne_os/cartridge-sdk',
      cta: { labelKey: 'hub.devSpace.slide.cartridge.cta', onClick: () => document.getElementById('hub-my-apps-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) } },
    { id: 'app', icon: '⚙️', accent: 'var(--hub-sky)', eyebrowKey: 'hub.devSpace.slide.app.eyebrow', titleKey: 'hub.devSpace.slide.app.title', bodyKey: 'hub.devSpace.slide.app.body',
      code: 'npm create @mnemosyne_os/app my-app' },
    { id: 'recall', icon: '🧠', accent: 'var(--hub-orchid)', eyebrowKey: 'hub.devSpace.slide.useCase', titleKey: 'hub.devSpace.slide.recall.title', bodyKey: 'hub.devSpace.slide.recall.body' },
    { id: 'collision', icon: '🧵', accent: 'var(--hub-amber)', eyebrowKey: 'hub.devSpace.slide.useCase', titleKey: 'hub.devSpace.slide.collision.title', bodyKey: 'hub.devSpace.slide.collision.body',
      cta: { labelKey: 'hub.devSpace.slide.collision.cta', onClick: launchAriadne } },
    { id: 'mailbox', icon: '📬', accent: 'var(--hub-pink)', eyebrowKey: 'hub.devSpace.slide.useCase', titleKey: 'hub.devSpace.slide.mailbox.title', bodyKey: 'hub.devSpace.slide.mailbox.body',
      cta: { labelKey: 'hub.devSpace.slide.mailbox.cta', onClick: goDevDesktop } },
  ];

  // The briefing lives in the locales: a person sends a prompt in their own
  // language, and the agent answers them in it. Tool names stay verbatim.
  const promptParts = agentPromptParts(target);
  // The « large dev history » briefing names the app's own buttons: they come
  // from the keys the app shows, so a renamed button renames the briefing.
  // Where the embedding engine is installed, in both briefings.
  const engine = { intelligence: t('nav.api'), embedding: t('api.col01.title') };
  const agentPrompt = briefing === 'projects'
    ? t('hub.devSpace.prompt.projects', {
        agent: target.name, file: promptParts.file, config: promptParts.config, ...engine,
        newVault: t('vaultManager.newVault').replace(/^\+\s*/, ''),
        watched: t('watchedFolders.open'),
        lexical: t('vaultPanel.lexicalOnly'),
        overlap: t('overlap.title'),
        governance: t('nav.governance'),
        attention: t('vaultWidget.ragAttention'),
      })
    : t('hub.devSpace.prompt.body', { agent: target.name, file: promptParts.file, config: promptParts.config, ...engine });

  const tools: { id: string; icon: string; titleKey: string; descKey: string; onClick: () => void; accent: string }[] = [
    { id: 'desktop', icon: '🖥️', titleKey: 'hub.devSpace.tool.desktop', descKey: 'hub.devSpace.tool.desktopDesc', onClick: goDevDesktop, accent: 'var(--hub-amber)' },
    { id: 'station', icon: '📡', titleKey: 'hub.devSpace.tool.station', descKey: 'hub.devSpace.tool.stationDesc', onClick: () => goDevWindow('dev-station'), accent: 'var(--hub-accent)' },
    { id: 'chantier', icon: '⚒', titleKey: 'hub.devSpace.tool.chantier', descKey: 'hub.devSpace.tool.chantierDesc', onClick: () => goDevWindow('chantier'), accent: 'var(--hub-amber)' },
    { id: 'night-translate', icon: '☾', titleKey: 'hub.devSpace.tool.nightTranslate', descKey: 'hub.devSpace.tool.nightTranslateDesc', onClick: () => goDevWindow('night-translate'), accent: 'var(--hub-sky)' },
    { id: 'ariadne', icon: '🧵', titleKey: 'hub.devSpace.tool.ariadne', descKey: 'hub.devSpace.tool.ariadneDesc', onClick: launchAriadne, accent: 'var(--hub-orchid)' },
    { id: 'agents', icon: '⌬', titleKey: 'hub.devSpace.tool.agents', descKey: 'hub.devSpace.tool.agentsDesc', onClick: () => openSettingsAt({ page: 'agents' }), accent: 'var(--hub-green)' },
    { id: 'logs', icon: '>_', titleKey: 'hub.devSpace.tool.logs', descKey: 'hub.devSpace.tool.logsDesc', onClick: () => goDevWindow('dev-logs'), accent: 'var(--hub-sky)' },
    { id: 'diagnostics', icon: '◇', titleKey: 'hub.devSpace.tool.diagnostics', descKey: 'hub.devSpace.tool.diagnosticsDesc', onClick: () => goDevWindow('dev-diagnostics'), accent: 'var(--hub-blue)' },
    { id: 'dashboard', icon: '📊', titleKey: 'hub.devSpace.tool.dashboard', descKey: 'hub.devSpace.tool.dashboardDesc', onClick: onOpenDashboard, accent: 'var(--hub-pink)' },
  ];

  const renderSnippet = (s: AgentSnippet, i: number) => {
    const key = `${target.id}:${i}`;
    return (
      <div key={key} style={{ marginTop: i ? '12px' : 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
            {s.kind === 'command' ? t('hub.devSpace.runInTerminal') : t('hub.devSpace.pasteInto')}{' '}
            {s.kind === 'file' && <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>{s.where}</code>}
          </span>
          <button
            type="button"
            className="hub-action-btn"
            onClick={() => copy(key, s.text)}
            style={{
              fontSize: '0.74rem', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer', outline: 'none',
              border: `1px solid color-mix(in srgb, ${target.accent} 45%, transparent)`,
              background: copied === key ? `color-mix(in srgb, ${target.accent} 18%, transparent)` : 'transparent',
              color: copied === key ? target.accent : 'var(--text-primary)',
            }}
          >
            {copied === key ? t('hub.devSpace.copied') : t('hub.devSpace.copy')}
          </button>
        </div>
        <pre style={{
          margin: 0, padding: '12px', borderRadius: '8px', overflowX: 'auto', whiteSpace: 'pre',
          background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
          fontFamily: 'var(--font-mono)', fontSize: '0.72rem', lineHeight: 1.5, color: 'var(--text-primary)',
        }}>{s.text}</pre>
        {/* A whole document pasted after existing servers makes two JSON roots: say it under every JSON file. */}
        {s.kind === 'file' && s.where.endsWith('.json') && (
          <p style={{ margin: '6px 0 0', fontSize: '0.72rem', lineHeight: 1.45, color: 'var(--hub-amber)' }}>⚠ {t('hub.devSpace.mergeWarn')}</p>
        )}
      </div>
    );
  };

  const liveLine = live.kind === 'loading' ? t('hub.devSpace.live.loading')
    : live.kind === 'error' ? `${t('hub.devSpace.live.error')} ${live.error}`
    : live.kind === 'unseen' ? t('hub.devSpace.live.unseen')
    : live.connections === 0 ? t('hub.devSpace.live.none')
    : t('hub.devSpace.live.open', { n: live.connections });
  const liveColor = live.kind === 'seen' && live.connections > 0 ? 'var(--hub-green)'
    : live.kind === 'error' ? 'var(--hub-red)' : 'var(--text-muted)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '18px' : '26px' }}>
      {/* Tools */}
      <section>
        <h3 style={sectionTitle}>{t('hub.devSpace.toolsTitle')}</h3>
        {/* One row of compact tiles (field, 07/11: the vertical space is scarce).
            The description moved into the tooltip; the tile keeps its name. */}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${compact ? 120 : 150}px, 1fr))`, gap: '8px' }}>
          {tools.map(tool => (
            <button key={tool.id} type="button" className="hub-action-btn" onClick={tool.onClick}
              disabled={tool.id === 'ariadne' && ariadneBusy} aria-busy={tool.id === 'ariadne' && ariadneBusy}
              title={t(tool.descKey)}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', textAlign: 'left', padding: '8px 10px', minWidth: 0,
                borderRadius: '10px', cursor: 'pointer', outline: 'none',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                borderTop: `2px solid ${tool.accent}`,
              }}>
              <span aria-hidden style={{
                flexShrink: 0, width: 24, height: 24, borderRadius: 6, display: 'grid', placeItems: 'center',
                fontSize: '0.8rem', fontFamily: 'var(--font-mono)', color: tool.accent,
                background: `color-mix(in srgb, ${tool.accent} 14%, transparent)`,
              }}>{tool.icon}</span>
              <span style={{ minWidth: 0, fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t(tool.titleKey)}</span>
            </button>
          ))}
        </div>
        {toolNote && <p role="alert" style={{ margin: '10px 0 0', fontSize: '0.76rem', color: 'var(--hub-amber)' }}>{toolNote}</p>}
      </section>

      {/* Plug an agent: folds away once it is done */}
      <section>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <h3 style={sectionTitle}>{t('hub.devSpace.connectTitle')}</h3>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.76rem', color: liveColor }}>
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: liveColor }} />
            <span role={live.kind === 'error' ? 'alert' : undefined}>{liveLine}</span>
            <button type="button" className="hub-action-btn" onClick={readLive} disabled={live.kind === 'loading'}
              title={t('hub.devSpace.live.refresh')} aria-label={t('hub.devSpace.live.refresh')}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.85rem', padding: '0 2px' }}>↻</button>
            <button type="button" className="hub-action-btn" onClick={toggleFold} aria-expanded={!folded}
              style={{ background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.74rem', padding: '2px 8px' }}>
              {folded ? `▸ ${t('hub.devSpace.connectUnfold')}` : `▾ ${t('hub.devSpace.connectFold')}`}
            </button>
          </span>
        </div>
        {folded && <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('hub.devSpace.connectFolded')}</p>}
        {!folded && <>
        <p style={{ margin: '0 0 12px', fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('hub.devSpace.connectLead')}</p>

        {/* The setup on the left, the rotating tile in the space the code leaves on the right. */}
        <div style={{ display: 'grid', gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(260px, 34%)', gap: '16px', alignItems: 'stretch' }}>
        <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
          {AGENT_TARGETS.map(a => {
            const on = a.id === agent;
            return (
              <button key={a.id} type="button" className="hub-action-btn" aria-pressed={on}
                onClick={() => { setAgent(a.id); setCopyError(null); }}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '999px',
                  cursor: 'pointer', outline: 'none', fontSize: '0.82rem', fontWeight: 600,
                  border: `1px solid ${on ? a.accent : 'var(--border-subtle)'}`,
                  background: on ? `color-mix(in srgb, ${a.accent} 16%, transparent)` : 'transparent',
                  color: on ? a.accent : 'var(--text-primary)',
                }}>
                <span aria-hidden>{a.icon}</span>{a.name}
              </button>
            );
          })}
        </div>

        <div style={{
          padding: compact ? '12px' : '16px', borderRadius: '12px',
          border: `1px solid color-mix(in srgb, ${target.accent} 35%, transparent)`,
          borderLeft: `3px solid ${target.accent}`,
          background: `color-mix(in srgb, ${target.accent} 5%, transparent)`,
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(220px, 42%)', gap: '16px' }}>
            <div style={{ minWidth: 0 }}>
              {target.snippets.map(renderSnippet)}
              <p style={{ margin: '12px 0 0', fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t(target.afterKey)}</p>
            </div>
            {/* Or let the agent do it: a message to paste into its conversation. */}
            <div style={{
              minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', borderRadius: '10px',
              border: `1px dashed color-mix(in srgb, ${target.accent} 55%, transparent)`,
              background: `color-mix(in srgb, ${target.accent} 8%, transparent)`,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: target.accent }}>🤖 {t('hub.devSpace.prompt.title', { agent: target.name })}</span>
                <button type="button" className="hub-action-btn" onClick={() => copy(`${target.id}:prompt:${briefing}`, agentPrompt)}
                  style={{
                    fontSize: '0.74rem', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer', outline: 'none', fontWeight: 600,
                    border: `1px solid ${target.accent}`,
                    background: copied === `${target.id}:prompt:${briefing}` ? target.accent : `color-mix(in srgb, ${target.accent} 18%, transparent)`,
                    color: copied === `${target.id}:prompt:${briefing}` ? 'var(--bg-surface)' : target.accent,
                  }}>
                  {copied === `${target.id}:prompt:${briefing}` ? t('hub.devSpace.copied') : t('hub.devSpace.prompt.copy')}
                </button>
              </div>
              <div role="group" aria-label={t('hub.devSpace.prompt.title', { agent: target.name })} style={{ display: 'flex', gap: '4px', padding: '3px', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                {(['start', 'projects'] as const).map(v => {
                  const on = briefing === v;
                  return (
                    <button key={v} type="button" className="hub-action-btn" aria-pressed={on} onClick={() => setBriefing(v)}
                      style={{
                        flex: 1, minWidth: 0, padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', outline: 'none',
                        fontSize: '0.74rem', fontWeight: 600, border: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        background: on ? `color-mix(in srgb, ${target.accent} 22%, transparent)` : 'transparent',
                        color: on ? target.accent : 'var(--text-secondary)',
                      }}>
                      {t(v === 'start' ? 'hub.devSpace.prompt.variantStart' : 'hub.devSpace.prompt.variantProjects')}
                    </button>
                  );
                })}
              </div>
              <span style={{ fontSize: '0.74rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                {briefing === 'projects' ? t('hub.devSpace.prompt.variantProjectsHint') : t('hub.devSpace.prompt.hint', { agent: target.name })}
              </span>
              <pre style={{
                margin: 0, flex: 1, minHeight: 120, maxHeight: 360, overflow: 'auto', padding: '10px', borderRadius: '8px',
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
                fontFamily: 'var(--font-mono)', fontSize: '0.7rem', lineHeight: 1.5, color: 'var(--text-primary)',
              }}>{agentPrompt}</pre>
            </div>
          </div>
          {copyError && <p role="alert" style={{ margin: '8px 0 0', fontSize: '0.74rem', color: 'var(--hub-red)' }}>{t('hub.devSpace.copyFailed')} {copyError}</p>}
        </div>
        </div>
        <DevSpotlight t={t} slides={slides} />
        </div>
        </>}
      </section>

      {/* The creator's publications */}
      {children && (
        <section>
          <h3 style={sectionTitle}>{t('hub.devSpace.publishTitle')}</h3>
          {children}
        </section>
      )}
    </div>
  );
}
