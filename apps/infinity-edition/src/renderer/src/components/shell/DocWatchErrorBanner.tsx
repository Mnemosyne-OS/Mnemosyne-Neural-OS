// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DocWatchErrorBanner — the vault watcher DIED, and the user is told.
 *
 * Until 2026-08-29 chokidar's own 'error' ended at a `console.error` inside
 * core-engine and nowhere else (doc 91 §6.4). The failure that matters is
 * Linux-shaped: chokidar watches through inotify, `fs.inotify.max_user_watches`
 * is 8192 on a good many distros, and a large Obsidian vault walks straight
 * past it. From that moment DocWatch is dead on that machine while the folder
 * still looks configured in Settings — a feature that quietly does nothing.
 * An error nobody is shown is indistinguishable from an empty folder.
 *
 * Two honest registers, never blurred:
 *   - ENOSPC: the engine received that errno, so the cause CAN be named, and
 *     the way back is a sysctl only the human can run. Both are shown.
 *   - anything else: an unknown, and it reads as one — the raw message, no
 *     invented diagnosis and no invented remedy.
 *
 * Rides the existing `docwatch.onEvent` rail (no new IPC channel). Per-file
 * ingestion errors (scope 'file') are deliberately ignored here: one bad PDF is
 * not a dead watcher, and it is already counted in the DocWatch stats.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Copy, Check } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useNavSide, cornerRailInsets } from '../../theme/useNavSide';

/** The sysctl that raises the inotify ceiling — a command, never translated. */
const INOTIFY_CMD = 'sudo sysctl -w fs.inotify.max_user_watches=524288';
/** ...and the drop-in file that makes it survive a reboot. */
const INOTIFY_PERSIST_CMD =
  'echo fs.inotify.max_user_watches=524288 | sudo tee /etc/sysctl.d/99-mnemosyne-inotify.conf';

interface WatcherFailure {
  vaultId:    string;
  vaultName:  string;
  errorCode?: string;
  message:    string;
}

/** One-click copy for a command the user has to run in a terminal. */
function CommandLine({ cmd }: { cmd: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1_600);
    return () => clearTimeout(id);
  }, [copied]);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(cmd)
      .then(() => setCopied(true))
      .catch((err) => console.warn('[DOCWATCH-ERROR-BANNER] clipboard copy failed:', err));
  }, [cmd]);

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 6,
      background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
      borderRadius: 6, padding: '5px 6px',
    }}>
      <code style={{
        flex: 1, fontFamily: 'monospace', fontSize: 10.5, lineHeight: 1.4,
        color: 'var(--text-secondary)', userSelect: 'text', wordBreak: 'break-all',
      }}>{cmd}</code>
      <button
        onClick={copy}
        aria-label={t('docwatch.watcherError.copy')}
        title={t('docwatch.watcherError.copy')}
        style={{
          background: 'none', border: 'none', cursor: 'pointer', padding: 2,
          color: copied ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)',
          display: 'flex', flexShrink: 0,
        }}
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </div>
  );
}

export default function DocWatchErrorBanner() {
  const { t } = useI18n();
  const inset = cornerRailInsets(useNavSide().side);
  // One entry per vault: the same machine-wide limit kills every watcher, and
  // repeating an identical card per vault would bury the single fix.
  const [failures, setFailures] = useState<Map<string, WatcherFailure>>(new Map());

  useEffect(() => {
    const stop = window.mnemo.docwatch.onEvent((evt) => {
      if (evt.type !== 'error' || evt.scope !== 'watcher') return;
      setFailures((prev) => {
        const next = new Map(prev);
        next.set(evt.vaultId, {
          vaultId:   evt.vaultId,
          vaultName: evt.vaultName || evt.vaultId,
          errorCode: evt.errorCode,
          message:   evt.message ?? '',
        });
        return next;
      });
    });
    return () => { stop?.(); };
  }, []);

  const dismiss = useCallback(() => setFailures(new Map()), []);

  const all = [...failures.values()];
  const shown = all[all.length - 1];
  if (!shown) return null;

  // The ONLY cause this card is allowed to name is the errno the engine
  // actually received. Everything else is an unknown, and says so.
  const isInotifyLimit = shown.errorCode === 'ENOSPC';

  return (
    <div
      role="alert"
      style={{
        position: 'absolute', bottom: inset.bottom, left: inset.left, zIndex: 11000,
        width: 380, maxWidth: '86vw',
        background: 'var(--bg-menu)',
        border: '1px solid var(--accent-danger-border)',
        borderRadius: 12, padding: '13px 14px',
        boxShadow: '0 10px 32px rgba(0, 0, 0, 0.45)',
        display: 'flex', flexDirection: 'column', gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <AlertTriangle size={15} style={{ color: 'var(--accent-danger-text)', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('docwatch.watcherError.title')}
        </span>
        <button
          onClick={dismiss}
          aria-label={t('docwatch.watcherError.dismiss')}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-muted)', fontSize: 14, padding: 2,
          }}
        >×</button>
      </div>

      <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {t(isInotifyLimit ? 'docwatch.watcherError.enospcBody' : 'docwatch.watcherError.unknownBody')
          .replace('{vault}', shown.vaultName)}
      </div>

      {all.length > 1 && (
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t('docwatch.watcherError.alsoOthers').replace('{count}', String(all.length - 1))}
        </div>
      )}

      {isInotifyLimit && (
        <>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)' }}>
            {t('docwatch.watcherError.enospcFix')}
          </div>
          <CommandLine cmd={INOTIFY_CMD} />
          <div style={{ fontSize: 10.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>
            {t('docwatch.watcherError.enospcPersist')}
          </div>
          <CommandLine cmd={INOTIFY_PERSIST_CMD} />
          <div style={{ fontSize: 10.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>
            {t('docwatch.watcherError.restart')}
          </div>
        </>
      )}

      {/* The raw failure, verbatim, in both registers: it is the only thing
          certainly true, and the unknown case has nothing else to offer. */}
      {shown.message && (
        <div style={{
          fontSize: 10, lineHeight: 1.4, padding: '5px 7px', borderRadius: 6,
          fontFamily: 'monospace', wordBreak: 'break-word', userSelect: 'text',
          color: 'var(--accent-danger-text)',
          background: 'var(--accent-danger-bg)',
          border: '1px solid var(--accent-danger-border)',
        }}>
          {shown.message}
        </div>
      )}
    </div>
  );
}
