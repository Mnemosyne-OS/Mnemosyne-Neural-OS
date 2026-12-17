// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * KeyTransferCard — export the API keys, import them back after an update
 * (doc 155 §4). A strip at the top of Settings › API, under the mode line: at
 * the foot of column 03 nobody found it (field 2026-10-14).
 *
 * The case it serves is macOS: every update of the ad-hoc-signed build makes
 * the saved keys unreadable. Export on the old version, import on the new one.
 *
 * One click each way on the same computer: the export is sealed to this
 * machine and asks for nothing (2026-10-14: typing twelve characters twice was
 * too tedious). The passphrase only appears for the other-computer case,
 * behind its own button, or when the waiting export was made under one.
 *
 * The machine-sealed file is the AUTOMATIC copy: main keeps it current after
 * every key save (`setup/keyAutoExport.ts`, Tony 2026-10-14 "export auto"), so
 * it has no Delete button (it would come back) and the import leaves it.
 *
 * 🚨 No key value reaches this component. It sends a passphrase (or nothing)
 * and receives provider NAMES. An agent can open this page
 * (`setup.openSettings` "api"), never type here.
 *
 * 🎭 Three store states, three lines: keys saved (named), none, locked. A
 * locked store is never shown as "no key": the person would create keys they
 * already have.
 *
 * Style: glass buttons, the main action tinted green (style-cartouche §1),
 * one-line labels, no paragraph.
 * @module settings/api/KeyTransferCard
 */
import { useCallback, useEffect, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { keyProviderName } from './keyProviderNames';

type Status = NonNullable<Awaited<ReturnType<Window['mnemo']['keys']['transferStatus']>>['data']>;

const glass: CSSProperties = {
  padding: '8px 12px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
  color: 'var(--text-primary)',
  background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 22%, transparent)',
};
const glassPrimary: CSSProperties = {
  ...glass,
  fontWeight: 600,
  background: 'color-mix(in srgb, var(--accent-success-text) 22%, transparent)',
  border: '1px solid color-mix(in srgb, var(--accent-success-text) 60%, transparent)',
};
const linkButton: CSSProperties = {
  background: 'none', border: 'none', padding: '4px 2px', cursor: 'pointer',
  fontSize: '11px', color: 'var(--text-muted)', textDecoration: 'underline',
};

export function KeyTransferCard() {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  /** The other-computer export: sealed under a passphrase instead of this machine. */
  const [usePhrase, setUsePhrase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(() => readTransferStatus(setStatus, setLoadError), []);

  useEffect(() => { void refresh(); }, [refresh]);

  const errorText = useCallback((error: string | undefined, min: number): string => transferErrorText(t, error, min), [t]);

  const file = status?.file ?? null;
  // A file from before the machine seal, or one that is not ours, asks for the passphrase.
  const importNeedsPhrase = !!file && file.seal !== 'machine';

  const run = useCallback(
    (kind: 'export' | 'import' | 'delete') => runTransfer(kind, { status, setBusy, setResult, usePhrase, passphrase, t, setPassphrase, setUsePhrase, errorText, importNeedsPhrase, refresh }),
    [passphrase, usePhrase, importNeedsPhrase, status, t, errorText, refresh],
  );

  const storeLine = storeLineOf(t, loadError, status);
  const fileLine = fileLineOf(t, lang, file);

  const min = status?.minPassphrase ?? 12;
  // Only on a store that was READ: unknown is not "unlocked".
  const storeReadable = !!status && !loadError && status.store !== 'unreadable';
  const canExport = !busy && storeReadable && (!usePhrase || passphrase.length >= min);
  const canImport = !busy && !!file && (!importNeedsPhrase || passphrase.length > 0);
  const showPhrase = usePhrase || importNeedsPhrase;

  return (
    // Bare content: its card in Settings › Intelligence › Access carries the
    // frame and the title.
    <div data-testid="key-transfer-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* One row on a wide window: what is saved on the left, the action on the right. Wraps when narrow. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span data-testid="key-transfer-store" style={{ fontSize: '11px', color: status?.store === 'unreadable' || loadError ? 'var(--accent-warning-text)' : 'var(--text-muted)' }}>{storeLine}</span>
          {fileLine && <span data-testid="key-transfer-file" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{fileLine}</span>}
        </div>
        {transferActions({ t, showPhrase, passphrase, setPassphrase, min, file, canImport, run, canExport, busy, usePhrase, setUsePhrase })}
      </div>
      {result && (
        <span role="status" data-testid="key-transfer-result" style={{ fontSize: '11px', color: result.ok ? 'var(--accent-success-text)' : 'var(--accent-danger-text)' }}>
          {result.text}
        </span>
      )}
    </div>
  );
}


type Translate = ReturnType<typeof useI18n>['t'];

/** What the action row reads. */
interface ActionsCtx {
  t: Translate;
  showPhrase: boolean;
  passphrase: string;
  setPassphrase: Dispatch<SetStateAction<string>>;
  min: number;
  file: Status['file'];
  canImport: boolean;
  run: (kind: 'export' | 'import' | 'delete') => Promise<void>;
  canExport: boolean;
  busy: boolean;
  usePhrase: boolean;
  setUsePhrase: Dispatch<SetStateAction<boolean>>;
}

/** Reads which keys are saved and which export waits; a refusal is logged and said. */
async function readTransferStatus(setStatus: (s: Status) => void, setLoadError: (v: boolean) => void): Promise<void> {
  try {
    const r = await withIpcTimeout(window.mnemo.keys.transferStatus(), 'keys.transferStatus');
    if (r.success && r.data) { setStatus(r.data); setLoadError(false); }
    else { console.error('[KeyTransferCard] status refused:', r.error); setLoadError(true); }
  } catch (err) {
    console.error('[KeyTransferCard] status failed:', err);
    setLoadError(true);
  }
}

/** A refusal in words: the known codes, the save refusal with its cause, any other as it came. */
function transferErrorText(t: Translate, error: string | undefined, min: number): string {
  const raw = error ?? '';
  const code = raw.split(':')[0]?.trim() ?? '';
  if (code === 'SAVE_REFUSED') return t('api.keyTransfer.err.SAVE_REFUSED', { code: raw.slice(code.length + 1).trim() });
  const known = ['PASSPHRASE_TOO_SHORT', 'PASSPHRASE_EMPTY', 'KEYS_LOCKED', 'NOTHING_TO_EXPORT', 'NO_FILE', 'NOT_A_KEY_FILE', 'WRONG_PASSPHRASE', 'OTHER_MACHINE'];
  if (known.includes(code)) return t(`api.keyTransfer.err.${code}`, { min });
  return t('api.keyTransfer.err.generic', { error: raw || '?' });
}

/** What one transfer reads and sets. */
interface RunDeps {
  status: Status | null;
  setBusy: (v: boolean) => void;
  setResult: (v: { ok: boolean; text: string } | null) => void;
  usePhrase: boolean;
  passphrase: string;
  t: Translate;
  setPassphrase: (v: string) => void;
  setUsePhrase: (v: boolean) => void;
  errorText: (error: string | undefined, min: number) => string;
  importNeedsPhrase: boolean;
  refresh: () => Promise<void>;
}

/** Export, import or delete, then the outcome in one line and the status read again. */
async function runTransfer(kind: 'export' | 'import' | 'delete', d: RunDeps): Promise<void> {
  const { status, setBusy, setResult, usePhrase, passphrase, t, setPassphrase, setUsePhrase, errorText, importNeedsPhrase, refresh } = d;
  const min = status?.minPassphrase ?? 12;
  setBusy(true);
  setResult(null);
  try {
    if (kind === 'export') {
      const r = await withIpcTimeout(window.mnemo.keys.transferExport(usePhrase ? passphrase : ''), 'keys.transferExport', 30_000);
      if (r.success && r.data) {
        setResult({ ok: true, text: t('api.keyTransfer.exported', { count: r.data.providers.length + (r.data.hf ? 1 : 0) }) });
        setPassphrase('');
        setUsePhrase(false);
      } else setResult({ ok: false, text: errorText(r.error, min) });
    } else if (kind === 'import') {
      const r = await withIpcTimeout(window.mnemo.keys.transferImport(importNeedsPhrase ? passphrase : ''), 'keys.transferImport', 30_000);
      if (r.success && r.data) {
        const written = r.data.written.length + (r.data.hf === 'imported' ? 1 : 0);
        const kept = r.data.kept.length + (r.data.hf === 'kept' ? 1 : 0);
        const parts = [t('api.keyTransfer.imported', { written, kept })];
        if (r.data.hf === 'refused') parts.push(t('api.keyTransfer.hfRefused'));
        if (r.data.fileDeleted) parts.push(t('api.keyTransfer.deleted'));
        setResult({ ok: r.data.hf !== 'refused', text: parts.join(' · ') });
        setPassphrase('');
      } else setResult({ ok: false, text: errorText(r.error, min) });
    } else {
      const r = await withIpcTimeout(window.mnemo.keys.transferDelete(), 'keys.transferDelete');
      setResult(r.success ? { ok: true, text: t('api.keyTransfer.deleted') } : { ok: false, text: errorText(r.error, min) });
    }
  } catch (err) {
    console.error(`[KeyTransferCard] ${kind} failed:`, err);
    setResult({ ok: false, text: t('api.keyTransfer.err.generic', { error: err instanceof Error ? err.message : String(err) }) });
  } finally {
    setBusy(false);
    void refresh();
  }
}

/** What is saved: the keys named, none, locked, or unread. */
function storeLineOf(t: Translate, loadError: boolean, status: Status | null): string {
  let storeLine: string;
  if (loadError) storeLine = t('api.keyTransfer.statusFailed');
  else if (!status) storeLine = '…';
  else if (status.store === 'unreadable') storeLine = t('api.keyTransfer.locked');
  else if (status.store === 'none' && !status.hf) storeLine = t('api.keyTransfer.none');
  else {
    const names = status.providers.map(keyProviderName);
    if (status.hf) names.push(keyProviderName('huggingface'));
    storeLine = t('api.keyTransfer.saved', { list: names.join(', ') });
  }
  return storeLine;
}

/** The waiting export and when it was made, or null when there is none. */
function fileLineOf(t: Translate, lang: string, file: Status['file']): string | null {
  let fileLine: string | null = null;
  if (file) {
    const d = file.createdAt ? new Date(file.createdAt) : null;
    if (!d || Number.isNaN(d.getTime())) fileLine = t('api.keyTransfer.fileUnreadable');
    else fileLine = t(file.seal === 'machine' ? 'api.keyTransfer.fileFromMachine' : 'api.keyTransfer.fileFrom', { date: d.toLocaleString(lang) });
  }
  return fileLine;
}

/** The passphrase when one is needed, import, export, delete, and the other-computer switch. */
function transferActions(c: ActionsCtx): JSX.Element {
  const { t, showPhrase, passphrase, setPassphrase, min, file, canImport, run, canExport, busy, usePhrase, setUsePhrase } = c;
  return (
    <div style={{ flex: '1 1 340px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
      {showPhrase && (
        <input
          type="password"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder={t('api.keyTransfer.passphrase', { min })}
          aria-label={t('api.keyTransfer.passphrase', { min })}
          style={{ ...glass, cursor: 'text', fontSize: '12.5px', flex: '1 1 200px', minWidth: 0, boxSizing: 'border-box' }}
        />
      )}
      {file && (
        <button type="button" disabled={!canImport} onClick={() => void run('import')} style={{ ...glassPrimary, opacity: canImport ? 1 : 0.5 }}>
          {t('api.keyTransfer.import')}
        </button>
      )}
      <button type="button" disabled={!canExport} onClick={() => void run('export')} style={{ ...(file ? glass : glassPrimary), opacity: canExport ? 1 : 0.5 }}>
        {t('api.keyTransfer.export')}
      </button>
      {file && file.seal !== 'machine' && (
        <button type="button" disabled={busy} onClick={() => void run('delete')} style={{ ...glass, color: 'var(--accent-danger-text)' }}>
          {t('api.keyTransfer.delete')}
        </button>
      )}
      <button type="button" aria-pressed={usePhrase} onClick={() => { setUsePhrase((v) => !v); setPassphrase(''); }} style={linkButton}>
        {t('api.keyTransfer.otherComputer')}
      </button>
    </div>
  );
}
