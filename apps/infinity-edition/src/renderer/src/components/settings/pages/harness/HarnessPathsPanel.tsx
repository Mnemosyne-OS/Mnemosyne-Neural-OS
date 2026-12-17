// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HarnessPathsPanel — Settings › Harness › Paths (doc 207 lot 4).
 *
 * Every guided path of the UI language, the shipped ones and the person's own,
 * each with its switch. Below, the folder the person's paths are read from
 * (`~/.mnemosyne/harness/<locale>/*.doors.json`) and the files refused, each
 * with its reason: a file that is not taken says why, never disappears.
 *
 * « Your paths » (doc 207 §11.4): each of the person's paths with what main's
 * analysis found (apps, actions and their effect, triggers, warnings). One that
 * runs actions waits for « Allow… », which asks in main's native box; the page
 * itself never approves.
 *
 * @module components/settings/pages/harness/HarnessPathsPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SettingsCard } from '../../SettingsCard';
import { settingsCardGrid } from '../../settingsLayout';
import { HARNESS_PREFS_EVENT, readPathsOff, writePathOn } from '../../../../lib/harnessPrefs';
import { setUserTrees, treesFor } from '../../../shell/voice/guidedDoors';
import type { DoorsTree } from '../../../../../../shared/types/manual/manualDoors';
import { isShippedGuide } from './harnessModel';

type T = (key: string, vars?: Record<string, string | number>) => string;
type FolderState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; dir: string; paths: HarnessUserPathEntry[]; refused: Array<{ file: string; reason: string }> };

const READ_TIMEOUT_MS = 15_000;
/** Main's box closes itself after 10 minutes; a minute more frees the button if main never answers. */
const DECIDE_APPROVE_MS = 11 * 60_000;

/** One path is one language and one id: the same id may exist in fr and en (verifier pass, 07/11). */
const pathId = (p: HarnessUserPathEntry): string => `${p.locale}/${p.guide}`;

const EFFECT_COLOR = { spend: 'var(--accent-danger)', write: 'var(--accent-orange)', read: 'var(--text-muted)' } as const;

/** One of the person's paths: its state, what it does, and the gesture that changes the state. */
function YourPath({ p, t, busy, onApprove, onRevoke }: {
  p: HarnessUserPathEntry; t: T; busy: boolean; onApprove: () => void; onRevoke: () => void;
}) {
  const a = p.analysis;
  const nameOf = (id: string): string => a.names[id] ?? id;
  const small: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', margin: 0 };
  const btn: React.CSSProperties = {
    alignSelf: 'flex-start', fontSize: 11, padding: '3px 10px', borderRadius: 4, cursor: busy ? 'wait' : 'pointer',
    border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-primary)',
  };
  return (
    <div data-testid="harness-your-path" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 0', borderTop: '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-primary)' }}>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
        <span data-testid="harness-path-state" style={{ fontSize: 10, color: p.state === 'pending' ? 'var(--accent-orange)' : 'var(--text-muted)' }}>
          {t(`harness.paths.state.${p.state}`)}
        </span>
      </div>
      <code style={{ fontSize: 10, color: 'var(--text-muted)' }}>{p.file}</code>
      {a.opens.length > 0 && <p style={small}>{t('harness.paths.opens', { apps: a.opens.map(nameOf).join(', ') })}</p>}
      {a.actions.map(x => (
        <p key={`${x.node}.${x.branch}`} data-testid="harness-path-action" style={{ ...small, color: EFFECT_COLOR[x.effect] }}>
          {`${nameOf(x.app)} › ${x.action} · ${t(`harness.paths.effect.${x.effect}`)}`}
        </p>
      ))}
      {(a.triggers.afterPages.length > 0 || a.triggers.onOpenApps.length > 0) && (
        <p style={small}>
          {[
            ...(a.triggers.afterPages.length ? [t('harness.paths.afterPages', { count: a.triggers.afterPages.length })] : []),
            ...(a.triggers.onOpenApps.length ? [t('harness.paths.onOpen', { apps: a.triggers.onOpenApps.map(nameOf).join(', ') })] : []),
          ].join(' · ')}
        </p>
      )}
      {a.warnings.filter(w => w !== 'actions').map(w => (
        <p key={w} data-testid="harness-path-warning" style={{ ...small, color: w === 'spend' ? 'var(--accent-danger)' : 'var(--accent-orange)' }}>
          {t(`harness.paths.warn.${w}`)}
        </p>
      ))}
      {p.state === 'pending' && <button type="button" disabled={busy} onClick={onApprove} style={btn}>{t('harness.paths.approve')}</button>}
      {p.state === 'approved' && <button type="button" disabled={busy} onClick={onRevoke} style={btn}>{t('harness.paths.revoke')}</button>}
    </div>
  );
}

export default function HarnessPathsPanel({ t, lang }: { t: T; lang: string }) {
  const [folder, setFolder] = useState<FolderState>({ status: 'loading' });
  const [trees, setTrees] = useState<DoorsTree[]>(() => treesFor(lang));
  const [off, setOff] = useState<string[]>(readPathsOff);
  const [notSaved, setNotSaved] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ path: string; key: string } | null>(null);
  const alive = useRef(true);
  // The pending read's safety timer, cleared on unmount as well as on the answer.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(() => {
    setFolder({ status: 'loading' });
    if (timer.current) clearTimeout(timer.current);
    const own = setTimeout(() => { if (alive.current) setFolder({ status: 'error', error: 'TIMEOUT' }); }, READ_TIMEOUT_MS);
    timer.current = own;
    window.mnemo.harness.userPaths()
      .then((res) => {
        if (!alive.current) return;
        if (!res?.success || !res.data) { setFolder({ status: 'error', error: res?.error ?? 'unknown' }); return; }
        setUserTrees(res.data.trees as Record<string, DoorsTree[]>);
        setTrees(treesFor(lang));
        setFolder({ status: 'ready', dir: res.data.dir, paths: res.data.paths ?? [], refused: res.data.refused });
      })
      .catch((err: unknown) => {
        console.warn('[HarnessPathsPanel] your paths could not be read:', err);
        if (alive.current) setFolder({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => { clearTimeout(own); if (timer.current === own) timer.current = null; });
  }, [lang]);

  useEffect(() => {
    alive.current = true;
    load();
    const onPrefs = () => setOff(readPathsOff());
    window.addEventListener(HARNESS_PREFS_EVENT, onPrefs);
    window.addEventListener('storage', onPrefs);
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener(HARNESS_PREFS_EVENT, onPrefs);
      window.removeEventListener('storage', onPrefs);
    };
  }, [load]);

  /** Approve (main asks in its box) or withdraw, then read the folder again. */
  const decide = (p: HarnessUserPathEntry, approve: boolean) => {
    const id = pathId(p);
    setBusy(id);
    setAnswer(null);
    // Main closes its box as a no after 10 minutes (APPROVAL_WAIT_MS): this
    // bound only frees the button if main never answers at all.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), approve ? DECIDE_APPROVE_MS : READ_TIMEOUT_MS); });
    const call: Promise<{ success: boolean; data?: unknown } | null> = Promise.race([
      approve
        ? window.mnemo.harness.approvePath({ locale: p.locale, guide: p.guide })
        : window.mnemo.harness.revokePath({ locale: p.locale, guide: p.guide }),
      late,
    ]);
    call
      .then((res) => {
        if (!alive.current) return;
        if (!res?.success) setAnswer({ path: id, key: 'harness.paths.failed' });
        else if (approve && !(res.data as { approved?: boolean } | undefined)?.approved) setAnswer({ path: id, key: 'harness.paths.notApproved' });
        load();
      })
      .catch((err: unknown) => {
        console.warn('[HarnessPathsPanel] the approval could not be changed:', err);
        if (alive.current) setAnswer({ path: id, key: 'harness.paths.failed' });
      })
      .finally(() => { clearTimeout(timer); if (alive.current) setBusy(null); });
  };

  const toggle = (guide: string, on: boolean) => {
    setNotSaved(!writePathOn(guide, on));
    setOff(readPathsOff());
  };
  const hint: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', margin: 0 };
  const reload = (
    <button type="button" onClick={load} title={t('harness.paths.reload')} aria-label={t('harness.paths.reload')}
      style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2 }}>
      <RefreshCw size={13} />
    </button>
  );

  return (
    <div style={settingsCardGrid}>
      <SettingsCard title={t('harness.paths.card')}>
        {trees.length === 0 && <p style={hint} data-testid="harness-paths-none">{t('harness.paths.none')}</p>}
        {trees.map(tree => {
          const on = !off.includes(tree.guide);
          return (
            <label key={tree.guide} data-testid="harness-path" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={on} onChange={() => toggle(tree.guide, !on)} aria-label={t('harness.paths.on', { title: tree.title })} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tree.title}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                {isShippedGuide(tree.guide) ? t('harness.paths.shipped') : t('harness.paths.yours')}
              </span>
            </label>
          );
        })}
        {notSaved && <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }}>{t('harness.notSaved')}</p>}
      </SettingsCard>

      <SettingsCard title={t('harness.paths.mine')}>
        {folder.status === 'ready' && folder.paths.length === 0 && <p style={hint} data-testid="harness-paths-none-yours">{t('harness.paths.noneYours')}</p>}
        {folder.status === 'ready' && folder.paths.map(p => (
          <div key={pathId(p)}>
            <YourPath p={p} t={t} busy={busy === pathId(p)} onApprove={() => decide(p, true)} onRevoke={() => decide(p, false)} />
            {answer?.path === pathId(p) && <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }}>{t(answer.key)}</p>}
          </div>
        ))}
        {folder.status === 'loading' && <p style={hint}>{t('harness.paths.loading')}</p>}
        {folder.status === 'error' && (
          <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }} data-testid="harness-your-paths-error">{t('harness.paths.error', { error: folder.error })}</p>
        )}
      </SettingsCard>

      <SettingsCard title={t('harness.paths.folder')} aside={reload}>
        {folder.status === 'loading' && <p style={hint} data-testid="harness-paths-loading">{t('harness.paths.loading')}</p>}
        {folder.status === 'error' && (
          <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }} data-testid="harness-paths-error">{t('harness.paths.error', { error: folder.error })}</p>
        )}
        {folder.status === 'ready' && (
          <>
            <code data-testid="harness-paths-dir" style={{ fontSize: 11, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{folder.dir}</code>
            <p style={hint}>{t('harness.paths.folderHint')}</p>
            {folder.refused.length === 0
              ? <p style={hint} data-testid="harness-paths-no-refused">{t('harness.paths.noRefused')}</p>
              : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <p style={{ ...hint, color: 'var(--accent-danger)' }}>{t('harness.paths.refused', { count: folder.refused.length })}</p>
                  {folder.refused.map(r => (
                    <div key={r.file} data-testid="harness-path-refused" style={{ fontSize: 11 }}>
                      <code style={{ color: 'var(--text-primary)' }}>{r.file}</code>
                      <span style={{ color: 'var(--text-muted)' }}>{' · '}{r.reason}</span>
                    </div>
                  ))}
                </div>
              )}
          </>
        )}
      </SettingsCard>
    </div>
  );
}
