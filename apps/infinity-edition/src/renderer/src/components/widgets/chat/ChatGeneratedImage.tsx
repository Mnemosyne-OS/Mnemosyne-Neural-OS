// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatGeneratedImage — a picture the forge drew for this conversation, under its line.
 *
 * Only the PATH is kept in the message, so a reloaded conversation reads the
 * file again rather than carrying megabytes of base64. A file that moved or
 * was discarded says so, with its path: an empty frame would read as a
 * drawing that never came.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { readPictureData } from '../../../lib/imageJobs';

/** The picture under its line, read from its path; a file gone says so with the path. */
export function ChatGeneratedImage({ path, model }: { path: string; model: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ at: 'loading' } | { at: 'ok'; url: string } | { at: 'error'; error: string }>({ at: 'loading' });
  useEffect(() => {
    let alive = true;
    void readPictureData(path).then(r => {
      if (!alive) return;
      setState(r.success && r.data ? { at: 'ok', url: r.data } : { at: 'error', error: r.error ?? 'unknown' });
    }).catch((err: unknown) => {
      console.error('[chat] generated picture unreadable:', err);
      if (alive) setState({ at: 'error', error: err instanceof Error ? err.message : String(err) });
    });
    return () => { alive = false; };
  }, [path]);
  if (state.at === 'loading') return <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>{t('assistant.image.loadingPicture')}</div>;
  if (state.at === 'error') return <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>{t('assistant.image.unreadable', { path })}</div>;
  return (
    <img
      src={state.url}
      alt={t('assistant.image.done', { model })}
      title={path}
      style={{ display: 'block', marginTop: 8, maxWidth: 'min(100%, 420px)', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
    />
  );
}
