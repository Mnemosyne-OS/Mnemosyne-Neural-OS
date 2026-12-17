// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { motion } from 'framer-motion';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import InfinityLogo from '../InfinityLogo';

// Primes for indexing each repo/folder — ensures cognitive Prime-Stride alignment.
// Each workspace is assigned the Nth prime in priority order.
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23] as const satisfies readonly number[];
const DEFAULT_PRIME = 2 as const;

interface GitRepo {
  url: string;
  prime: number;
}

interface WorkFolder {
  path: string;
  prime: number;
}

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Repos and folders already chosen: coming back here, or an agent's accepted plan (doc 155 lot 2). */
  initialRepos?: string[];
  initialFolders?: string[];
}

export default function StepGit({ onNext, initialRepos, initialFolders }: Props) {
  const { t } = useI18n();
  const [provider, setProvider] = useState<'github' | 'gitlab' | 'gitbook' | null>(null);
  // One empty row when nothing was chosen yet: the screen always offers a field.
  const [repos, setRepos]     = useState<GitRepo[]>(() => (initialRepos?.length
    ? initialRepos.slice(0, PRIMES.length).map((url, i) => ({ url, prime: (PRIMES[i] ?? DEFAULT_PRIME) as number }))
    : [{ url: '', prime: PRIMES[0] ?? 2 }]));
  const [folders, setFolders] = useState<WorkFolder[]>(() => (initialFolders?.length
    ? initialFolders.slice(0, PRIMES.length).map((path, i) => ({ path, prime: PRIMES[i] ?? PRIMES[0] ?? 2 }))
    : [{ path: '', prime: PRIMES[0] ?? 2 }]));

  // ── Repos ─────────────────────────────────────────────────────────────────
  const addRepo = () => {
    if (repos.length >= PRIMES.length) return;
    setRepos(prev => [...prev, { url: '', prime: (PRIMES[prev.length] ?? DEFAULT_PRIME) as number }]);
  };

  const updateRepo = (i: number, url: string) => {
    setRepos(prev => prev.map((r, idx) => idx === i ? { ...r, url } : r));
  };

  const removeRepo = (i: number) => {
    if (repos.length === 1) return;
    setRepos(prev => prev.filter((_, idx) => idx !== i).map((r, idx) => ({ ...r, prime: (PRIMES[idx] ?? DEFAULT_PRIME) as number })));
  };

  // ── Folders ───────────────────────────────────────────────────────────────
  const addFolder = async () => {
    const path = await window.mnemo.dialog.selectFolder();
    if (!path) return;
    if (folders.length === 1 && folders[0]?.path === '') {
      setFolders([{ path, prime: PRIMES[0] ?? 2 }]);
    } else {
      setFolders(prev => [...prev, { path, prime: PRIMES[prev.length] ?? PRIMES[0] ?? 2 }]);
    }
  };

  const removeFolder = (i: number) => {
    if (folders.length === 1) {
      setFolders([{ path: '', prime: PRIMES[0] ?? 2 }]);
      return;
    }
    setFolders(prev => prev.filter((_, idx) => idx !== i).map((f, idx) => ({ ...f, prime: PRIMES[idx] ?? PRIMES[0] ?? 2 })));
  };

  const handleNext = () => {
    const validRepos   = repos.filter(r => r.url.trim());
    const validFolders = folders.filter(f => f.path.trim());
    onNext({
      gitProvider: provider,
      gitRepo:     validRepos[0]?.url || undefined,
      projectPath: validFolders[0]?.path || undefined,
      workspaceRepos:   validRepos.map(r => r.url),
      workspaceFolders: validFolders.map(f => f.path),
    });
  };

  /** Helper column layout sub-component */
  const Col = ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <p style={{ fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: '4px' }}>
        {title}
      </p>
      {children}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
    >
      {/* Logo */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', marginBottom: '-4px' }}>
        <InfinityLogo size={40} />
        <span style={{
          fontSize: '9px', fontWeight: 700, letterSpacing: '0.15em',
          color: 'var(--accent)', textTransform: 'uppercase', marginTop: '2px'
        }}>
          Infinity Edition
        </span>
      </div>

      {/* Title & Subtitle */}
      <div>
        <p style={{ color: 'var(--text-muted)', fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: '4px' }}>
          {t('onboarding.git.eyebrow')}
        </p>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', letterSpacing: '-0.02em' }}>
          {t('onboarding.git.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('onboarding.git.subtitle')}
        </p>
      </div>

      {/* Provider selector */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
        {(['github', 'gitlab', 'gitbook', null] as const).map((p) => {
          const isSelected = provider === p;
          const label = p === null ? t('onboarding.git.none') : p === 'gitbook' ? 'GitBook' : p.charAt(0).toUpperCase() + p.slice(1);
          return (
            <button
              key={String(p)}
              onClick={() => setProvider(p)}
              style={{
                flex: 1, padding: '10px',
                background: isSelected ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)' : 'var(--bg-surface)',
                border: `1.5px solid ${isSelected ? 'var(--accent)' : 'var(--border-subtle)'}`,
                borderRadius: '8px', color: 'var(--text-primary)',
                fontSize: '13px', cursor: 'pointer', transition: 'all 200ms ease-out',
                fontWeight: isSelected ? 500 : 400,
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Two-column layout: repos left, folders right */}
      <div style={{ display: 'flex', gap: '16px', textAlign: 'left' }}>

        {/* Repos column */}
        <Col title={provider ? `${provider.charAt(0).toUpperCase() + provider.slice(1)} Repos` : 'Git Repos'}>
          {repos.map((repo, i) => (
            <div key={i} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              {/* Prime badge */}
              <span style={{
                width: '22px', height: '22px', borderRadius: '50%', flexShrink: 0,
                background: 'var(--bg-void, rgba(0,0,0,0.2))',
                border: '1px solid var(--border-subtle)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '9px', color: 'var(--text-muted)', fontWeight: 500,
              }}>
                {repo.prime}
              </span>
              <input
                value={repo.url}
                onChange={e => updateRepo(i, e.target.value)}
                placeholder={i === 0 ? (provider === 'gitbook' ? 'github.com/user/gitbook-docs' : `${provider || 'git'}.com/user/repo`) : t('onboarding.git.nextRepo')}
                disabled={!provider}
                style={{
                  flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.15))',
                  border: '1px solid var(--border-subtle)', borderRadius: '6px',
                  padding: '8px 10px', color: 'var(--text-primary)', fontSize: '12px',
                  outline: 'none', opacity: provider ? 1 : 0.3,
                  boxSizing: 'border-box',
                }}
              />
              {repos.length > 1 && (
                <button onClick={() => removeRepo(i)} style={{
                  background: 'none', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', fontSize: '14px', padding: '2px 4px',
                }}>×</button>
              )}
            </div>
          ))}
          {provider && repos.length < 5 && (
            <button onClick={addRepo} style={{
              background: 'none', border: '1px dashed var(--border-subtle)',
              borderRadius: '6px', padding: '6px', color: 'var(--accent)',
              fontSize: '11px', cursor: 'pointer', transition: 'all 200ms ease-out',
              marginTop: '4px',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--accent-soft)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              + {t('onboarding.git.addRepo')} {t('onboarding.git.primeHint', { n: PRIMES[repos.length] ?? '' })}
            </button>
          )}
        </Col>

        {/* Local folders column */}
        <Col title={t('onboarding.git.localFolders')}>
          {folders.map((folder, i) => (
            <div key={i} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{
                width: '22px', height: '22px', borderRadius: '50%', flexShrink: 0,
                background: 'var(--bg-void, rgba(0,0,0,0.2))',
                border: '1px solid var(--border-subtle)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '9px', color: 'var(--text-muted)', fontWeight: 500,
              }}>
                {folder.prime}
              </span>
              <button
                onClick={() => folder.path === '' ? addFolder() : undefined}
                style={{
                  flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.15))',
                  border: '1px solid var(--border-subtle)', borderRadius: '6px',
                  padding: '8px 10px', color: folder.path ? 'var(--text-primary)' : 'var(--text-muted)',
                  fontSize: '11px', cursor: 'pointer', textAlign: 'left',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  boxSizing: 'border-box',
                }}
                title={folder.path || undefined}
              >
                {folder.path
                  ? folder.path.split(/[\\\/]/).slice(-2).join('/')
                  : `📁 ${t('onboarding.git.selectFolder')}`}
              </button>
              {folder.path && (
                <button onClick={() => removeFolder(i)} style={{
                  background: 'none', border: 'none', color: 'var(--text-muted)',
                  cursor: 'pointer', fontSize: '14px', padding: '2px 4px',
                }}>×</button>
              )}
            </div>
          ))}
          {folders.length < 5 && (
            <button onClick={addFolder} style={{
              background: 'none', border: '1px dashed var(--border-subtle)',
              borderRadius: '6px', padding: '6px', color: 'var(--accent)',
              fontSize: '11px', cursor: 'pointer', transition: 'all 200ms ease-out',
              marginTop: '4px',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--accent-soft)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              + {t('onboarding.git.addFolder')} {t('onboarding.git.primeHint', { n: PRIMES[folders.length] ?? '' })}
            </button>
          )}
        </Col>

      </div>

      {/* Deferred settings note */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <p style={{ fontSize: '10.5px', color: 'var(--text-muted)', margin: 0, fontStyle: 'italic' }}>
          ✦ {t('onboarding.git.hint')}
        </p>
      </div>

      {/* Continue Action Button */}
      <button
        onClick={handleNext}
        style={{
          width: '100%', padding: '12px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)', borderRadius: '10px',
          color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500,
          cursor: 'pointer', transition: 'all 200ms ease-out',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = 'var(--accent)';
          e.currentTarget.style.boxShadow = '0 0 10px color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.borderColor = 'var(--border-subtle)';
          e.currentTarget.style.boxShadow = 'none';
        }}
      >
        {t('onboarding.continue')}
      </button>
    </motion.div>
  );
}
