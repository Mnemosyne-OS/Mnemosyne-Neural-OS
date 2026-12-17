// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ObsidianStage — the onboarding's Obsidian track on the stage (doc 192 §9),
 * in the assistant's place while « Tu viens d'Obsidian ? » is ticked.
 *
 * Field report of 29/10: Obsidian users keep their data local, have their own
 * way of filing, and will not leave Obsidian. So the stage says, in this order:
 * the vaults found on this machine (Obsidian's own list, `obsidian:vaults`,
 * nothing to look for), that Mnemosyne READS them and rewrites none of their
 * notes, that their folders and tags are kept as the first filing, and what
 * Mnemosyne adds beside Obsidian. The vaults ticked are kept for the steps that
 * watch them (`mnemo:onboarding_obsidian_vaults`).
 *
 * @module components/onboarding/ObsidianStage
 */
import { useEffect, useState, type ReactNode } from 'react';
import { FolderPlus, FolderTree, Lock, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';

const PICK_KEY = 'mnemo:onboarding_obsidian_vaults';

type Vaults = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; list: Array<{ path: string; name: string }> };

function readPicked(): string[] | null {
  try {
    const raw = localStorage.getItem(PICK_KEY);
    const v = raw ? JSON.parse(raw) as unknown : null;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  } catch (err) {
    console.warn('[ObsidianStage] picked vaults unreadable:', err);
    return null;
  }
}

function writePicked(paths: string[]): void {
  try { localStorage.setItem(PICK_KEY, JSON.stringify(paths)); } catch (err) {
    console.warn('[ObsidianStage] could not keep the picked vaults:', err);
  }
}

/** `children`: what follows the Obsidian track on the same stage (AFFiNE, Notion ticked too). */
export default function ObsidianStage({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  const [vaults, setVaults] = useState<Vaults>({ state: 'loading' });
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.obsidian.vaults(), 'obsidian.vaults')
      .then(res => {
        if (!alive) return;
        if (!res.success || !res.data) { setVaults({ state: 'error', error: res.error ?? 'UNREADABLE' }); return; }
        const list = res.data.vaults;
        setVaults({ state: 'ready', list });
        // Every vault ticked the first time; a choice made before is kept.
        const before = readPicked();
        // A vault added by hand (not in Obsidian's list) stays picked too.
        const next = before ?? list.map(v => v.path);
        setPicked(next);
        writePicked(next);
      })
      .catch((err: unknown) => {
        console.error('[ObsidianStage] vaults unreadable:', err);
        if (alive) setVaults({ state: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, []);

  const toggle = (path: string) => {
    setPicked(prev => {
      const next = prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path];
      writePicked(next);
      return next;
    });
  };

  /** A vault Obsidian does not list (never opened here, a Flatpak or Snap install): picked by hand. */
  const addVault = async () => {
    try {
      const path = await window.mnemo.dialog.selectFolder();
      if (!path) return;
      setPicked(prev => {
        if (prev.includes(path)) return prev;
        const next = [...prev, path];
        writePicked(next);
        return next;
      });
    } catch (err) {
      console.error('[ObsidianStage] folder picker failed:', err);
    }
  };
  const listed = vaults.state === 'ready' ? vaults.list : [];
  const added = picked.filter(p => !listed.some(v => v.path === p));
  const baseName = (p: string) => p.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? p;

  const card = { padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' } as const;
  const head = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 } as const;
  const body = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 } as const;

  return (
    <section
      data-testid="onboarding-obsidian-stage"
      style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent-obsidian-text)' }}>
        {t('onboarding.obsidian.eyebrow')}
      </div>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.obsidian.title')}</h2>

      {/* 1. The vaults found: Obsidian's own list. */}
      <div style={card}>
        <div style={head}><Lock size={15} style={{ color: 'var(--accent-obsidian-text)' }} />{t('onboarding.obsidian.vaultsTitle')}</div>
        <p style={body}>{t('onboarding.obsidian.readOnly')}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
          {vaults.state === 'loading' && <p style={body}>{t('onboarding.obsidian.looking')}</p>}
          {vaults.state === 'error' && <p role="alert" style={{ ...body, color: 'var(--accent-danger-hover)' }}>{t('onboarding.obsidian.unreadable')}</p>}
          {vaults.state === 'ready' && vaults.list.length === 0 && <p style={body}>{t('onboarding.obsidian.none')}</p>}
          {vaults.state === 'ready' && vaults.list.map(v => {
            const on = picked.includes(v.path);
            return (
              <label key={v.path} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${on ? 'var(--accent-obsidian-text)' : 'var(--border-subtle)'}`, background: on ? 'var(--accent-obsidian-bg)' : 'transparent' }}>
                <input type="checkbox" checked={on} onChange={() => toggle(v.path)} style={{ accentColor: 'var(--accent-obsidian-text)' }} />
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{v.name}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.path}</span>
                </span>
              </label>
            );
          })}
          {/* The vaults added by hand: unticked, they leave the list. */}
          {added.map(path => (
            <label key={path} data-testid="obsidian-added-vault" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', border: '1px solid var(--accent-obsidian-text)', background: 'var(--accent-obsidian-bg)' }}>
              <input type="checkbox" checked onChange={() => toggle(path)} style={{ accentColor: 'var(--accent-obsidian-text)' }} />
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{baseName(path)}</span>
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{path}</span>
              </span>
            </label>
          ))}
          <button
            type="button"
            data-testid="obsidian-add-vault"
            onClick={() => { void addVault(); }}
            style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 2, padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-void)', border: '1px solid var(--accent-obsidian-text)' }}
          >
            <FolderPlus size={13} aria-hidden />{t('onboarding.obsidian.addVault')}
          </button>
        </div>
      </div>

      {/* 2. Their own filing is kept. */}
      <div style={card}>
        <div style={head}><FolderTree size={15} style={{ color: 'var(--accent-obsidian-text)' }} />{t('onboarding.obsidian.filingTitle')}</div>
        <p style={body}>{t('onboarding.obsidian.filingBody')}</p>
      </div>

      {/* 3. What Mnemosyne adds beside Obsidian. */}
      <div style={card}>
        <div style={head}><Sparkles size={15} style={{ color: 'var(--accent-obsidian-text)' }} />{t('onboarding.obsidian.gainsTitle')}</div>
        <ul style={{ ...body, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>{t('onboarding.obsidian.gainBoard')}</li>
          <li>{t('onboarding.obsidian.gainAsk')}</li>
          <li>{t('onboarding.obsidian.gainNotes')}</li>
          <li>{t('onboarding.obsidian.gainCross')}</li>
          <li>{t('onboarding.obsidian.gainBackup')}</li>
        </ul>
      </div>
      {children}
    </section>
  );
}
