// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HfAccountRow — connecting the user's own Hugging Face account (doc 90).
 *
 * The row exists because some weights will not move without a credential that
 * is the user's to give and the user's to take back. Everything about its shape
 * follows from that:
 *
 * 🚨 It says WHY before it asks for anything. A password-shaped field that
 * appears with no explanation is indistinguishable from the phishing pattern it
 * resembles, and this one is asking for a credential to a third-party account.
 * The sentence above it says who keeps the token, what it is used for, and that
 * it can be revoked.
 *
 * 🚨 A read token is asked for by name. Hugging Face will happily issue one with
 * write access to the user's own repos, and nothing here needs that.
 *
 * 🚨 `unreachable` is not a rejection. An offline laptop produces the same blank
 * as a bad token and they mean opposite things, so the third verdict is drawn as
 * itself: saved, untested, try again later.
 *
 * 🚨 The `plaintext` seal is SAID. On a Linux box using the `basic_text`
 * keyring, safeStorage seals with a hardcoded public key. The token is still
 * stored, because it is the user's machine and their call; what is not
 * acceptable is letting them believe it is encrypted when it is not.
 *
 * ⛔ No token is ever read back. The host has no getter, and the field is
 * cleared the moment it is saved: what is on screen after a successful connect
 * is a state, never a secret.
 *
 * @module studio/HfAccountRow
 */
import { useCallback, useState } from 'react';
import { KeyRound, Loader2, ExternalLink, Check, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { HfState } from './localModels';

/** The store's refusals, as sentences. Anything unmapped shows verbatim. */
const SAVE_ERROR_KEY: Record<string, string> = {
  EMPTY: 'imageStudio.hfErrEmpty',
  HAS_WHITESPACE: 'imageStudio.hfErrWhitespace',
  LOOKS_LIKE_URL: 'imageStudio.hfErrUrl',
  SEAL_REFUSED: 'imageStudio.hfErrSeal',
};

export interface HfAccountRowProps {
  hf: HfState;
  /** Re-read the catalogue: connecting changes what the gated rows can do. */
  onChanged: () => void;
}

export default function HfAccountRow({ hf, onChanged }: HfAccountRowProps) {
  const { t } = useI18n();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  const connect = useCallback(async function connectImpl() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await window.mnemo?.hf?.setToken(token);
      if (!res?.success) {
        const code = res?.error ?? 'EMPTY';
        setMessage({ tone: 'bad', text: SAVE_ERROR_KEY[code] ? t(SAVE_ERROR_KEY[code]) : code });
        return;
      }
      // Cleared on success, always: the field's job is done and a token left
      // sitting in a DOM node is a token in a process that renders web content.
      setToken('');
      const d = res.data;
      if (d?.warning === 'UNEXPECTED_PREFIX') {
        setMessage({ tone: 'warn', text: t('imageStudio.hfWarnPrefix') });
      } else if (d?.verdict === 'rejected') {
        setMessage({ tone: 'bad', text: t('imageStudio.hfRejected') });
      } else if (d?.verdict === 'unreachable') {
        // Saved, and honestly untested. Not an error tone: nothing went wrong
        // with what the human did.
        setMessage({ tone: 'warn', text: t('imageStudio.hfUnreachable') });
      } else {
        setMessage({
          tone: 'ok',
          text: d?.account
            ? t('imageStudio.hfConnectedAs').replace('{name}', d.account)
            : t('imageStudio.hfConnected'),
        });
      }
      onChanged();
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [token, t, onChanged]);

  const check = useCallback(async function checkImpl() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await window.mnemo?.hf?.verify();
      const d = res?.data;
      if (!res?.success) {
        setMessage({ tone: 'bad', text: res?.error ?? 'HF_TOKEN_REQUIRED' });
      } else if (d?.verdict === 'rejected') {
        setMessage({ tone: 'bad', text: t('imageStudio.hfRejected') });
      } else if (d?.verdict === 'unreachable') {
        setMessage({ tone: 'warn', text: t('imageStudio.hfUnreachable') });
      } else {
        setMessage({
          tone: 'ok',
          text: d?.account
            ? t('imageStudio.hfConnectedAs').replace('{name}', d.account)
            : t('imageStudio.hfConnected'),
        });
      }
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [t]);

  const disconnect = useCallback(async function disconnectImpl() {
    setBusy(true);
    setMessage(null);
    try {
      await window.mnemo?.hf?.clearToken();
      onChanged();
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [onChanged]);

  /** Opens the token page in the user's own browser, where their session is. */
  const openTokenPage = useCallback(() => {
    try {
      void window.mnemo?.openExternal?.(hf.tokenUrl);
    } catch (err) {
      // A link that will not open is worth a line: the field below it is
      // useless to someone who cannot reach the page that fills it.
      console.error('[STUDIO] could not open the Hugging Face token page:', err);
      setMessage({ tone: 'bad', text: hf.tokenUrl });
    }
  }, [hf.tokenUrl]);

  const toneColor = (tone: 'ok' | 'warn' | 'bad'): string => {
    if (tone === 'ok') return 'var(--accent-success-text)';
    if (tone === 'bad') return 'var(--accent-danger-text, #ef4444)';
    return 'var(--text-secondary)';
  };

  return (
    <div style={boxStyle} data-testid="hf-account-row">
      <div style={headerStyle}>
        <KeyRound size={12} />
        <span style={{ flex: 1 }}>{t('imageStudio.hfTitle')}</span>
        {hf.present && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--accent-success-text)', textTransform: 'none', letterSpacing: 0 }}>
            <Check size={11} /> {t('imageStudio.hfConnected')}
          </span>
        )}
      </div>

      {/* Said whether or not anyone is connected: it is the justification for
          the field existing at all, and it does not stop being true after. */}
      <p style={proseStyle}>{t('imageStudio.hfWhy')}</p>

      {/* 🚨 The one line that must never be omitted on an affected machine. It
          is drawn ONLY for 'plaintext': 'unknown' means we did not read the
          backend, and printing a warning for it accuses a machine nobody
          measured. */}
      {hf.seal === 'plaintext' && (
        <p style={{ ...proseStyle, color: 'var(--accent-danger-text, #ef4444)', display: 'flex', gap: 5 }}>
          <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t('imageStudio.hfSealPlaintext')}</span>
        </p>
      )}

      {hf.present
        ? (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button onClick={() => void check()} disabled={busy} style={btnStyle}>
              {busy ? <Loader2 size={11} className="mnemo-spin" /> : null}
              {busy ? t('imageStudio.hfChecking') : t('imageStudio.hfCheck')}
            </button>
            <button onClick={() => void disconnect()} disabled={busy} style={btnStyle}>
              {t('imageStudio.hfDisconnect')}
            </button>
          </div>
        )
        : (
          <>
            <p style={{ ...proseStyle, color: 'var(--text-secondary)' }}>{t('imageStudio.hfReadOnly')}</p>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* 🪤 A button through `openExternal`, never an <a target="_blank">.
                  The shell's will-navigate guard is what keeps a renderer from
                  navigating itself somewhere, and a raw anchor is the one shape
                  that tries to. This opens the user's real browser, which is
                  also where their Hugging Face session already lives. */}
              <button onClick={() => openTokenPage()} style={linkStyle}>
                <ExternalLink size={11} /> {t('imageStudio.hfGetToken')}
              </button>
              <input
                type="password"
                value={token}
                onChange={e => setToken(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && token.trim() && !busy) void connect(); }}
                placeholder={t('imageStudio.hfPlaceholder')}
                aria-label={t('imageStudio.hfTitle')}
                autoComplete="off"
                spellCheck={false}
                style={inputStyle}
              />
              <button onClick={() => void connect()} disabled={busy || !token.trim()} style={btnStyle}>
                {busy ? <Loader2 size={11} className="mnemo-spin" /> : null}
                {busy ? t('imageStudio.hfChecking') : t('imageStudio.hfConnect')}
              </button>
            </div>
          </>
        )}

      {message && (
        <p style={{ ...proseStyle, color: toneColor(message.tone) }} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}

const boxStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0,
  padding: '8px 10px', borderRadius: 8,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
  fontSize: 10.5, letterSpacing: '0.06em', textTransform: 'uppercase',
  color: 'var(--text-secondary)',
};

const proseStyle: React.CSSProperties = {
  margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--text-muted)',
};

const inputStyle: React.CSSProperties = {
  // 🪤 It SHRINKS. A fixed-width field pushes the button out of a narrow studio
  // panel instead of getting smaller (the width lesson of the shell chrome).
  flex: '1 1 140px', minWidth: 0,
  padding: '4px 8px', borderRadius: 6, fontSize: 11.5,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
  padding: '4px 10px', borderRadius: 6, fontSize: 11.5, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

const linkStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
  padding: 0, font: 'inherit', fontSize: 11.5, cursor: 'pointer',
  background: 'transparent', border: 'none',
  color: 'var(--text-accent, var(--text-primary))',
  textDecoration: 'underline',
};
