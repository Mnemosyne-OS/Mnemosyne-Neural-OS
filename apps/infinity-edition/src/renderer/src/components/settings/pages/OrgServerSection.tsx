// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrgServerSection — Settings › Organisation server: this workstation connected to
 * its organisation's headless server, and a search in its spaces (doc 271 §5).
 *
 * The address and the personal token are typed here and nowhere else. The token
 * goes to main once, is sealed there, and never comes back: this screen shows
 * the account the server recognised, not the token.
 *
 * Three states, never skipped (rule 11): loading, an error said with the
 * server's own code turned into words, the data.
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsCard } from '../SettingsCard';
import { panelBtn, panelField } from '../panelStyles';
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';

/** Codes that have their own sentence; anything else says the generic one. */
const KNOWN_ERRORS = new Set([
  'UNAUTHORIZED', 'VAULT_FORBIDDEN', 'INGEST_FORBIDDEN', 'VAULT_PROTECTED', 'TOO_MANY_REQUESTS',
  'MODEL_FAILED', 'EMPTY_ANSWER', 'NO_MODEL', 'UNREACHABLE', 'TIMEOUT', 'BAD_URL', 'BAD_TOKEN', 'NO_SOURCES',
  'UNKNOWN_SPACE', 'REDIRECT_REFUSED', 'NOT_CONNECTED', 'BAD_REQUEST',
]);

/** Failures of this workstation, not refusals of the server: said as such (cold review 2026-11-30). */
const LOCAL_ERRORS = new Set(['INTERNAL', 'PASSPHRASE_REQUIRED', 'OS_KEYSTORE_UNAVAILABLE', 'WRONG_PASSPHRASE', 'CORRUPT']);

const ROLES = new Set(['member', 'client-admin', 'msp-admin']);

const field: CSSProperties = { ...panelField, height: 32, boxSizing: 'border-box', minWidth: 0 };
const btn: CSSProperties = { ...panelBtn, height: 32, boxSizing: 'border-box' };
const primary: CSSProperties = {
  ...btn, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)',
};
const row: CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };
const muted: CSSProperties = { fontSize: 12, color: 'var(--text-muted)' };
const errorBox: CSSProperties = {
  padding: '8px 12px', borderRadius: 8, fontSize: 12,
  background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)', color: 'var(--accent-danger-text)',
};
const chip: CSSProperties = {
  fontSize: 11, padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

type Failure = { error: string; message: string; retryAfterSec: number | null };

export default function OrgServerSection(): JSX.Element {
  const { t } = useI18n();
  const [status, setStatus] = useState<OrgServerStatusView | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<'connect' | 'refresh' | 'disconnect' | 'search' | 'ask' | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [space, setSpace] = useState('');
  const [text, setText] = useState('');
  const [passages, setPassages] = useState<OrgServerSourceView[] | null>(null);
  const [answer, setAnswer] = useState<{ answer: string; model: string | null; sources: OrgServerSourceView[] } | null>(null);

  const say = useCallback((f: Failure): string => sayFailure(t, f), [t]);

  const apply = useCallback((res: OrgServerResult<OrgServerStatusView>): void => {
    applyStatus(res, space, { setStatus, setFailure, setSpace });
  }, [space]);

  useEffect(() => {
    let alive = true;
    window.mnemo.orgServer.status().then((res) => {
      if (!alive) return;
      readFirst(res, { setStatus, setFailure, setSpace });
    }).catch((err: unknown) => {
      if (alive) setFailure({ error: 'INTERNAL', message: String(err), retryAfterSec: null });
    });
    return () => { alive = false; };
  }, []);

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<void>): Promise<void> => {
    setBusy(what);
    try { await fn(); } catch (err) {
      setFailure({ error: 'INTERNAL', message: String(err), retryAfterSec: null });
    } finally { setBusy(null); }
  };

  const connect = () => run('connect', async () => {
    const res = await window.mnemo.orgServer.connect({ url, token });
    // The token leaves the screen's state whatever the answer: it lives in main now, or nowhere.
    setToken('');
    apply(res);
  });
  const refresh = () => run('refresh', async () => apply(await window.mnemo.orgServer.status({ refresh: true })));
  const disconnect = () => run('disconnect', async () => {
    apply(await window.mnemo.orgServer.disconnect());
    setPassages(null); setAnswer(null);
  });
  const search = () => run('search', async () => {
    setAnswer(null);
    const res = await window.mnemo.orgServer.query({ space, text, limit: 8 });
    if (res.success) { setPassages(res.data); setFailure(null); } else { setPassages(null); setFailure(res); }
  });
  const ask = () => run('ask', async () => {
    setPassages(null);
    const res = await window.mnemo.orgServer.ask({ space, question: text, topK: 8 });
    if (res.success) { setAnswer(res.data); setFailure(null); } else { setAnswer(null); setFailure(res); }
  });

  if (!status && !failure) {
    return <p style={muted} data-testid="org-server-loading">{t('orgServer.loading')}</p>;
  }

  const { connected, needsToken, role, stateNote } = derive(t, status);
  const view: OrgView = {
    t, status, failure, busy, url, setUrl, token, setToken, space, setSpace, text, setText, passages, answer, say, connect, refresh,
    disconnect, search, ask, connected, needsToken, role, stateNote,
  };

  return (
    <>
      {connectionCard(view)}

      {connected && status && status.spaces.length > 0 && searchCard(view, status)}
    </>
  );
}

/** The passages the server returned: file name, then the excerpt. */
function Passages({ list }: { list: OrgServerSourceView[] }): JSX.Element {
  return (
    <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="org-server-passages">
      {list.map((p, i) => (
        <li key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {p.file && <strong style={{ color: 'var(--text-primary)' }}>{p.file} </strong>}
          {p.excerpt}
        </li>
      ))}
    </ol>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Busy = 'connect' | 'refresh' | 'disconnect' | 'search' | 'ask' | null;

/** The setters a status read writes. */
interface StatusSetters {
  setStatus: (v: OrgServerStatusView) => void;
  setFailure: (v: Failure | null) => void;
  setSpace: (v: string) => void;
}

/** Everything the cards read. */
interface OrgView {
  t: Translate;
  status: OrgServerStatusView | null;
  failure: Failure | null;
  busy: Busy;
  url: string;
  setUrl: (v: string) => void;
  token: string;
  setToken: (v: string) => void;
  space: string;
  setSpace: (v: string) => void;
  text: string;
  setText: (v: string) => void;
  passages: OrgServerSourceView[] | null;
  answer: { answer: string; model: string | null; sources: OrgServerSourceView[] } | null;
  say: (f: Failure) => string;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
  disconnect: () => Promise<void>;
  search: () => Promise<void>;
  ask: () => Promise<void>;
  connected: boolean;
  needsToken: boolean;
  role: string;
  stateNote: string | null;
}

/** A failure in words: its own sentence, a local one, or the generic one. */
function sayFailure(t: Translate, f: Failure): string {
  const key = KNOWN_ERRORS.has(f.error) ? f.error : LOCAL_ERRORS.has(f.error) ? 'local' : 'generic';
  return t(`orgServer.error.${key}`, { sec: f.retryAfterSec ?? 60 });
}

/** One status the server answered: shown, the space kept or moved, the chat told. */
function applyStatus(res: OrgServerResult<OrgServerStatusView>, space: string, s: StatusSetters): void {
  const { setStatus, setFailure, setSpace } = s;
  if (res.success) {
    setStatus(res.data);
    setFailure(null);
    // A space no longer listed leaves the search box with the list (cold review 2026-11-30).
    if (!res.data.spaces.some((sp) => sp.name === space)) setSpace(res.data.spaces[0]?.name ?? '');
    // The chat's scope picker lists the server spaces: it re-reads them.
    emitVaultTreeChanged({ reason: 'orgServer' });
  } else {
    setFailure(res);
  }
}

/** The first read: the status and its first space, or the failure. */
function readFirst(res: OrgServerResult<OrgServerStatusView>, s: StatusSetters): void {
  const { setStatus, setFailure, setSpace } = s;
  if (res.success) {
    setStatus(res.data);
    if (res.data.spaces[0]) setSpace(res.data.spaces[0].name);
  } else setFailure(res);
}

/** Connected or not, whether the token form comes back, the role, the state said. */
function derive(t: Translate, status: OrgServerStatusView | null) {
  const connected = status?.tokenSet === true;
  // A refused token or an unreadable sealed file: the form comes back, so the new
  // token can be pasted where the message says to paste it (cold review 2026-11-30).
  const needsToken = !connected || status?.state === 'refused' || status?.state === 'unreadable';
  const role = status?.account?.role ?? '';
  const stateNote = status && status.state !== 'connected' && status.state !== 'not-configured'
    ? t(`orgServer.state.${status.state}`) : null;
  return { connected, needsToken, role, stateNote };
}

/** The connection card: the failure, the state, the token form, the account and its spaces. */
function connectionCard(view: OrgView): JSX.Element {
  const { t, status, failure, say, connected, needsToken, stateNote } = view;
  return (
    <SettingsCard
      wide
      title={t('orgServer.connection')}
      aside={connected ? <span style={chip} data-testid="org-server-origin">{status?.origin}</span> : undefined}
    >
      {failure && <div style={errorBox} role="alert" data-testid="org-server-error">{say(failure)}</div>}
      {stateNote && <div style={muted} data-testid="org-server-state">{stateNote}</div>}

      {needsToken && tokenForm(view)}

      {connected && connectedBlock(view)}
    </SettingsCard>
  );
}

/** The address and the token, typed here and nowhere else. */
function tokenForm(view: OrgView): JSX.Element {
  const { t, busy, url, setUrl, token, setToken, connect } = view;
  return (
    <div style={row}>
      <input
        style={{ ...field, flex: '2 1 260px' }} value={url} onChange={(e) => setUrl(e.target.value)}
        placeholder="https://mnemo.example.eu" aria-label={t('orgServer.url')} spellCheck={false}
      />
      <input
        style={{ ...field, flex: '1 1 200px' }} type="password" value={token} onChange={(e) => setToken(e.target.value)}
        placeholder={t('orgServer.token')} aria-label={t('orgServer.token')} autoComplete="off" spellCheck={false}
      />
      <button type="button" style={primary} disabled={busy !== null || !url.trim() || !token.trim()} onClick={() => void connect()}>
        {busy === 'connect' ? t('orgServer.connecting') : t('orgServer.connect')}
      </button>
    </div>
  );
}

/** The account the server recognised, and the spaces it opens. */
function connectedBlock(view: OrgView): JSX.Element {
  const { t, status, busy, refresh, disconnect, role } = view;
  return (
    <>
      <div style={row}>
        {status?.account && (
          <span style={{ fontSize: 13, color: 'var(--text-primary)' }} data-testid="org-server-account">
            {t('orgServer.connectedAs', {
              id: status.account.id,
              role: ROLES.has(role) ? t(`orgServer.role.${role}`) : role,
            })}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" style={btn} disabled={busy !== null} onClick={() => void refresh()}>{t('orgServer.refresh')}</button>
        <button type="button" style={btn} disabled={busy !== null} onClick={() => void disconnect()}>{t('orgServer.disconnect')}</button>
      </div>
      {status && status.spaces.length === 0 && status.account && <div style={muted}>{t('orgServer.noSpaces')}</div>}
      {status && status.spaces.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="org-server-spaces">
          {status.spaces.map((s) => (
            <li key={s.name} style={{ ...row, minHeight: 36 }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{s.label}</span>
              <code style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.name}</code>
              <span style={chip}>{s.writable ? t('orgServer.writable') : t('orgServer.readOnly')}</span>
              {s.protection === 'MAXIMUM' && <span style={{ ...chip, color: 'var(--accent-warning-text)' }}>{t('orgServer.protected')}</span>}
              {typeof s.chronicles === 'number' && <span style={muted}>{t('orgServer.passages', { n: s.chronicles })}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A search or a question in one space, and what came back. */
function searchCard(view: OrgView, status: OrgServerStatusView): JSX.Element {
  const { t, busy, space, setSpace, text, setText, passages, answer, search, ask } = view;
  return (
    <SettingsCard wide title={t('orgServer.searchTitle')}>
      <div style={row}>
        <select style={{ ...field, flex: '0 1 220px' }} value={space} onChange={(e) => setSpace(e.target.value)} aria-label={t('orgServer.space')}>
          {status.spaces.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
        </select>
        <input
          style={{ ...field, flex: '1 1 260px' }} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={t('orgServer.searchPlaceholder')} aria-label={t('orgServer.searchPlaceholder')}
          onKeyDown={(e) => { if (e.key === 'Enter' && text.trim() && busy === null) void search(); }}
        />
        <button type="button" style={btn} disabled={busy !== null || !text.trim() || !space} onClick={() => void search()}>
          {busy === 'search' ? t('orgServer.searching') : t('orgServer.search')}
        </button>
        <button type="button" style={primary} disabled={busy !== null || !text.trim() || !space} onClick={() => void ask()}>
          {busy === 'ask' ? t('orgServer.asking') : t('orgServer.ask')}
        </button>
      </div>

      {answer && (
        <div data-testid="org-server-answer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={muted}>{t('orgServer.answerBy', { model: answer.model ?? '?' })}</div>
          <div style={{ fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{answer.answer}</div>
          <Passages list={answer.sources} />
        </div>
      )}
      {passages && (passages.length === 0
        ? <div style={muted}>{t('orgServer.noResult')}</div>
        : <Passages list={passages} />)}
    </SettingsCard>
  );
}
