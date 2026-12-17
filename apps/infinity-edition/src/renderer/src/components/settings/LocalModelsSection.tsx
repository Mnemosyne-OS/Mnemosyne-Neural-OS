// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect } from 'react';
import { AppWindow, Command, Terminal, Monitor } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';

type OS = 'windows' | 'mac' | 'linux' | 'unknown';
type RunningState = 'checking' | 'running' | 'offline' | 'unknown';

interface LocalProvider {
  id: string;
  name: string;
  description: string;
  defaultUrl: string;
  downloads: Record<OS, { label: string; url: string; command?: string } | null>;
  models: Array<{ id: string; label: string; size: string; tags: string[] }>;
}

const PROVIDERS: LocalProvider[] = [
  {
    id: 'ollama',
    name: 'Ollama',
    description: 'Run LLMs locally with one command',
    defaultUrl: 'http://localhost:11434',
    downloads: {
      windows: { label: 'OllamaSetup.exe', url: 'https://ollama.com/download/OllamaSetup.exe' },
      mac:     { label: 'Ollama.dmg', url: 'https://ollama.com/download/Ollama-darwin.zip' },
      linux:   { label: 'Install script', url: 'https://ollama.com/install.sh', command: 'curl -fsSL https://ollama.com/install.sh | sh' },
      unknown: { label: 'Download Ollama', url: 'https://ollama.com/download' },
    },
    models: [
      { id: 'llama3',       label: 'Llama 3 8B',      size: '4.7 GB', tags: ['fast', 'general'] },
      { id: 'mistral',      label: 'Mistral 7B',       size: '4.1 GB', tags: ['efficient'] },
      { id: 'phi3',         label: 'Phi-3 Mini',       size: '2.2 GB', tags: ['light', 'fast'] },
      { id: 'nomic-embed',  label: 'nomic-embed-text', size: '274 MB', tags: ['embedding', '768D'] },
      { id: 'codellama',    label: 'CodeLlama 7B',     size: '3.8 GB', tags: ['code'] },
    ],
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    description: 'Desktop app — run any GGUF model',
    defaultUrl: 'http://localhost:1234',
    downloads: {
      windows: { label: 'LM Studio (.exe)', url: 'https://lmstudio.ai/download' },
      mac:     { label: 'LM Studio (.dmg)', url: 'https://lmstudio.ai/download' },
      linux:   { label: 'LM Studio (AppImage)', url: 'https://lmstudio.ai/download' },
      unknown: { label: 'Download LM Studio', url: 'https://lmstudio.ai/download' },
    },
    models: [],
  },
];

// PROVIDERS is a non-empty literal above — capture a guaranteed fallback for lookups.
const DEFAULT_PROVIDER = PROVIDERS[0] as LocalProvider;

function detectOS(): OS {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win'))   return 'windows';
  if (ua.includes('mac'))   return 'mac';
  if (ua.includes('linux')) return 'linux';
  return 'unknown';
}

async function checkRunning(url: string): Promise<RunningState> {
  try {
    const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(2000) });
    return res.ok ? 'running' : 'offline';
  } catch {
    return 'offline';
  }
}

interface LocalModelsSectionProps {
  urls: Record<string, string>;
  setUrl: (id: string, v: string) => void;
}

export default function LocalModelsSection({ urls, setUrl }: LocalModelsSectionProps) {
  const { t } = useI18n();
  const os = detectOS();
  const [selectedProvider, setSelectedProvider] = useState('ollama');
  const [runningState, setRunningState] = useState<Record<string, RunningState>>({});

  const provider = PROVIDERS.find(p => p.id === selectedProvider) ?? DEFAULT_PROVIDER;
  const download = provider.downloads[os];
  const url = urls[selectedProvider] ?? provider.defaultUrl;

  // Poll the local provider endpoint to detect if the service is running
  useEffect(() => {
    const check = async () => {
      setRunningState(prev => ({ ...prev, [selectedProvider]: 'checking' }));
      const state = await checkRunning(url);
      setRunningState(prev => ({ ...prev, [selectedProvider]: state }));
    };
    check();
    const interval = setInterval(check, 8000);
    return () => clearInterval(interval);
  }, [selectedProvider, url]);

  const state = runningState[selectedProvider] ?? 'unknown';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Provider tabs */}
      <div style={{ display: 'flex', gap: '6px' }}>
        {PROVIDERS.map(p => (
          <button key={p.id} onClick={() => setSelectedProvider(p.id)} style={{
            flex: 1, padding: '8px 12px', borderRadius: '8px', fontSize: '12px',
            background: selectedProvider === p.id ? 'var(--nav-btn-active)' : 'var(--bg-surface)',
            border: `1px solid ${selectedProvider === p.id ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
            color: selectedProvider === p.id ? 'var(--text-primary)' : 'var(--text-muted)',
            cursor: 'pointer', transition: 'all 150ms ease-out',
          }}>
            {p.name}
          </button>
        ))}
      </div>

      {/* Status + Endpoint */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
        <StatusDot state={state} />
        <span style={{ fontSize: '12px', color: 'var(--text-muted)', flex: 1 }}>
          {state === 'checking'
            ? t('api.status_checking')
            : state === 'running'
              ? `${provider.name} ${t('api.col02.active')}`
              : `${provider.name} — ${t('api.col03.local_desc').split('.')[0]}`}
        </span>
        <input
          type="text" value={url}
          onChange={e => setUrl(selectedProvider, e.target.value)}
          style={{ background: 'transparent', border: 'none', outline: 'none', fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace', width: '180px', textAlign: 'right' }}
        />
      </div>

      {/* Download section — only shown when provider is offline */}
      <AnimatePresence>
        {state !== 'running' && (
          <motion.div
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            style={{ overflow: 'hidden' }}
          >
            <div style={{ padding: '12px', background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              {/* Stroke icons, not OS emoji — doc 59 §1.3. */}
              <span style={{ display: 'flex', flexShrink: 0, color: 'var(--accent-warning-text)' }}>
                {os === 'windows' ? <AppWindow size={16} /> : os === 'mac' ? <Command size={16} /> : os === 'linux' ? <Terminal size={16} /> : <Monitor size={16} />}
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '2px' }}>
                  {provider.name} — <strong>{os}</strong>
                </div>
                {download?.command && (
                  <code style={{ fontSize: '11px', color: 'var(--accent-info-text)', fontFamily: 'monospace' }}>
                    {download.command}
                  </code>
                )}
              </div>
              <a href={download?.url} target="_blank" rel="noreferrer" style={{
                padding: '7px 12px', borderRadius: '7px', fontSize: '12px', textDecoration: 'none',
                background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
                color: 'var(--accent-warning-text)', whiteSpace: 'nowrap', flexShrink: 0,
              }}>
                {t('api.download')} {download?.label ?? provider.name}
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Model list (Ollama only) */}
      {provider.models.length > 0 && (
        <div>
          <p style={{ fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '8px' }}>
            {t('api.col01.models_available')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {provider.models.map(m => (
              <div key={m.id} style={{
                display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '7px',
              }}>
                <div style={{ flex: 1 }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{m.label}</span>
                  <div style={{ display: 'flex', gap: '4px', marginTop: '3px', flexWrap: 'wrap' }}>
                    {m.tags.map(tag => (
                      <span key={tag} style={{ fontSize: '10px', color: 'var(--text-muted)', background: 'var(--chip-bg)', padding: '1px 6px', borderRadius: '4px' }}>
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{m.size}</span>
                <button
                  disabled
                  title={t('api.pull_soon')}
                  style={{
                    flexShrink: 0, padding: '4px 10px', borderRadius: '6px', fontSize: '11px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-muted)',
                    cursor: 'not-allowed',
                    opacity: 0.4,
                    transition: 'all 150ms ease-out',
                  }}
                >
                  {t('api.pull_soon')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatusDot({ state }: { state: RunningState }) {
  const color = state === 'running' ? '#4ade80' : state === 'checking' ? '#fbbf24' : '#f87171';
  return (
    <div style={{
      width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0,
      background: color,
      boxShadow: state === 'running' ? `0 0 6px ${color}` : 'none',
      animation: state === 'checking' ? 'pulse-dot 1s ease-in-out infinite' : 'none',
    }} />
  );
}
