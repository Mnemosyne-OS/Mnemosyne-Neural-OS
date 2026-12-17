// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutAgentPort — who is answering the agents on the SDK port.
 *
 * The MCP server of every agent session talks to this app over
 * ws://127.0.0.1:7799. When the app is closed it spawns a headless daemon
 * instead, DETACHED, and until 2026-09-06 nothing ever ended that daemon: it
 * could still hold the port when the app came back, and the app's own server
 * lost the bind with a single line in a log nobody reads. The app then looks
 * perfectly healthy while every SDK and MCP call on the machine is answered by
 * that other process, from its own handles on the same vault files.
 *
 * Three states, and the middle one is the reason this exists:
 *   - serving      — this process is the one agents reach;
 *   - not serving  — something else holds the port, said plainly;
 *   - unknown      — the status could not be read: a dash, never "fine".
 *
 * 🎭 `clients` (sockets) and `apps` (registered manifests) are two different
 * facts and stay apart. A count is never invented: not serving means we cannot
 * see the other process's clients, so nothing is claimed about them.
 *
 * @module components/settings/pages/AboutAgentPort
 */
import { useI18n } from '../../../i18n/useI18n';
import { useAgentPortStatus } from '../../../hooks/useAgentPortStatus';

export default function AboutAgentPort() {
  const { t } = useI18n();
  const reading = useAgentPortStatus();

  if (reading.kind === 'loading') return null;

  const serving = reading.kind === 'read' && reading.status.serving;
  const port = reading.kind === 'read' ? reading.status.port : null;

  let headline: string;
  if (reading.kind === 'unknown') headline = t('about.agents.unknown');
  else if (serving) headline = t('about.agents.serving', { port: String(port) });
  else headline = t('about.agents.notServing', { port: String(port) });

  return (
    <div
      data-testid="about-agent-port"
      style={{
        display: 'flex', flexDirection: 'column', gap: '6px', padding: '14px 16px',
        background: 'var(--bg-surface)',
        border: `1px solid ${serving ? 'var(--border-subtle)' : 'var(--border-warning, var(--border-subtle))'}`,
        borderRadius: '10px',
      }}
    >
      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
        {t('about.agents.title')}
      </div>
      <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.45 }}>
        {headline}
      </div>

      {/* 🎭 `clients` is null when nobody could count them (we are not the one
          serving). Nothing is drawn then — "none connected" would be a count
          this process never took. */}
      {reading.kind === 'read' && serving && reading.status.clients !== null && (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          {reading.status.clients === 0
            ? t('about.agents.none')
            : t('about.agents.connected', {
                clients: String(reading.status.clients),
                apps: String(reading.status.apps ?? '—'),
              })}
        </div>
      )}

      {reading.kind === 'read' && !serving && (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {t('about.agents.notServingHint')}
        </div>
      )}

      {reading.kind === 'unknown' && (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>—</div>
      )}
    </div>
  );
}
