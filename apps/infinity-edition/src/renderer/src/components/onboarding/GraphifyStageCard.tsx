// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GraphifyStageCard — on the stage of « Ton usage », what Mnemosyne OS does
 * for someone who ticked graphify (doc 208 §5.11). Offered to developers only
 * (WelcomeDoors).
 *
 * - The person points at the folder(s) where their projects live; main looks
 *   there (read-only, bounded, deadline) for `graphify-out/graph.json` and
 *   answers each project with the date of its graph and whether a commit is
 *   newer. graphify is never run.
 * - « Watch it » declares the project's SOURCE folder to the vault step
 *   (declaredNoteFolders), never `graphify-out/`: main already turns a picked
 *   `graphify-out/` into its project.
 * - Nothing found: the two commands and what the graph is for (GraphifyHowTo).
 *
 * Loading, error and data are each said (rule 11).
 *
 * @module components/onboarding/GraphifyStageCard
 */
import { useState } from 'react';
import { Check, FolderPlus, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import BrandMark from './BrandMark';
import GraphifyHowTo, { GraphifyCredit } from './GraphifyHowTo';
import { addGraphifyRoot, graphifyAgeKey, readGraphifyRoots, removeGraphifyRoot, useGraphifyScan } from './graphifyScan';
import { addNoteFolder, readNoteFolders } from './declaredNoteFolders';

const card = { padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 } as const;
const head = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' } as const;
const body = { margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 } as const;
const note = { margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 } as const;
const pill = { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-void)', border: '1px solid var(--accent)' } as const;
const mono = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)' } as const;
const AGE_COLOR = { behind: 'var(--accent-warning-text)', current: 'var(--accent-success-text)', unknown: 'var(--text-muted)' } as const;

export default function GraphifyStageCard(): JSX.Element {
  const { t, lang } = useI18n();
  const [roots, setRoots] = useState<string[]>(readGraphifyRoots);
  const [declared, setDeclared] = useState<string[]>(() => readNoteFolders().map((f) => f.path));
  const { state } = useGraphifyScan(roots);

  const pick = async (): Promise<void> => {
    try {
      const path = await window.mnemo.dialog.selectFolder();
      if (path) setRoots(addGraphifyRoot(path));
    } catch (err) {
      console.error('[GraphifyStageCard] folder picker failed:', err);
    }
  };
  const watch = (path: string): void => setDeclared(addNoteFolder(path, 'graphify').map((f) => f.path));
  const when = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }) : t('graphify.dateUnknown');

  const projects = state.status === 'done' ? state.data.projects : [];
  return (
    <div data-testid="notes-source-graphify" style={card}>
      <div style={head}><span style={{ color: 'var(--accent-info-text)' }}><BrandMark name="graphify" size={15} /></span>{t('onboarding.graphify.title')}</div>
      <p style={body}>{t('onboarding.graphify.body')}</p>

      {roots.map((r) => (
        <div key={r} data-testid="graphify-root" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
          <FolderPlus size={13} aria-hidden />
          <span style={mono} title={r}>{r}</span>
          <button type="button" aria-label={t('onboarding.notesSources.removeFolder')} title={t('onboarding.notesSources.removeFolder')} onClick={() => setRoots(removeGraphifyRoot(r))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2 }}>
            <X size={13} />
          </button>
        </div>
      ))}
      <button type="button" data-testid="graphify-pick" onClick={() => { void pick(); }} style={pill}>
        <FolderPlus size={13} aria-hidden />{t('graphify.pick')}
      </button>

      {state.status === 'loading' && <p style={note} data-testid="graphify-loading">{t('graphify.searching')}</p>}
      {state.status === 'error' && <p style={{ ...note, color: 'var(--accent-danger-text)' }} data-testid="graphify-error">{t('graphify.error').replace('{error}', state.error)}</p>}
      {state.status === 'done' && state.data.refused.map((r) => (
        <p key={`${r.path}:${r.error}`} style={{ ...note, color: 'var(--accent-warning-text)' }} data-testid="graphify-refused">
          {t('graphify.refused').replace('{path}', r.path).replace('{reason}', r.error)}
        </p>
      ))}

      {projects.length > 0 && (
        <>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {projects.map((p) => {
              const age = graphifyAgeKey(p.stale);
              const isDeclared = declared.includes(p.path);
              return (
                <li key={p.path} data-testid="graphify-project" style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '8px 10px', borderRadius: 10, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)' }}>
                  <span style={{ ...mono, fontSize: 12, color: 'var(--text-primary)' }} title={p.path}>{p.path}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {t('graphify.graphOf').replace('{date}', when(p.graphAt))}
                    {' · '}
                    <span data-testid="graphify-age" data-age={age} title={p.lastCommitAt ? when(p.lastCommitAt) : undefined} style={{ color: AGE_COLOR[age] }}>{t(`graphify.age.${age}`)}</span>
                  </span>
                  {isDeclared ? (
                    <span data-testid="graphify-declared" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--accent-success-text)' }}>
                      <Check size={13} aria-hidden />{t('onboarding.graphify.declared')}
                    </span>
                  ) : (
                    <button type="button" data-testid="graphify-watch" onClick={() => watch(p.path)} style={{ ...pill, padding: '4px 10px', fontSize: 11 }}>
                      {t('graphify.watch')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {state.status === 'done' && state.data.truncated && <p style={note}>{t('graphify.truncated')}</p>}
          <GraphifyCredit />
        </>
      )}

      {state.status === 'done' && projects.length === 0 && (
        <>
          {roots.length > 0 && <p style={note} data-testid="graphify-none">{t('graphify.noneFound')}</p>}
          {state.data.truncated && <p style={note}>{t('graphify.truncated')}</p>}
          <GraphifyHowTo />
        </>
      )}
    </div>
  );
}
