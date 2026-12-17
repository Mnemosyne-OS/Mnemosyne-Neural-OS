// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ObsidianExportButton — a chat answer written as a note into an Obsidian
 * vault the person chose (doc 174 §18).
 *
 *  - Nothing is drawn until main has answered, nor when Obsidian lists no
 *    vault: a button that cannot write anywhere is a dead control.
 *  - One vault: the click writes. Several: a list of their names first.
 *  - The outcome is said under the row, never only in a tooltip: the note's
 *    name, and a button that opens it in Obsidian; or the refusal in words.
 *
 * Main decides where the note goes (`<vault>/_mnemosyne-notes/`) and never
 * writes over a note: this component only names the vault.
 *
 * @module components/widgets/chat/ObsidianExportButton
 */
import { useRef, useState } from 'react';
import { BookOpenText, Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { ObsidianVault } from './obsidianVaults';

/** The sentence for a refusal main can give; an unknown code is shown as is. */
const ERROR_KEYS: Record<string, string> = {
  NOT_AN_OBSIDIAN_VAULT: 'chat.obsidianErrNotVault',
  NOTES_DIR_IS_LINK: 'chat.obsidianErrLink',
  NOTES_DIR_NOT_A_FOLDER: 'chat.obsidianErrLink',
  CORE_TOO_OLD: 'chat.obsidianErrCore',
  TOO_LARGE: 'chat.obsidianErrTooLarge',
};

type Outcome =
  | { kind: 'idle' }
  | { kind: 'writing' }
  | { kind: 'written'; path: string; name: string; vault: string }
  | { kind: 'failed'; code: string };

/** What a click writes into the chosen vault; main answers like `obsidian:exportNote`. */
export type ObsidianExporter = (vault: ObsidianVault) => Promise<{ success: boolean; error?: string; data?: { path: string; name: string } }>;

interface Props {
  /** Obsidian's vaults, loaded once for the whole conversation. */
  vaults: ObsidianVault[];
  /** Ignored when `exporter` is given. */
  answer?: string;
  question?: string;
  sourcePaths?: string[];
  visible: boolean;
  /** Another export than this answer (the whole conversation, §20). Default: this answer. */
  exporter?: ObsidianExporter;
  /** The button's name when it does not export an answer. */
  label?: string;
}

export function ObsidianExportButton({ vaults, answer = '', question, sourcePaths = [], visible, exporter, label }: Props): JSX.Element | null {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(menuOpen, () => setMenuOpen(false), [btnRef, menuRef]);

  if (vaults.length === 0) return null;

  const exportTo = async (vault: ObsidianVault): Promise<void> => {
    setMenuOpen(false);
    setOutcome({ kind: 'writing' });
    try {
      const res = exporter
        ? await exporter(vault)
        : await withIpcTimeout(window.mnemo.obsidian.exportNote({
          vault: vault.path, answer, question, sourcePaths, sourcesHeading: t('chat.obsidianSourcesHeading'),
        }), 'obsidian.exportNote');
      if (res.success && res.data) setOutcome({ kind: 'written', path: res.data.path, name: res.data.name, vault: vault.name });
      else setOutcome({ kind: 'failed', code: res.error ?? 'UNKNOWN' });
    } catch (err) {
      console.error('[CHAT-OBSIDIAN] export failed:', err);
      setOutcome({ kind: 'failed', code: err instanceof Error ? err.message : String(err) });
    }
  };

  const openNote = async (path: string): Promise<void> => {
    try {
      const res = await withIpcTimeout(window.mnemo.obsidian.openNote({ path }), 'obsidian.openNote');
      if (!res.success) setOutcome({ kind: 'failed', code: res.error ?? 'UNKNOWN' });
    } catch (err) {
      console.error('[CHAT-OBSIDIAN] open failed:', err);
      setOutcome({ kind: 'failed', code: err instanceof Error ? err.message : String(err) });
    }
  };

  const onClick = (): void => {
    if (outcome.kind === 'writing') return;
    const only = vaults.length === 1 ? vaults[0] : undefined;
    if (only) void exportTo(only);
    else setMenuOpen((o) => !o);
  };

  return (
    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <button
        ref={btnRef}
        type="button"
        onClick={onClick}
        disabled={outcome.kind === 'writing'}
        title={label ?? (vaults.length === 1 && vaults[0] ? t('chat.obsidianExportTo', { vault: vaults[0].name }) : t('chat.obsidianExport'))}
        aria-label={label ?? t('chat.obsidianExport')}
        aria-expanded={vaults.length > 1 ? menuOpen : undefined}
        style={{
          width: 24, height: 24, borderRadius: 6, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'transparent', border: 'none', color: 'var(--text-muted)',
          opacity: visible || outcome.kind !== 'idle' ? 1 : 0.45, transition: 'all 150ms',
        }}
      >
        {outcome.kind === 'writing' ? <Loader2 size={14} className="mnemo-spin" /> : <BookOpenText size={14} />}
      </button>

      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: 'absolute', bottom: 28, left: 0, zIndex: 20, minWidth: 180,
            padding: 4, borderRadius: 8, background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-md, 0 4px 14px rgba(0,0,0,0.3))',
          }}
        >
          <div style={{ padding: '4px 8px', fontSize: 10.5, color: 'var(--text-muted)' }}>{t('chat.obsidianPickVault')}</div>
          {vaults.map((v) => (
            <button
              key={v.path}
              type="button"
              role="menuitem"
              onClick={() => void exportTo(v)}
              title={v.path}
              style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '5px 8px', borderRadius: 5,
                fontSize: 11.5, background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-primary)',
              }}
            >
              {v.name}
            </button>
          ))}
        </div>
      )}

      {outcome.kind === 'written' && (
        <span data-testid="obsidian-written" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {t('chat.obsidianWritten', { name: outcome.name, vault: outcome.vault })}
          <button
            type="button"
            onClick={() => void openNote(outcome.path)}
            style={{ fontSize: 11, padding: '1px 6px', borderRadius: 5, cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            {t('chat.obsidianOpen')}
          </button>
        </span>
      )}
      {outcome.kind === 'failed' && (
        <span data-testid="obsidian-failed" style={{ fontSize: 11, color: 'var(--accent-warning-text)' }}>
          {(() => { const key = ERROR_KEYS[outcome.code]; return key ? t(key) : t('chat.obsidianErrOther', { code: outcome.code }); })()}
        </span>
      )}
    </span>
  );
}
