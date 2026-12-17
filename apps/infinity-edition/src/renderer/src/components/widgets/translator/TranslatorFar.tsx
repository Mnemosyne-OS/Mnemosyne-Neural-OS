// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranslatorFar — the Translator window read from across the board, and the
 * quick translation it opens (doc 214 §8, doc 59 §6).
 *
 * Drawn by the HOST over the cartridge's frame (the HermesFar pattern): the
 * iframe keeps running underneath. Far away the window is scaled down, so a
 * text field inside it would be a few pixels tall; like the Agenda's quick add,
 * the field is brought OUT: a press opens a panel portalled to the body, at
 * screen size however far the board is.
 *
 * Languages and engine come from the cartridge's durable state (doc 73), read
 * each time the far view appears, so near and far agree (D10). The engine is
 * shown, never chosen here: a local model not loaded is loaded by the
 * translation itself (no ritual at a distance).
 *
 * Internal window → the app's theme (skill style-cartouche §0).
 *
 * @module widgets/translator/TranslatorFar
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { copyToClipboard } from '../../../utils/clipboard';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';
import {
  FAR_LANGUAGES, FAR_MAX_CHARS, TRANSLATOR_PLUGIN_ID, cleanFarTranslation, detectFarLang, farInferRequest, farPrefsFrom, farTarget,
  type FarPrefs,
} from './translatorFarModel';

/**
 * A quick translation may cold-load a local model: minutes, never forever
 * (rule 9). The cartridge's own ceiling (12 min, above the host's ~10 min load
 * cap): a shorter one said « failed » while the model was still loading in main.
 */
const FAR_INFER_TIMEOUT_MS = 720_000;

export interface TranslatorFarProps {
  /** The interface language (defaults "my languages" when the cartridge never set them). */
  lang: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Brings the camera to the window (the full Translator). */
  onOpen: () => void;
}

type PrefsState = { status: 'loading' } | { status: 'ready'; prefs: FarPrefs; unreadable: boolean };

function langName(code: string, ui: string): string {
  try {
    const n = new Intl.DisplayNames([ui], { type: 'language' }).of(code);
    if (n && n !== code) return n.charAt(0).toUpperCase() + n.slice(1);
  } catch (err) {
    console.warn('[translator-far] Intl.DisplayNames unavailable:', err);
  }
  return code.toUpperCase();
}

const rootStyle: CSSProperties = {
  width: '100%', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
  justifyContent: 'center', gap: 18, padding: 28, background: 'var(--bg-panel)', color: 'var(--text-primary)',
  overflow: 'hidden', cursor: 'pointer',
};

export default function TranslatorFar({ lang, t, onOpen }: TranslatorFarProps) {
  const [state, setState] = useState<PrefsState>({ status: 'loading' });
  const [panel, setPanel] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [last, setLast] = useState<{ text: string; target: string } | null>(null);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.cartridgeState.get({ cartridgeId: TRANSLATOR_PLUGIN_ID }), 'cartridgeState:get')
      .then((res: { success?: boolean; data?: { state?: unknown } }) => {
        if (!alive) return;
        const ok = res?.success === true;
        if (!ok) console.warn('[translator-far] cartridge state unreadable:', res);
        setState({ status: 'ready', prefs: farPrefsFrom(ok ? res.data?.state : null, lang), unreadable: !ok });
      })
      .catch((err: unknown) => {
        console.warn('[translator-far] cartridge state unreadable:', err);
        if (alive) setState({ status: 'ready', prefs: farPrefsFrom(null, lang), unreadable: true });
      });
    return () => {
      alive = false;
    };
  }, [lang]);

  const prefs = state.status === 'ready' ? state.prefs : null;
  const current = target ?? prefs?.pair[1] ?? null;

  return (
    <div
      style={rootStyle}
      data-testid="translator-far"
      role="button"
      tabIndex={0}
      aria-label={t('translatorFar.openQuick')}
      onClick={() => prefs && setPanel(true)}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && prefs) { e.preventDefault(); setPanel(true); } }}
    >
      <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-0.01em' }}>{t('translatorFar.title')}</div>
      {state.status === 'loading' ? (
        <div style={{ fontSize: 22, color: 'var(--text-muted)' }}>{t('translatorFar.loading')}</div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {[...state.prefs.mine, ...(current && !state.prefs.mine.includes(current) ? [current] : [])].map((code) => (
              <span
                key={code}
                style={{
                  fontSize: 30, fontWeight: 600, padding: '6px 16px', borderRadius: 12,
                  border: '1px solid var(--border-subtle)',
                  background: code === current ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'transparent',
                  color: code === current ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
                }}
              >
                {code.toUpperCase()}
              </span>
            ))}
          </div>
          {last ? (
            <div style={{ fontSize: 26, lineHeight: 1.35, color: 'var(--text-primary)', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {last.text}
            </div>
          ) : (
            <div style={{ fontSize: 24, color: 'var(--text-muted)' }}>{t('translatorFar.hint')}</div>
          )}
          <div style={{ fontSize: 18, color: 'var(--text-muted)' }}>
            {state.prefs.engineLabel || t('translatorFar.engineAuto')}
            {state.unreadable ? ` · ${t('translatorFar.prefsUnreadable')}` : ''}
          </div>
        </>
      )}
      {panel && prefs && (
        <QuickPanel
          prefs={prefs}
          lang={lang}
          t={t}
          target={current ?? prefs.pair[1]}
          onTarget={setTarget}
          onResult={(text, tg) => setLast({ text, target: tg })}
          onClose={() => setPanel(false)}
          onOpen={() => { setPanel(false); onOpen(); }}
        />
      )}
    </div>
  );
}

interface QuickPanelProps {
  prefs: FarPrefs;
  lang: string;
  t: TranslatorFarProps['t'];
  target: string;
  onTarget: (code: string) => void;
  onResult: (text: string, target: string) => void;
  onClose: () => void;
  onOpen: () => void;
}

/** The quick translation, at screen size: chips, a field, the result. */
function QuickPanel({ prefs, lang, t, target, onTarget, onResult, onClose, onOpen }: QuickPanelProps) {
  const [text, setText] = useState('');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last translation was refused for want of Mnemosyne credit: the packs show under its line. */
  const [creditRefused, setCreditRefused] = useState<CreditRefusal | null>(null);
  const [copied, setCopied] = useState(false);
  const [pinned, setPinned] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // Re-armed on every mount: StrictMode mounts, unmounts and mounts again in
  // development, and a guard only ever cleared would drop every answer.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useDismissOnOutside(true, onClose, [panelRef]);

  // The target follows the text (my languages), until a language is picked by
  // hand, before or after typing. Clearing the field gives the choice back.
  const detected = detectFarLang(text);
  const hadText = useRef(false);
  useEffect(function releasePinOnClear() {
    if (!text.trim()) {
      if (hadText.current) setPinned(false);
      hadText.current = false;
      return;
    }
    hadText.current = true;
    if (pinned && detected !== target) return;
    const next = farTarget(prefs, detected, target);
    if (next !== target) onTarget(next);
  }, [text, detected, pinned, prefs, target, onTarget]);

  const translate = useCallback(async function translateImpl() {
    const src = text.trim();
    if (!src || busy) return;
    if (src.length > FAR_MAX_CHARS) {
      setError(t('translatorFar.tooLong', { max: FAR_MAX_CHARS }));
      setCreditRefused(null);
      return;
    }
    setBusy(true);
    setError(null);
    setCreditRefused(null);
    setOut('');
    try {
      const res = await withIpcTimeout(
        window.mnemo.model.infer(farInferRequest(src, detected, target, prefs)) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string }>,
        'model:infer',
        FAR_INFER_TIMEOUT_MS,
      );
      if (!alive.current) return;
      if (res?.success === false) {
        // Read from the RAW code before the failure becomes a sentence.
        setCreditRefused(creditRefusalOf(res.errorCode));
        throw new Error(res.error || t('translatorFar.failedShort'));
      }
      const result = cleanFarTranslation(res?.text ?? '');
      setOut(result);
      if (result) onResult(result, target);
    } catch (err) {
      console.warn('[translator-far] translation failed:', err);
      if (alive.current) setError(t('translatorFar.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [text, busy, detected, target, prefs, t, onResult]);

  const copy = async () => {
    if (await copyToClipboard(out)) {
      setCopied(true);
      setTimeout(() => { if (alive.current) setCopied(false); }, 1400);
    }
  };

  const btn = (accent: boolean): CSSProperties => ({
    padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
    border: accent ? '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)' : '1px solid var(--border-subtle)',
    background: accent ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)' : 'transparent',
    color: accent ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
  });

  return createPortal(
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      // A portal still bubbles through the React tree: without these, a click on
      // the backdrop reopened the panel and a space typed in the field reached
      // the far view's own key handler (which takes Space as « open »).
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t('translatorFar.title')}
        data-testid="translator-far-panel"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        style={{
          width: 'min(560px, 92vw)', maxHeight: '86vh', overflow: 'auto', boxSizing: 'border-box',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 12,
          padding: 16, display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text-primary)',
          boxShadow: '0 18px 48px rgba(0,0,0,0.45)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, marginRight: 6 }}>{t('translatorFar.into')}</span>
          {[...prefs.mine, ...(prefs.mine.includes(target) ? [] : [target])].map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={code === target}
              title={langName(code, lang)}
              onClick={() => { onTarget(code); setPinned(true); }}
              style={{ ...btn(code === target), padding: '4px 10px', fontWeight: 600 }}
            >
              {code.toUpperCase()}
            </button>
          ))}
          {/* Any language, not only mine: the chips are shortcuts, never a limit. */}
          <select
            value=""
            onChange={(e) => { if (e.target.value) { onTarget(e.target.value); setPinned(true); } }}
            aria-label={t('translatorFar.other')}
            title={t('translatorFar.other')}
            style={{
              padding: '4px 8px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-secondary)',
            }}
          >
            <option value="">{t('translatorFar.otherShort')}</option>
            {FAR_LANGUAGES.filter((c) => !prefs.mine.includes(c))
              .map((c) => ({ c, name: langName(c, lang) }))
              .sort((a, b) => a.name.localeCompare(b.name, lang))
              .map(({ c, name }) => <option key={c} value={c}>{name}</option>)}
          </select>
          <span style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--text-muted)' }}>
            {detected ? t('translatorFar.detected', { lang: langName(detected, lang) }) : ''}
          </span>
        </div>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void translate(); } }}
          placeholder={t('translatorFar.placeholder')}
          aria-label={t('translatorFar.placeholder')}
          rows={4}
          style={{
            resize: 'vertical', minHeight: 90, padding: 10, borderRadius: 8, fontSize: 15, lineHeight: 1.5,
            border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)',
            fontFamily: 'inherit', outline: 'none',
          }}
        />
        <div
          aria-live="polite"
          style={{
            minHeight: 60, padding: 10, borderRadius: 8, fontSize: 15, lineHeight: 1.5, whiteSpace: 'pre-wrap',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', userSelect: 'text',
            color: error ? 'var(--accent-danger-text)' : out ? 'var(--text-primary)' : 'var(--text-muted)',
          }}
        >
          {error ?? (busy ? t('translatorFar.translating') : out || t('translatorFar.resultHint'))}
        </div>
        <CreditPacksWhen when={[error, creditRefused]} testId="translator-far-credit-packs" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', flex: 1, minWidth: 0 }}>
            {prefs.engineLabel || t('translatorFar.engineAuto')}
          </span>
          <button type="button" style={btn(false)} onClick={onOpen}>{t('translatorFar.open')}</button>
          <button type="button" style={btn(false)} onClick={() => void copy()} disabled={!out}>
            {copied ? t('translatorFar.copied') : t('translatorFar.copy')}
          </button>
          <button type="button" style={{ ...btn(true), opacity: busy || !text.trim() ? 0.55 : 1 }} onClick={() => void translate()} disabled={busy || !text.trim()}>
            {busy ? t('translatorFar.translating') : t('translatorFar.translate')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
