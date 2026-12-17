// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SearxngPanel — the sovereign search path: instance URL, one-click container, escape hatch.
 *
 * SearXNG is not bundled and never will be; it is a container with its own lifecycle.
 * What this panel removes is the manual part — the settings file with JSON output, the
 * run flags, and knowing when the instance actually answers.
 *
 * Docker itself stays the user's call, and the three states get three different answers:
 * absent (explain what it is and what it costs, then link the download), daemon down
 * (start it), ready (launch). The first two look identical in a terminal and need
 * opposite actions, which is why they are told apart at all.
 *
 * @module settings/pages/web/SearxngPanel
 */
import { ChevronDown, Container, Download, ExternalLink, Info, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { formatCheckedAt, type DockerVerdict } from './dockerRecheck';
import { labelStyle, inputStyle, row, hint, button, panel } from './webStyles';
import { SEARXNG_CMD } from './searxngCommand';

interface Props {
  url: string;
  /** 'unknown' until the status probe has answered — nothing is claimed before. */
  docker: DockerVerdict;
  container: 'absent' | 'stopped' | 'running';
  busy: boolean;
  /** Live phase during a launch (checking → pulling → starting → waiting → ready). */
  phase: string | null;
  /** When the last probe ANSWERED (ms epoch); null until one has — no time is claimed before (G24). */
  checkedAt: number | null;
  /** A probe is in flight: the Recheck button waits for it rather than stacking a second one. */
  probing: boolean;
  /** Measure Docker again, now — the human just started it and does not want to leave the page. */
  onRecheck: () => void;
  showCmd: boolean;
  copied: boolean;
  onUrlChange: (v: string) => void;
  onUrlCommit: (v: string) => void;
  onToggleCmd: () => void;
  onCopyCmd: () => void;
  onStart: () => void;
  onStop: () => void;
  /** Back to the hosted path — offered only while the URL is empty (a dead end). */
  onSwitchToJina: () => void;
}

export function SearxngPanel(p: Props): JSX.Element {
  const { t, lang } = useI18n();
  const canAct = p.docker === 'ready' && !p.busy;
  const checkedAtLabel = formatCheckedAt(p.checkedAt, lang);

  /** Docker's two blocking states, each with the action that actually unblocks it. */
  const dockerNotice = (icon: JSX.Element, title: string, body: JSX.Element): JSX.Element => (
    <div style={{ ...panel, marginBottom: '12px', background: 'var(--bg-void, rgba(0,0,0,0.18))' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
        {icon}
        <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>{title}</span>
      </div>
      {body}
    </div>
  );

  return (
    <div style={row}>
      <label style={labelStyle}>{t('web.searxngUrl')}</label>
      <input
        style={inputStyle}
        value={p.url}
        placeholder="http://127.0.0.1:8888"
        onChange={e => p.onUrlChange(e.target.value)}
        onBlur={e => p.onUrlCommit(e.target.value.trim())}
      />
      <div style={hint}>{t('web.searxngUrlHint')}</div>

      <div style={{ ...panel, marginTop: '8px' }}>
        <div style={{ ...labelStyle, marginBottom: '6px' }}>{t('web.searxngHowTo')}</div>
        <div style={{ ...hint, marginBottom: '10px' }}>{t('web.searxngOneClickHint')}</div>

        {p.docker === 'no-cli' && dockerNotice(
          <Container size={16} style={{ color: 'var(--accent-orange, #f59e0b)', flexShrink: 0 }} />,
          t('web.dockerMissing'),
          <>
            {/* "Install Docker" means nothing to someone who has never met it — say what
                it is and what it costs BEFORE sending them to a download page. */}
            <div style={{ ...hint, marginBottom: '8px' }}>{t('web.dockerWhat')}</div>
            <ul style={{ ...hint, margin: '0 0 12px', paddingLeft: '16px' }}>
              <li>{t('web.dockerFactSize')}</li>
              <li>{t('web.dockerFactWindows')}</li>
              <li>{t('web.dockerFactOnce')}</li>
              <li>{t('web.dockerFactOptional')}</li>
            </ul>
            <a
              href="https://www.docker.com/products/docker-desktop/"
              target="_blank"
              rel="noreferrer"
              style={{ ...button, display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 14px', textDecoration: 'none' }}
            >
              <Download size={14} />
              {t('web.dockerDownload')}
              <ExternalLink size={12} style={{ opacity: 0.6 }} />
            </a>
          </>,
        )}

        {/* Not yet measured: the button below stays disabled, and the line
            says why — a disabled control with no reason reads as broken. */}
        {p.docker === 'unknown' && (
          <div data-testid="searxng-docker-unknown" style={{ ...hint, marginBottom: '10px' }}>{t('web.dockerChecking')}</div>
        )}

        {p.docker === 'no-daemon' && dockerNotice(
          <Info size={16} style={{ color: 'var(--accent-orange, #f59e0b)', flexShrink: 0 }} />,
          t('web.dockerNotRunning'),
          <div style={hint}>{t('web.dockerNotRunningBody')}</div>,
        )}

        {/* G24: the verdict above is a MEASUREMENT with a time, not a live
            fact. The page re-probes on its own while Docker is not ready;
            this button does it now, and the stamp dates whatever is shown.
            No stamp before a probe has answered — nothing is claimed. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <button
            type="button"
            data-testid="searxng-docker-recheck"
            onClick={p.onRecheck}
            disabled={p.probing || p.busy}
            style={{
              ...button, padding: '5px 12px', fontSize: '11px',
              display: 'inline-flex', alignItems: 'center', gap: 6,
              color: p.probing || p.busy ? 'var(--text-muted)' : 'var(--text-primary)',
              cursor: p.probing || p.busy ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={12} />
            {t('web.dockerRecheck')}
          </button>
          {checkedAtLabel !== null && (
            <span data-testid="searxng-docker-checked-at" style={hint}>{t('web.dockerCheckedAt', { time: checkedAtLabel })}</span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={p.container === 'running' ? p.onStop : p.onStart}
            disabled={!canAct}
            style={{
              ...button,
              color: canAct ? 'var(--text-primary)' : 'var(--text-muted)',
              cursor: canAct ? 'pointer' : 'not-allowed',
            }}
          >
            {p.busy ? t('web.searxngWorking') : p.container === 'running' ? t('web.searxngStop') : t('web.searxngStart')}
          </button>
          {/* The pull can take minutes: naming the phase keeps it from reading as a freeze. */}
          {p.busy && p.phase && <span style={hint}>{t(`web.phase_${p.phase}`)}</span>}
          {!p.busy && p.container === 'running' && <span style={{ ...hint, color: 'var(--accent-green, #00e676)' }}>{t('web.searxngRunning')}</span>}
          {!p.busy && p.container === 'stopped' && <span style={hint}>{t('web.searxngStopped')}</span>}
        </div>

        <button
          type="button"
          onClick={p.onToggleCmd}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, marginTop: '12px', padding: 0,
            background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '11px',
          }}
        >
          <ChevronDown size={13} style={{ transform: p.showCmd ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
          {t('web.searxngManual')}
        </button>
        {p.showCmd && (
          <>
            <div style={{ ...hint, margin: '8px 0' }}>{t('web.searxngHowToBody')}</div>
            <code style={{
              display: 'block', padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-void, #121212)',
              color: 'var(--text-secondary)', fontSize: '11px', lineHeight: 1.6, wordBreak: 'break-all',
            }}>{SEARXNG_CMD}</code>
            <button type="button" onClick={p.onCopyCmd} style={{ ...button, marginTop: '8px', padding: '5px 12px', fontSize: '11px' }}>
              {p.copied ? t('web.copied') : t('web.copyCommand')}
            </button>
          </>
        )}
        <div style={{ ...hint, marginTop: '10px' }}>{t('web.searxngUpdate')}</div>
      </div>

      {/* Escape hatch. "SearXNG selected, no URL" is otherwise a dead end: the page shows
          container instructions and the only way back to the easy path is a provider
          selector hidden inside Pro mode. */}
      {!p.url && (
        <button type="button" onClick={p.onSwitchToJina} style={{ ...button, marginTop: '10px', alignSelf: 'flex-start' }}>
          {t('web.switchToJina')}
        </button>
      )}
    </div>
  );
}
