// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useSetupTodo, type SetupTodoItem } from '../../../hooks/useSetupTodo';
import { useI18n } from '../../../i18n/useI18n';
import { openSettingsAt, type SettingsDeepLink } from '../../../lib/settingsDeepLink';
import { SettingsPageHeader } from '../SettingsPageHeader';

/**
 * Where each deferred step is set (the steps Onboarding.tsx lets a person skip:
 * git, embedding, documents, vision, gestures; `spines` from older profiles).
 *
 * 2026-11-14, setup-todo-configure-dead-ends: only git, embedding and spines
 * had a destination, so documents, vision and gestures showed no « Configure »
 * at all; git led to Intelligence, where nothing sets a repository, and the
 * embedding engine led to Vaults although it is chosen in Intelligence › Memory.
 * Git has NO page: the repositories are set during onboarding only, so its row
 * offers no « Configure » rather than a door that opens on nothing.
 *
 * Review, 2026-11-14: a tabbed page opened without a tab lands on the tab
 * remembered last (Vaults on Maintenance, Gestures on Board). Vaults opens on
 * its vault list, Gestures on Camera (the permission, the engine, learning the
 * gestures). Images (theia) has no tab to name: it reads no tab from a link.
 */
const STEP_TO_ACTION: Record<string, { icon: string; link?: SettingsDeepLink }> = {
  git:       { icon: '⌥' },
  embedding: { icon: '⬡', link: { page: 'api', tab: 'memory' } },
  spines:    { icon: '◈', link: { page: 'vaults', tab: 'vaults' } },
  documents: { icon: '▤', link: { page: 'ocr' } },
  vision:    { icon: '◉', link: { page: 'theia' } },
  gestures:  { icon: '◇', link: { page: 'gestures', tab: 'camera' } },
};

interface Props {
  /** Callback to navigate to another settings page */
  onNavigate: (page: string) => void;
}

export default function SetupTodoPage({ onNavigate }: Props) {
  const { t } = useI18n();
  const { pending, loaded, dismissStep } = useSetupTodo();
  // Removals still waiting for main's answer, whether main confirmed one, and
  // what a refused one left to say.
  const [removing, setRemoving] = useState(0);
  const [removedOne, setRemovedOne] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // 2026-11-14, setup-todo-stale-never-clears: once the last step is removed
  // here, the rail drops its « Initial setup » entry (the list is shared now).
  // The page would stay open with no entry lit in the rail, so it goes back to
  // Profile, as the Developer page falls back to About when its entry goes.
  // Only once main has answered for every removal: leaving at the click put the
  // person on Profile while a refused step came back in the rail without a word.
  useEffect(() => {
    if (loaded && removedOne && removing === 0 && pending.length === 0) onNavigate('profile');
  }, [loaded, removedOne, removing, pending.length, onNavigate]);

  const remove = async (step: string) => {
    setRemoveError(null);
    setRemoving(n => n + 1);
    const removed = await dismissStep(step);
    setRemoving(n => n - 1);
    if (removed) setRemovedOne(true);
    else setRemoveError(t('settings.setupTodoRemoveFailed'));
  };

  // The label stored in the profile is frozen in the language of the install:
  // the step id is translated now, the stored label kept for an unknown step.
  const stepLabel = (item: SetupTodoItem): string => {
    const key = `onboarding.stepLabels.${item.step}`;
    const said = t(key);
    return said === key ? item.label : said;
  };

  // A link with a tab goes through openSettingsAt so the target page reads the
  // tab; a page alone goes through the container's own navigation.
  const open = (link: SettingsDeepLink) => {
    if (link.tab) openSettingsAt(link);
    else onNavigate(link.page);
  };

  if (!loaded) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '32px 0' }}>
        {t('common.loading')}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '640px' }}>
      {/* The subtitle names « remove », the row button's word (it said « dismiss »). */}
      <SettingsPageHeader
        eyebrow={t('settings.setupTodo.eyebrow')}
        title={t('settings.setupTodo.title')}
        subtitle={t('settings.setupTodoSubtitle')}
        style={{ marginBottom: '32px' }}
      />

      {/* Empty state */}
      <AnimatePresence mode="wait">
        {pending.length === 0 ? (
          <motion.div
            key="done"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center',
              gap: '12px', padding: '48px 24px', textAlign: 'center',
              background: 'var(--bg-surface)', borderRadius: '12px',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <span style={{ fontSize: '32px', opacity: 0.6 }}>✓</span>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: 0 }}>
              {t('settings.setupTodo.allDone')}
            </p>
          </motion.div>
        ) : (
          <motion.div
            key="list"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            {pending.map(item => {
              const action = STEP_TO_ACTION[item.step];
              const link = action?.link;
              return (
                <motion.div
                  key={item.step}
                  layout
                  data-testid={`setup-todo-${item.step}`}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12, height: 0, marginBottom: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '14px',
                    padding: '14px 16px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '10px',
                  }}
                >
                  {/* Icon */}
                  <span style={{
                    fontSize: '18px', opacity: 0.5,
                    width: '28px', textAlign: 'center', flexShrink: 0,
                  }}>
                    {action?.icon ?? '◌'}
                  </span>

                  {/* Label + hint */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>
                      {stepLabel(item)}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {t('settings.setupTodo.skippedDuring')}
                    </div>
                  </div>

                  {/* CTA row */}
                  <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                    {link && (
                      <button
                        type="button"
                        onClick={() => open(link)}
                        style={{
                          fontSize: '12px', padding: '6px 12px', borderRadius: '6px',
                          background: 'var(--accent-violet)', color: '#fff',
                          border: 'none', cursor: 'pointer',
                          transition: 'opacity 150ms ease-out',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.opacity = '0.85')}
                        onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
                      >
                        {t('settings.setupTodo.configure')} →
                      </button>
                    )}
                    {/* « Remove », not « Dismiss »: it serves a step done elsewhere as
                        much as a step not wanted (2026-11-14, setup-todo-stale-never-clears). */}
                    <button
                      type="button"
                      onClick={() => { void remove(item.step); }}
                      title={t('settings.setupTodoRemoveHint')}
                      style={{
                        fontSize: '12px', padding: '6px 10px', borderRadius: '6px',
                        background: 'transparent',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        transition: 'all 150ms ease-out',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = 'var(--text-muted)';
                        e.currentTarget.style.color = 'var(--text-secondary)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'var(--border-subtle)';
                        e.currentTarget.style.color = 'var(--text-muted)';
                      }}
                    >
                      {t('settings.setupTodoRemove')}
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* A removal main refused: the step is back in the list, and this says why. */}
      {removeError && (
        <p role="alert" data-testid="setup-todo-remove-error" style={{ fontSize: '12px', color: 'var(--accent-danger-text)', marginTop: '16px', lineHeight: 1.5 }}>
          {removeError}
        </p>
      )}

      {/* Footer note: what the two buttons of a row do. */}
      {pending.length > 0 && (
        <p style={{
          fontSize: '12px', color: 'var(--text-muted)',
          marginTop: '20px', lineHeight: 1.5,
        }}>
          {t('settings.setupTodoNote')}
        </p>
      )}
    </div>
  );
}
