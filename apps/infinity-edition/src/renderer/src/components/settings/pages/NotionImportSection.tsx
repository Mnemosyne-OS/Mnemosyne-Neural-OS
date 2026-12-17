// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotionImportSection — pull the pages a Notion token can see into a folder
 * you choose (doc 197).
 *
 * One press, one import. There is no watcher and no standing rule here: the
 * same floor doc 79 holds for every other way content enters memory. Point it
 * at a watched folder and the pages become memory; anywhere else, just files.
 *
 * - 🚨 The token is typed once and never shown again: main seals it and only
 *   says THAT there is one. The field is cleared after a save.
 * - ⛔ Read-only on Notion's side. The import only lists and reads.
 * - Every count of the receipt is said, including what was NOT done (files not
 *   saved, blocks unread, pages not listed this time): a short receipt reads
 *   as "everything".
 *
 * Mounted in Settings › Vaults › Import and on the Notion card of the
 * onboarding (which declares the folder to the vault step via `onImported`).
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { lastVerifiedAccount, rememberVerify, shouldVerify } from './notionVerifyCache';

// Read off the bridge contract (global.d.ts), never re-declared here.
type NotionApi = Window['mnemo']['notion'];
type Status = NonNullable<Awaited<ReturnType<NotionApi['status']>>['data']>;
type ImportResult = NonNullable<Awaited<ReturnType<NotionApi['import']>>['data']>;
type Progress = Parameters<Parameters<NotionApi['onProgress']>[0]>[0];

/**
 * How long the screen waits for an import before it says so. Main has its own
 * 30-minute deadline and stops cleanly; this only ends a spinner if the
 * channel never answered.
 */
const NOTION_IMPORT_CEILING_MS = 35 * 60_000;
/** How often a screen that did not start the running import asks whether it ended. */
const ELSEWHERE_POLL_MS = 2_000;
const IMPORT_TIMEOUT_LABEL = 'notion.import';

/** Notion's token page itself (its docs, 2026-11-03): the help text walks the clicks from there. */
const TOKEN_GUIDE_URL = 'https://www.notion.so/developers/tokens';

const card = {
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  fontSize: '12px',
} as const;
const small = { fontSize: '11px', marginTop: '4px' } as const;
const danger = { ...small, color: 'var(--accent-danger-text, #ff6b6b)' } as const;
/** One numbered step of the token's walk, one line each. */
const step = { margin: '3px 0' } as const;

interface Props {
  /** Told the folder an import just wrote into. */
  onImported?: (targetDir: string) => void;
  /** Told when Notion was just asked about the token (the Connectors tile re-reads it). */
  onChecked?: () => void;
}

export default function NotionImportSection({ onImported, onChecked }: Props = {}): JSX.Element {
  const { t, lang } = useI18n();
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const [status, setStatus] = useState<Status | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState('');
  const [tokenWarning, setTokenWarning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [targetDir, setTargetDir] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  /** When the shown result ended: set for the last import main kept, not for one run here. */
  const [resultAt, setResultAt] = useState<string | null>(null);
  /**
   * Main is importing for a screen that is gone (closed, remounted): this one
   * shows it running and reads the result when it ends, instead of « no folder ».
   */
  const [elsewhere, setElsewhere] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const targetDirRef = useRef<string | null>(null);
  targetDirRef.current = targetDir;

  // Read through a ref: `load` is memoised once, the parent's callback may change.
  const onCheckedRef = useRef(onChecked);
  onCheckedRef.current = onChecked;

  const load = useCallback(async (wanted: boolean, force = false): Promise<void> => {
    const verify = wanted && shouldVerify(force);
    if (verify) setChecking(true);
    try {
      const res = await withIpcTimeout(window.mnemo.notion.status({ verify }), 'notion.status');
      if (!aliveRef.current) return;
      applyStatus(res, verify, { setError, onCheckedRef, setStatus, busyRef, setElsewhere, setTargetDir, targetDirRef, setResult, setResultAt });
    } catch (err) {
      if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  // An import from a screen that is gone: read again until main says it ended.
  useEffect(() => {
    if (!elsewhere) return;
    const id = window.setInterval(() => void load(false), ELSEWHERE_POLL_MS);
    return () => window.clearInterval(id);
  }, [elsewhere, load]);

  useEffect(() => {
    const off = window.mnemo.notion.onProgress((p) => {
      if (aliveRef.current) setProgress(p);
    });
    return off;
  }, []);

  const errorText = (code: string): string => notionErrorText(t, code);

  const saveToken = async (): Promise<void> => {
    setSaving(true);
    try {
      const res = await withIpcTimeout(window.mnemo.notion.setToken(tokenDraft), 'notion.setToken');
      if (!aliveRef.current) return;
      if (!res.success) {
        setError(errorText(res.error ?? 'SEAL_REFUSED'));
        return;
      }
      // 🚨 The field is emptied: the token is not kept in the page.
      setTokenDraft('');
      setTokenWarning(res.data?.warning === 'UNEXPECTED_SHAPE');
      setError(null);
      await load(true, true);
    } catch (err) {
      if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setSaving(false);
    }
  };

  const forgetToken = async (): Promise<void> => {
    try {
      const res = await withIpcTimeout(window.mnemo.notion.removeToken(), 'notion.removeToken');
      if (!aliveRef.current) return;
      if (!res.success) setError(res.error ?? 'REMOVE_FAILED');
      else {
        setTokenWarning(false);
        setResult(null);
        await load(false);
      }
    } catch (err) {
      if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
    }
  };

  const openGuide = (): void => {
    window.mnemo.openExternal(TOKEN_GUIDE_URL).catch((err: unknown) => console.warn('[Notion] guide link failed:', err));
  };

  const chooseFolder = async (): Promise<void> => {
    try {
      const picked = await window.mnemo.dialog.selectFolder({ title: t('notion.pickFolder') });
      if (picked && aliveRef.current) {
        setTargetDir(picked);
        setResult(null);
        setResultAt(null);
      }
    } catch (err) {
      console.error('[Notion] folder dialog failed:', err);
      if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runImport = async (): Promise<void> => {
    if (!targetDir) return;
    await importInto(targetDir, { setBusy, setResult, setResultAt, setProgress, transcripts, aliveRef, setError, errorText, load, onImported, t });
  };

  const account = status?.account ?? null;
  const working = busy || elsewhere;
  const hasToken = status?.token.present === true;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="notion-import">
      {/* 2026-11-14 (connectors-notion-token-prose): no explanation paragraph
          above the section (style-cartouche §6). What it said is the tile's
          access line in Connectors, and the onboarding card has its own. */}
      {error && errorBox(t, error)}

      {status === null && !error && <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('notion.loading')}</p>}

      {status !== null && !hasToken && tokenWalk({ t, openGuide, saving, tokenDraft, setTokenDraft, saveToken })}

      {status !== null && hasToken && tokenState({ t, lang, status, checking, account, tokenWarning, forgetToken, working })}

      {status !== null && hasToken && importControls({ t, chooseFolder, working, targetDir, transcripts, setTranscripts, runImport, progress })}

      {result && receiptBox({ t, lang, result, resultAt })}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** What the import controls read. */
interface ImportCtx {
  t: Translate;
  chooseFolder: () => Promise<void>;
  working: boolean;
  targetDir: string | null;
  transcripts: boolean;
  setTranscripts: (v: boolean) => void;
  runImport: () => Promise<void>;
  progress: Progress | null;
}

/** What reading the status sets. */
interface StatusSink {
  setError: (v: string | null) => void;
  onCheckedRef: MutableRefObject<(() => void) | undefined>;
  setStatus: (v: Status | null) => void;
  busyRef: MutableRefObject<boolean>;
  setElsewhere: (v: boolean) => void;
  setTargetDir: (v: string | null) => void;
  targetDirRef: MutableRefObject<string | null>;
  setResult: (v: ImportResult | null) => void;
  setResultAt: (v: string | null) => void;
}

/** Shows main's answer: the token, who it belongs to, and an import running or ended elsewhere. */
function applyStatus(res: Awaited<ReturnType<NotionApi['status']>>, verify: boolean, d: StatusSink): void {
  const { setError, onCheckedRef, setStatus, busyRef, setElsewhere, setTargetDir, targetDirRef, setResult, setResultAt } = d;
  if (!res.success || !res.data) {
    setError(res.error ?? 'STATUS_FAILED');
    return;
  }
  setError(null);
  if (verify) {
    rememberVerify(res.data.account);
    onCheckedRef.current?.();
  }
  // Not checked this time: the last answer of this window.
  setStatus(verify || !res.data.token.present ? res.data : { ...res.data, account: lastVerifiedAccount() });
  // An import this screen is running answers for itself (runImport).
  if (!busyRef.current) {
    const { running, lastImport } = res.data;
    setElsewhere(running !== null && running !== undefined);
    if (running) setTargetDir(running.targetDir);
    else if (lastImport) {
      // Never over a folder the person just picked here.
      const picked = targetDirRef.current;
      if (picked === null || picked === lastImport.targetDir) {
        setTargetDir(lastImport.targetDir);
        setResult(lastImport);
        setResultAt(lastImport.at);
      }
    }
  }
}

/** The person's words for a refusal code; an unknown code is said as is. */
function notionErrorText(t: Translate, code: string): string {
  const known: Record<string, string> = {
    EMPTY: t('notion.errEmpty'),
    HAS_WHITESPACE: t('notion.errWhitespace'),
    LOOKS_LIKE_URL: t('notion.errUrl'),
    SEAL_REFUSED: t('notion.errSeal'),
    NO_TOKEN: t('notion.noToken'),
    UNAUTHORIZED: t('notion.accountUnauthorized'),
    IMPORT_RUNNING: t('notion.running'),
    NO_TARGET: t('notion.errNoTarget'),
    TARGET_RELATIVE: t('notion.errNoTarget'),
    TARGET_MISSING: t('notion.errTargetMissing'),
    TARGET_NOT_DIR: t('notion.errTargetMissing'),
    TARGET_FORBIDDEN: t('notion.errTargetForbidden'),
    IMPORT_FAILED: t('notion.errImportFailed'),
  };
  return known[code] ?? code;
}

/** What an import reads and sets. */
interface ImportDeps {
  setBusy: (v: boolean) => void;
  setResult: (v: ImportResult | null) => void;
  setResultAt: (v: string | null) => void;
  setProgress: (v: Progress | null) => void;
  transcripts: boolean;
  aliveRef: MutableRefObject<boolean>;
  setError: (v: string | null) => void;
  errorText: (code: string) => string;
  load: (wanted: boolean, force?: boolean) => Promise<void>;
  onImported: ((targetDir: string) => void) | undefined;
  t: Translate;
}

/** One press, one import into this folder: the receipt, or why not. */
async function importInto(targetDir: string, d: ImportDeps): Promise<void> {
  const { setBusy, setResult, setResultAt, setProgress, transcripts, aliveRef, setError, errorText, load, onImported, t } = d;
  setBusy(true);
  setResult(null);
  setResultAt(null);
  setProgress(null);
  try {
    const res = await withIpcTimeout(
      window.mnemo.notion.import({ targetDir, includeTranscripts: transcripts }),
      IMPORT_TIMEOUT_LABEL,
      NOTION_IMPORT_CEILING_MS,
    );
    if (!aliveRef.current) return;
    if (!res.success || !res.data) {
      const detail = 'detail' in res && typeof res.detail === 'string' ? ` ${res.detail}` : '';
      setError(`${errorText(res.error ?? 'IMPORT_FAILED')}${detail}`);
      if (res.error === 'UNAUTHORIZED') void load(true, true);
    } else {
      setError(null);
      setResult(res.data);
      onImported?.(res.data.targetDir);
    }
  } catch (err) {
    if (!aliveRef.current) return;
    const message = err instanceof Error ? err.message : String(err);
    setError(
      message === `${IMPORT_TIMEOUT_LABEL} timed out`
        ? t('notion.timedOut').replace('{minutes}', String(NOTION_IMPORT_CEILING_MS / 60_000))
        : message,
    );
  } finally {
    if (aliveRef.current) {
      setBusy(false);
      setProgress(null);
    }
  }
}

/** The error line above everything. */
function errorBox(t: Translate, error: string): JSX.Element {
  return (
    <div
      data-testid="notion-error"
      style={{
        ...card,
        background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
        border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
        color: 'var(--accent-danger-text, #ff6b6b)',
        fontSize: '11px',
      }}
    >
      {t('notion.error')} {error}
    </div>
  );
}

/** No token yet: the walk to Notion's token page, the field, the save. */
function tokenWalk(c: { t: Translate; openGuide: () => void; saving: boolean; tokenDraft: string; setTokenDraft: (v: string) => void; saveToken: () => Promise<void> }): JSX.Element {
  const { t, openGuide, saving, tokenDraft, setTokenDraft, saveToken } = c;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {/* 2026-11-14 (connectors-notion-token-prose): the five steps were
          one 11 px paragraph to keep in mind during the trip to the
          browser. Now one line each, the token page's button as step 1
          (style-cartouche §6). No green « done » numbers: this block goes
          away as soon as a token is saved. */}
      <ol
        data-testid="notion-token-steps"
        style={{ margin: 0, paddingLeft: '22px', fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)' }}
      >
        <li style={step}>
          <button type="button" onClick={openGuide}>
            {t('notion.openGuide')}<span aria-hidden> ↗</span>
          </button>
        </li>
        <li style={step}>{t('notion.stepName')}</li>
        <li style={step}>{t('notion.stepApi')}</li>
        <li style={step}>{t('notion.stepCopy')}</li>
        <li style={step}>{t('notion.stepPaste', { save: t('notion.saveToken') })}</li>
      </ol>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('notion.tokenLabel')}
          placeholder={t('notion.tokenPlaceholder')}
          value={tokenDraft}
          onChange={(e) => setTokenDraft(e.target.value)}
          disabled={saving}
          data-testid="notion-token-input"
          style={{ flex: 1, minWidth: '200px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}
        />
        <button type="button" onClick={() => void saveToken()} disabled={saving || !tokenDraft.trim()}>
          {saving ? t('notion.saving') : t('notion.saveToken')}
        </button>
      </div>
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('notion.tokenWarning')}</p>
    </div>
  );
}

/** A token saved: when, who it belongs to (or why not), its seal, and forgetting it. */
function tokenState(c: { t: Translate; lang: string; status: Status; checking: boolean; account: Status['account']; tokenWarning: boolean; forgetToken: () => Promise<void>; working: boolean }): JSX.Element {
  const { t, lang, status, checking, account, tokenWarning, forgetToken, working } = c;
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '4px' }} data-testid="notion-token-state">
      <div style={{ color: 'var(--text-primary)' }}>
        {status.token.savedAt
          ? t('notion.tokenSaved').replace('{date}', new Date(status.token.savedAt).toLocaleDateString(lang))
          : t('notion.tokenSavedNoDate')}
      </div>
      {checking && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('notion.checking')}</div>}
      {!checking && account?.ok === true && (
        <div style={{ fontSize: '11px', color: 'var(--accent-success-text)' }}>
          {account.name ?? account.workspace
            ? t('notion.account').replace('{name}', account.name ?? account.workspace ?? '')
            : t('notion.accountNoName')}
        </div>
      )}
      {!checking && account?.ok === false && (
        <div style={danger}>
          {account.error === 'UNAUTHORIZED'
            ? t('notion.accountUnauthorized')
            : account.error === 'NETWORK' || account.error === 'TIMEOUT'
              ? t('notion.accountNetwork')
              : `${t('notion.accountOther')} ${account.detail}`}
        </div>
      )}
      {tokenWarning && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('notion.tokenShape')}</div>}
      {status.token.seal === 'plaintext' && <div style={danger}>{t('notion.tokenPlain')}</div>}
      <div>
        <button type="button" onClick={() => void forgetToken()} disabled={working}>{t('notion.forgetToken')}</button>
      </div>
    </div>
  );
}

/** The folder, the transcripts box, the import button and its progress. */
function importControls(c: ImportCtx): JSX.Element {
  const { t, chooseFolder, working, targetDir, transcripts, setTranscripts, runImport, progress } = c;
  return (
    <>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={() => void chooseFolder()} disabled={working}>{t('notion.chooseFolder')}</button>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{targetDir ?? t('notion.noFolderYet')}</span>
      </div>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
        <input type="checkbox" checked={transcripts} disabled={working} onChange={(e) => setTranscripts(e.target.checked)} />
        {t('notion.transcripts')}
      </label>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button type="button" onClick={() => void runImport()} disabled={!targetDir || working} data-testid="notion-import-button">
          {working ? t('notion.importing') : t('notion.import')}
        </button>
        {working && progress && (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }} data-testid="notion-progress">
            {progress.phase === 'listing'
              ? t('notion.progressListing')
              : t('notion.progress').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
          </span>
        )}
      </div>
    </>
  );
}

/** The receipt: what was done, and every count of what was not. */
function receiptBox(c: { t: Translate; lang: string; result: ImportResult; resultAt: string | null }): JSX.Element {
  const { t, lang, result, resultAt } = c;
  return (
    <div style={{ ...card, color: 'var(--text-muted)' }} data-testid="notion-result">
      <div style={{ color: 'var(--text-primary)' }}>
        {t('notion.done')
          .replace('{written}', String(result.pagesWritten))
          .replace('{rows}', String(result.rowsWritten))
          .replace('{unchanged}', String(result.pagesUnchanged))
          .replace('{files}', String(result.filesSaved))}
      </div>
      <div style={small}>{result.targetDir}</div>
      {resultAt && (
        <div style={small} data-testid="notion-result-at">
          {t('notion.lastImportAt').replace('{when}', new Date(resultAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }))}
        </div>
      )}
      {result.pagesSeen === 0 && <div style={small}>{t('notion.noneSeen')}</div>}
      {result.searchIncomplete && <div style={danger}>{t('notion.incomplete')}</div>}
      {result.stoppedEarly && <div style={danger}>{t('notion.stoppedEarly')}</div>}
      {result.blocksUnread > 0 && <div style={small}>{t('notion.blocksUnread').replace('{n}', String(result.blocksUnread))}</div>}
      {result.filesKept > 0 && <div style={small}>{t('notion.filesKept').replace('{n}', String(result.filesKept))}</div>}
      {result.filesSkipped.length > 0 && (
        <div style={danger}>{t('notion.filesSkipped').replace('{n}', String(result.filesSkipped.length))}</div>
      )}
      {result.removed.length > 0 && <div style={small}>{t('notion.removed').replace('{n}', String(result.removed.length))}</div>}
      {/* Pages an earlier import wrote and Notion did not list this time:
          kept, named, never deleted. Removing them is the person's call. */}
      {result.notSeen.length > 0 && (
        <details style={small}>
          <summary style={{ cursor: 'pointer' }}>{t('notion.notSeen').replace('{n}', String(result.notSeen.length))}</summary>
          {result.notSeen.map((n) => (
            <div key={n.id} style={{ fontFamily: 'var(--font-mono)' }}>{n.file}</div>
          ))}
        </details>
      )}
      {result.failed.map((f) => (
        <div key={f.id} style={danger}>
          {t('notion.failed').replace('{title}', f.title || f.id)} {f.reason}
        </div>
      ))}
    </div>
  );
}
