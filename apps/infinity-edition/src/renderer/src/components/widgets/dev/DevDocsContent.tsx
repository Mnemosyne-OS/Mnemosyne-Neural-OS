// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { BookOpen, Code, Terminal, Layers } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

/**
 * DevDocsContent — SDK / MCP / IDE extension quick-reference for someone
 * building against Mnemosyne.
 *
 * Used to carry its own hand-rolled FR/EN dictionary and its own language
 * toggle, entirely independent of the app's actual language setting — so a
 * user running the app in Spanish (or any of the other five shipped locales)
 * still only ever saw French or English here, and switching it did nothing
 * for the rest of the app. It now reads through the same `useI18n()` every
 * other widget uses: one language, set once in Settings, applies here too.
 *
 * The code samples (npm command, TS/JSON snippets) stay literal — they are
 * copy-pasted verbatim into a terminal or a config file, not prose to
 * translate.
 */
export default function DevDocsContent() {
  const { t } = useI18n();
  const [activeSec, setActiveSec] = useState<'sdk' | 'mcp' | 'extension'>('sdk');

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      flex: 1,
      padding: '20px',
      overflow: 'hidden',
      gap: '16px',
      background: 'transparent',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: '12px',
        flexShrink: 0
      }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '0.02em', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={18} style={{ color: 'var(--accent-success-text)' }} />
            {t('devDocs.title')}
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
            {t('devDocs.subtitle')}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
        {(['sdk', 'mcp', 'extension'] as const).map(sec => (
          <button
            key={sec}
            onClick={() => setActiveSec(sec)}
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid',
              borderColor: activeSec === sec ? 'var(--accent-success-border)' : 'var(--border-subtle)',
              background: activeSec === sec ? 'var(--accent-success-bg)' : 'transparent',
              color: activeSec === sec ? 'var(--accent-success-text)' : 'var(--text-muted)',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 150ms ease'
            }}
          >
            {t(`devDocs.sections.${sec}`)}
          </button>
        ))}
      </div>

      {/* Content */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '10px',
        padding: '18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px'
      }}>
        {activeSec === 'sdk' && (
          <div style={docSectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)', fontWeight: 600 }}>
              <Code size={16} style={{ color: 'var(--accent-success-text)' }} />
              <span>{t('devDocs.sdk.heading')}</span>
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
              {t('devDocs.sdk.desc')}
            </p>

            <h4 style={h4Style}>{t('devDocs.sdk.install')}</h4>
            <pre style={codeBlockStyle}>npm install @mnemosyne_os/sdk</pre>

            <h4 style={h4Style}>{t('devDocs.sdk.usage')}</h4>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
              {t('devDocs.sdk.codeDesc')}
            </p>
            <pre style={codeBlockStyle}>
{`import { MnemoClientBrowser } from '@mnemosyne_os/sdk';

// Connects to the local runtime on ws://127.0.0.1:7799
const client = await MnemoClientBrowser.connect();

// Declare what your app needs — the user approves it once
await client.register({
  id: 'my-app', name: 'My App', version: '1.0.0',
  mnemosyne_sdk: '^1.2.0',
  scopes: ['vault:read:DEV', 'vault:write:DEV'],
  vaults: ['DEV'],
  intents: ['INGEST', 'QUERY'],
});

// Write a memory, then search it back
await client.ingest('Irina orchestrates the Resonance pipeline', 'NOTE', 'DEV');
const chronicles = await client.query('how does Irina work?', 'DEV', 5);`}
            </pre>
          </div>
        )}

        {activeSec === 'mcp' && (
          <div style={docSectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)', fontWeight: 600 }}>
              <Terminal size={16} style={{ color: 'var(--accent-success-text)' }} />
              <span>{t('devDocs.mcp.heading')}</span>
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
              {t('devDocs.mcp.desc')}
            </p>

            <h4 style={h4Style}>{t('devDocs.mcp.install')}</h4>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
              {t('devDocs.mcp.configDesc')}
            </p>
            <pre style={codeBlockStyle}>
{`{
  "mcpServers": {
    "mnemosyne": {
      "command": "npx",
      "args": ["-y", "@mnemosyne_os/mcp"],
      "env": {
        "MNEMO_DEFAULT_VAULT": "DEV",
        "MNEMO_VAULTS": "DEV,PERSONAL,SOCIAL"
      }
    }
  }
}`}
            </pre>
          </div>
        )}

        {activeSec === 'extension' && (
          <div style={docSectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)', fontWeight: 600 }}>
              <Layers size={16} style={{ color: 'var(--accent-success-text)' }} />
              <span>{t('devDocs.extension.heading')}</span>
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
              {t('devDocs.extension.desc')}
            </p>

            <h4 style={h4Style}>{t('devDocs.extension.features')}</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}>
              <div>{t('devDocs.extension.f1')}</div>
              <div>{t('devDocs.extension.f2')}</div>
              <div>{t('devDocs.extension.f3')}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const docSectionStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px'
};

const h4Style: React.CSSProperties = {
  margin: '12px 0 4px 0',
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--text-primary)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em'
};

const codeBlockStyle: React.CSSProperties = {
  margin: 0,
  background: 'var(--bg-input, #06090F)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '8px',
  padding: '12px',
  fontFamily: 'Courier New, monospace',
  fontSize: '11px',
  color: 'var(--accent-success-text)',
  overflowX: 'auto',
  whiteSpace: 'pre'
};
