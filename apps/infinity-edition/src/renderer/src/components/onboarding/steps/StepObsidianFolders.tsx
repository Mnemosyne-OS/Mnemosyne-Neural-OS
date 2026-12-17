// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepObsidianFolders — the optional "I already keep notes somewhere" half of
 * the vault step: link existing folders (Obsidian and friends), choose which
 * vault each one feeds, and which file extensions are picked up.
 *
 * Optional on purpose, and separate from creating the first vault: a human with
 * an existing corpus and a human starting fresh are answering different
 * questions, and mixing them makes the second one read as a prerequisite.
 */
import { SlidersHorizontal, Trash2 } from 'lucide-react';
import type { NoteSource } from '../declaredNoteFolders';

/** Product names, said as they are in every language. */
const SOURCE_NAME: Record<NoteSource, string> = { obsidian: 'Obsidian', logseq: 'Logseq', affine: 'AFFiNE', notion: 'Notion', graphify: 'graphify' };

/**
 * Where the folder's format scan stands. `pending` holds the workspace
 * creation back: creating while it runs used to drop the folder being scanned.
 * `unreadable` covers both a folder main could not list and a scan that
 * failed on the way; the row says it, the folder stays linked and watches md.
 */
export type FolderScanState = 'pending' | 'read' | 'unreadable';

export interface ObsidianFolderEntry {
  path: string;
  /** Matches a profile id, or 'perso'. */
  vaultId: string;
  /** Extensions actually indexed from this folder. */
  extensions: string[];
  /** What the scan found, with counts — absent until it has read the folder. */
  detectedExtensions?: Record<string, number>;
  scan: FolderScanState;
  /** Set when the folder was declared on an earlier screen, not picked here. */
  source?: NoteSource;
}

export interface StepObsidianFoldersProps {
  obsidianFolders: ObsidianFolderEntry[];
  selectObsidianFolder: () => void;
  removeObsidianFolder: (path: string) => void;
  updateFolderVault: (path: string, vaultId: string) => void;
  toggleExtension: (path: string, ext: string) => void;
  /** The vaults a linked folder can feed. */
  availableVaults: Array<{ id: string; name: string }>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** An Obsidian user reads Obsidian's words; anyone else, notes folders. */
  obsidian?: boolean;
}

export default function StepObsidianFolders({
  obsidianFolders, selectObsidianFolder, removeObsidianFolder,
  updateFolderVault, toggleExtension,
  availableVaults, t, obsidian = false,
}: StepObsidianFoldersProps) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '10px',
      padding: '16px', background: 'var(--bg-surface)',
      border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t(obsidian ? 'onboarding.workspace.obsidianSection' : 'onboarding.workspace.notesSection')}
        </span>
        <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
          {t('onboarding.workspace.notesDesc')}
        </span>
      </div>

      {/* Obsidian folder list */}
      {obsidianFolders.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
          {obsidianFolders.map(folder => (
            <div
              key={folder.path}
              role="group"
              aria-label={folder.path}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '10px 12px',
                background: 'var(--bg-void, rgba(0,0,0,0.15))',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {/* Folder info & Vault dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', overflow: 'hidden', flex: 1 }}>
                  <span style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 500 }}>
                    {folder.path.split(/[\\/]/).pop()}
                  </span>
                  <span style={{ fontSize: '9.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {folder.path}
                  </span>
                  {folder.source && (
                    <span data-testid="folder-declared" style={{ fontSize: '9.5px', color: 'var(--accent-success-text)' }}>
                      ✓ {t('onboarding.workspace.declaredEarlier', { source: SOURCE_NAME[folder.source] })}
                    </span>
                  )}
                  {folder.scan === 'pending' && (
                    <span role="status" style={{ fontSize: '9.5px', color: 'var(--text-secondary)' }}>
                      {t('onboarding.workspace.folderScanning')}
                    </span>
                  )}
                  {folder.scan === 'unreadable' && (
                    <span role="alert" style={{ fontSize: '9.5px', color: 'var(--danger)' }}>
                      {t('onboarding.workspace.folderUnreadable')}
                    </span>
                  )}
                </div>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <select
                    value={folder.vaultId}
                    onChange={(e) => updateFolderVault(folder.path, e.target.value)}
                    style={{
                      background: '#1F202E',
                      border: '1.5px solid var(--accent)',
                      borderRadius: '6px',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      padding: '5px 10px',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {availableVaults.map(v => (
                      <option key={v.id} value={v.id} style={{ background: '#1F202E', color: '#FFFFFF' }}>
                        {v.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => removeObsidianFolder(folder.path)}
                    style={{
                      background: 'none', border: 'none', cursor: 'pointer',
                      color: 'var(--text-muted)', display: 'flex', alignItems: 'center',
                      padding: '4px', borderRadius: '4px',
                      transition: 'color 150ms ease',
                    }}
                    onMouseEnter={e => e.currentTarget.style.color = 'rgba(255,90,90,1)'}
                    onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* Extensions Pills section */}
              {folder.detectedExtensions && Object.keys(folder.detectedExtensions).length > 0 && (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  borderTop: '1px solid rgba(255,255,255,0.05)',
                  paddingTop: '8px',
                  marginTop: '2px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}>
                    <SlidersHorizontal size={10} />
                    <span style={{ fontSize: '9px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {t('onboarding.workspace.extFilters')}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {Object.entries(folder.detectedExtensions)
                      .filter(([, count]) => count > 0)
                      .sort((a, b) => b[1] - a[1]) // sort by count descending
                      .map(([ext, count]) => {
                        const isChecked = folder.extensions.includes(ext);
                        return (
                          <button
                            key={ext}
                            type="button"
                            aria-pressed={isChecked}
                            onClick={() => toggleExtension(folder.path, ext)}
                            style={{
                              fontSize: '9.5px',
                              padding: '3px 8px',
                              borderRadius: '20px',
                              cursor: 'pointer',
                              border: isChecked ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                              background: isChecked ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)' : 'rgba(255,255,255,0.02)',
                              color: isChecked ? 'var(--text-primary)' : 'var(--text-muted)',
                              transition: 'all 150ms ease',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <span style={{ fontWeight: isChecked ? 600 : 400 }}>.{ext}</span>
                            <span style={{ opacity: 0.6, fontSize: '8.5px' }}>({count})</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add button */}
      <button
        type="button"
        onClick={selectObsidianFolder}
        style={{
          width: '100%', padding: '9px',
          background: 'transparent', border: '1px dashed var(--accent)',
          borderRadius: '8px', color: 'var(--accent)',
          fontSize: '11.5px', fontWeight: 500, cursor: 'pointer',
          transition: 'all 200ms ease', textAlign: 'center', marginTop: '4px',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.background = 'var(--accent-soft)';
          e.currentTarget.style.color = 'var(--text-primary)';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = 'var(--accent)';
        }}
      >
        {t(obsidian ? 'onboarding.workspace.addObsidianBtn' : 'onboarding.workspace.addNotesBtn')}
      </button>
    </div>

  );
}
