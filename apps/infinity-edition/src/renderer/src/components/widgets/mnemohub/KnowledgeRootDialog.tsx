// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * KnowledgeRootDialog — "where does knowledge go?", asked once, before the
 * first Memory Pack is installed (doc 135 §6.6).
 *
 * The folder is proposed (main resolves it next to the vault root), another
 * one is one press away, and saving is main's job: it refuses a folder inside
 * the vaults, one that contains them, one that already holds files, and one it
 * cannot write into — each refusal worded by `knowledgeErrors`.
 *
 * 🎭 An unreadable saved choice is SAID, with its reason, above the same choice:
 * picking again replaces it (main allows it), and nothing is lost because the
 * old folder carries a marker and can be chosen back.
 *
 * ⚠️ The copy is a placeholder Tony will rewrite last (06/10).
 *
 * @module mnemohub/KnowledgeRootDialog
 */
import { useState } from 'react';
import { HubDialog } from './HubDialog';
import { HUB_CTA } from './hubStyles';
import { KNOWLEDGE_ERROR_KEYS } from './knowledgeErrors';
import { explainIpcError } from '../../../lib/ipcErrors';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { KnowledgeRootPending } from './useKnowledgeRootGate';

interface Props {
  t: (key: string, params?: Record<string, string | number>) => string;
  pending: KnowledgeRootPending;
  /** The root is saved, or the person chose to install past an unreadable one. */
  onProceed: () => void;
  onCancel: () => void;
}

const BUTTON = {
  borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem',
  cursor: 'pointer', outline: 'none',
} as const;

/**
 * The dialog itself. Saving is main's (`knowledge:setRoot`); this only proposes,
 * lets the person pick, and words a refusal, because a refused folder named in
 * a code reads as a crash.
 */
export function KnowledgeRootDialog({ t, pending, onProceed, onCancel }: Props) {
  const [chosen, setChosen] = useState(pending.suggested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unreadable = pending.reading.state === 'unreadable';

  const pick = async () => {
    try {
      const folder = await window.mnemo.dialog.selectFolder({ title: t('hub.knowledgeRoot.pickerTitle') });
      if (folder) { setChosen(folder); setError(null); }
    } catch (err) {
      console.error('[knowledge] folder picker failed:', err);
      setError(t('hub.knowledgeRoot.err.picker'));
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.knowledge.setRoot(chosen), 'knowledge.setRoot');
      if (res.success) { onProceed(); return; }
      setError(explainIpcError(res.error, t, code => t('hub.knowledgeRoot.err.unknown', { code: code ?? '—' }), KNOWLEDGE_ERROR_KEYS));
    } catch (err) {
      console.error('[knowledge] saving the knowledge root failed:', err);
      setError(t('hub.knowledgeRoot.err.timeout'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <HubDialog label={t('hub.knowledgeRoot.title')} onCancel={onCancel} canCancel={!busy} panelStyle={{ maxWidth: '460px' }}>
      <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
        {t('hub.knowledgeRoot.title')}
      </span>

      {unreadable && (
        <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
          {t('hub.knowledgeRoot.unreadable', {
            error: pending.reading.state === 'unreadable' ? pending.reading.error : '—',
          })}
        </p>
      )}
        <>
          <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
            {pending.app
              ? t('hub.knowledgeRoot.body', { app: pending.app.displayName })
              : t('hub.knowledgeRoot.bodyTab')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {t(chosen === pending.suggested ? 'hub.knowledgeRoot.proposed' : 'hub.knowledgeRoot.chosen')}
            </span>
            <code style={{
              fontSize: '0.78rem', padding: '8px 10px', borderRadius: '8px',
              background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)', wordBreak: 'break-all',
            }}>
              {chosen}
            </code>
            <button
              className="hub-action-btn"
              onClick={() => { void pick(); }}
              disabled={busy}
              style={{ ...BUTTON, alignSelf: 'flex-start', padding: '6px 12px', fontWeight: 500, background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              {t('hub.knowledgeRoot.pick')}
            </button>
          </div>
          <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.knowledgeRoot.hint')}
          </p>
        </>


      {error && (
        <p role="alert" style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--accent-error-text)' }}>
          {error}
        </p>
      )}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '4px' }}>
        <button
          className="hub-action-btn"
          onClick={onCancel}
          disabled={busy}
          style={{ ...BUTTON, fontWeight: 500, background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {t('hub.knowledgeRoot.cancel')}
        </button>
        <button
          className="hub-action-btn"
          onClick={() => { void save(); }}
          disabled={busy}
          style={{ ...BUTTON, ...HUB_CTA, fontWeight: 600, border: 'none' }}
        >
          {busy
            ? t('hub.knowledgeRoot.saving')
            : t('hub.knowledgeRoot.confirm')}
        </button>
      </div>
    </HubDialog>
  );
}
