// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settings/api/CloudModelPicker.tsx — what happens inside one expanded provider.
 *
 * The three controls that appear under a provider once it is open: the inline
 * API-key field, the model list, and the per-provider rate override.
 *
 * They sit apart from the accordion because the accordion's job is WHICH
 * provider is open and theirs is what is inside one. Together they were two
 * thirds of a 901-line file whose name promised only the outer control.
 *
 * @module settings/api/CloudModelPicker
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { CLOUD_PROVIDERS } from './models.catalog';
import { inputStyle } from './shared.styles';
import { GlyphEye } from '../../ui/Glyphs';

// ── Inline key input ──────────────────────────────────────────────────────────
export function InlineKeyInput({
  modelValue, providerLabel, prefix,
  value, onChange, hasStoredKey = false,
}: {
  modelValue: string; providerLabel: string; prefix: string;
  value: string; onChange: (v: string) => void;
  /** True when an encrypted key is already stored for this provider (masked state). */
  hasStoredKey?: boolean;
}) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const isJson = CLOUD_PROVIDERS[modelValue]?.isJson;
  // A stored key is never sent back to the renderer — show a masked placeholder so
  // the user knows it's saved and can leave the field blank to keep it.
  const savedAndUntouched = hasStoredKey && !value;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      style={{ overflow: 'hidden' }}
    >
      <div style={{
        margin: '4px 0 2px',
        padding: '10px 12px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-focus)',
        borderRadius: '8px',
        display: 'flex', flexDirection: 'column', gap: '7px',
      }}>
        {/* INT-17, 2026-11-14: read as written (no forced capitals, 11px), and in
            the shell's language: « API Key » was English on every screen. */}
        <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          {providerLabel} · {isJson ? t('api.col03.serviceAccountJson') : t('api.apiKey')}
        </label>
        <div style={{ position: 'relative' }}>
          <input
            type={show ? 'text' : 'password'}
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder={savedAndUntouched ? '••••••••••••••••' : (isJson ? '/path/to/credentials.json' : (prefix ? `${prefix}…` : '••••••••••••••••'))}
            style={{ ...inputStyle, width: '100%', paddingRight: '34px', fontSize: '12px' }}
          />
          <button
            onClick={() => setShow(s => !s)}
            tabIndex={-1}
            aria-label={show ? t('api.col02.key_hide') : t('api.col02.key_show')}
            style={{
              position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)', lineHeight: 1, display: 'inline-flex',
            }}
          >
            <GlyphEye open={!show} size={12} />
          </button>
        </div>
        <p style={{ fontSize: '11px', color: savedAndUntouched ? 'var(--accent-success-text)' : 'var(--text-muted)', margin: 0 }}>
          {savedAndUntouched ? t('api.col02.key_saved') : t('api.col02.key_encrypted_hint')}
        </p>
      </div>
    </motion.div>
  );
}

// ── Model picker ──────────────────────────────────────────────────────────────
/**
 * Pre-release ids, by the naming convention every provider happens to share. Used
 * only to ORDER the list, never to hide a row: deciding what counts as a "real"
 * model is the mistake this whole picker replaces. Sorting is a preference,
 * omission would be a claim.
 */
const PRERELEASE = /preview|experimental|-exp\b|nightly|alpha|beta|-rc\d/i;

/**
 * Which model, not just which provider.
 *
 * The catalogue used to hardcode one model per provider, which is backwards for
 * anyone who knows what they want — and it rotted: the picker offered "Claude 3.7
 * Sonnet" months after that model was retired, with nothing to notice.
 *
 * The provider's own list is the entries. Nothing about which models exist is
 * written down here, because that is the thing that changes weekly — the hardcoded
 * row is now only a default, and everything else comes from the provider.
 *
 * Choosing is the normal action, so the LIST is the control. A text field led here
 * once, and a field labelled "model id" asks to be typed into — which is the wrong
 * instruction for something you should be picking. Typing an id by hand is real but
 * rare (a fine-tune, a snapshot released this morning), so it lives behind a
 * disclosure instead of standing in the way.
 *
 * Loaded automatically once a key is SAVED for this provider — that is the moment
 * the user has said "I use this one", and the main-side cache makes repeats free. A
 * key still being typed is not probed on its own: half a key would just produce an
 * authentication error on every keystroke.
 */
export function CloudModelPicker({
  provider, value, onChange, apiKey, hasStoredKey, defaultLabel, isActiveProvider = true,
}: {
  provider: string;
  value: string;
  onChange: (v: string) => void;
  /** A key typed but not yet saved — probed instead of the stored one. */
  apiKey: string;
  hasStoredKey: boolean;
  /** Human name of the card's default, so removing the canned row loses nothing. */
  defaultLabel?: string;
  /**
   * Whether this provider is the one answering. 2026-11-14, INT-04: the list of
   * a provider nobody uses painted its default row as chosen, so it read as
   * already picked, and the person saved without ever choosing the provider.
   * A row is drawn chosen only on the provider in use.
   */
  isActiveProvider?: boolean;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [models, setModels] = useState<{ id: string; label?: string }[]>([]);
  const [errorCode, setErrorCode] = useState<string>('');
  /** The provider's or the runtime's own words — a code alone is not diagnosable. */
  const [errorDetail, setErrorDetail] = useState<string>('');
  /** Narrows the list. Separate from the chosen id: filtering is not choosing. */
  const [query, setQuery] = useState('');
  /** The hand-typed escape hatch, folded away until asked for. */
  const [manual, setManual] = useState(false);
  const alive = useRef(true);

  const canProbe = Boolean(apiKey.trim() || hasStoredKey);

  const runLoad = useCallback(
    (prov: string, key?: string) => loadCloudModels(prov, key, alive, { setErrorCode, setErrorDetail, setPhase, setModels }),
    [],
  );

  useEffect(() => {
    alive.current = true;
    // Stored key only — see the note above about probing a half-typed one.
    if (hasStoredKey) void runLoad(provider, undefined);
    return () => { alive.current = false; };
  }, [provider, hasStoredKey, runLoad]);

  // The auto-load ran against the SAVED key. The moment the user starts typing a new
  // one, that verdict is about a key they are replacing — leaving "key refused" on
  // screen makes the panel look broken for a key it has never tried.
  useEffect(() => {
    if (!apiKey) return;
    setPhase(p => (p === 'error' ? 'idle' : p));
    setErrorDetail('');
  }, [apiKey]);

  const ERRORS: Record<string, string> = {
    UNSUPPORTED: t('api.col02.model_unsupported'),
    NO_KEY:      t('api.col02.model_err_nokey'),
    AUTH:        t('api.col02.model_err_auth'),
    HTTP:        t('api.col02.model_err_http'),
    NETWORK:     t('api.col02.model_err_network'),
    UNAVAILABLE: t('api.col02.model_err_unavailable'),
  };

  const q = query.trim().toLowerCase();
  const visible = visibleModels(models, q);

  const chosen = value.trim();
  // A hand-typed id the provider did not list. Legitimate — a fine-tune or an id
  // released this morning — but a typo looks identical until the first call fails,
  // so it is said rather than left to be discovered.
  const unlisted = phase === 'ready' && chosen.length > 0 && !models.some(m => m.id === chosen);
  /** The default row is the one in use: no model forced, on the provider that answers. */
  const defaultInUse = isActiveProvider && chosen === '';

  return (
    <div style={{
      margin: '2px 0 6px', padding: '10px 12px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '7px',
    }}>
      <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
        {t('api.col02.model_label')}
      </label>

      {/* Search, not entry. It narrows the rows and never becomes the choice — the
          two were one control before, which is what made a picker look like a form
          field asking to be filled in. Only worth showing once there is a list. */}
      {loadRow({ t, phase, models, query, setQuery, runLoad, provider, apiKey, canProbe })}

      {/* THE entries for this provider — the provider's answer, not a list we keep.
          Capped and scrollable: OpenAI returns dozens, and a panel that grows without
          bound pushes the rest of the settings off-screen.
          Ordered and filtered, never truncated: what you type narrows the rows, and
          previews/experimentals sink below the general-availability ids so the models
          most people want are not buried under a provider's alphabetical accidents
          (Google's list opens on "antigravity-preview" and "deep-research-*"). */}
      {(visible.length > 0 || !q) && modelList({ t, q, defaultInUse, onChange, defaultLabel, visible, isActiveProvider, value })}

      {/* Every state said out loud. A blank panel would read as a missing
          feature rather than as an answer. */}
      {statusLine({ t, phase, ERRORS, errorCode, models })}

      {/* The raw cause, verbatim. Without it a report is "it says unreachable" and
          the next hour goes into guessing which of five things happened. */}
      {unlisted && (
        <p style={{ fontSize: '11px', margin: 0, color: 'var(--text-muted)' }}>
          {t('api.col02.model_not_in_list')}
        </p>
      )}

      {/* Typing an id by hand stays possible — a fine-tune, a private deployment or
          a model published this morning is a real answer no list will hold — but it
          is folded away, because it is the exception and it was reading as the
          instruction. Opens by itself when a choice is already one of those ids. */}
      {manualEntry({ t, manual, unlisted, value, onChange, setManual })}

      {phase === 'error' && errorDetail && (
        <p
          title={errorDetail}
          style={{
            fontSize: '11px', margin: 0, color: 'var(--text-muted)',
            fontFamily: 'var(--font-mono, monospace)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {errorDetail}
        </p>
      )}
    </div>
  );
}

// ── Provider rate ─────────────────────────────────────────────────────────────
/**
 * The user's own price for this provider, in USD per 1M tokens.
 *
 * Deliberately theirs to enter. A price table shipped in this repo would be one
 * more hand-written list going stale in the background — and a stale price is a
 * wrong bill presented with confidence. They know their plan; we know the tokens.
 *
 * Both fields or neither: a half-filled pair would price one side of a call and
 * silently zero the other, producing a number that looks like a bill.
 */
export function ProviderRateInput({ provider }: { provider: string }) {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  /**
   * What the last blur did. There was nothing here at all: the field wrote the
   * number the whole BYOK cost column is computed from, awaited an IPC call whose
   * contract is `{ success, error }` and never throws, and ignored the answer. A
   * refused write, a discarded half-pair and a successful save produced the same
   * screen — the number still sitting in the box, which is not evidence that
   * anything was written.
   */
  const [verdict, setVerdict] = useState<'idle' | 'saved' | 'incomplete' | 'failed'>('idle');
  const alive = useRef(true);
  /**
   * Which read/write is allowed to speak. `alive` alone is a single boolean that
   * the NEXT effect run re-arms, so a slow answer about the provider we just left
   * would still pass it and land under a different provider's name — a price is
   * exactly the kind of number that must not appear under the wrong company.
   */
  const gen = useRef(0);

  useEffect(() => {
    alive.current = true;
    const mine = ++gen.current;
    // The fields describe THIS provider from the first paint of it: leaving the
    // previous provider's numbers on screen while the read is in flight shows a
    // price that belongs to someone else.
    setInput(''); setOutput(''); setVerdict('idle');
    void (async () => {
      try {
        const res = await window.mnemo?.model?.getCallLog?.(1);
        if (!alive.current || gen.current !== mine || !res?.success || !res.data) return;
        const r = res.data.rates?.[provider];
        if (r) { setInput(String(r.inputPerMTokUsd)); setOutput(String(r.outputPerMTokUsd)); }
      } catch (e) {
        console.error('[ProviderRateInput] could not read the rates:', e);
      }
    })();
    return () => { alive.current = false; };
  }, [provider]);

  async function persist(nextIn: string, nextOut: string) {
    const i = Number(nextIn.replace(',', '.'));
    const o = Number(nextOut.replace(',', '.'));
    // Nothing typed at all is not a refusal — it is the starting state of the
    // pair, and complaining about it would put a warning under an untouched field.
    if (!nextIn.trim() && !nextOut.trim()) { setVerdict('idle'); return; }
    // An incomplete pair is not saved rather than saved as a half-truth, and now
    // says so: dropping it in silence let someone type one price, leave, and
    // believe the provider was priced.
    if (!nextIn.trim() || !nextOut.trim() || !Number.isFinite(i) || !Number.isFinite(o)) {
      setVerdict('incomplete');
      return;
    }
    const mine = gen.current;
    // The generation gates what is SHOWN, never what is written. Blurring the
    // field and switching provider in the same breath is one gesture the person
    // completed and one they started; abandoning the write would throw away the
    // first because of the second. `provider` is captured in this closure, so
    // the entry always lands under the company it was typed for.
    const say = (v: 'saved' | 'failed') => { if (gen.current === mine) setVerdict(v); };
    try {
      const current = await window.mnemo?.model?.getCallLog?.(1);
      const rates = { ...(current?.data?.rates ?? {}), [provider]: { inputPerMTokUsd: i, outputPerMTokUsd: o } };
      const res = await window.mnemo?.model?.setCallRates?.(rates);
      // Only a reported success is a success: an absent bridge answers
      // `undefined`, which is a write that did not happen.
      say(res?.success ? 'saved' : 'failed');
    } catch (e) {
      console.error('[ProviderRateInput] could not save the rate:', e);
      say('failed');
    }
  }

  const box: React.CSSProperties = { ...inputStyle, width: '78px', fontSize: '12px' };

  return (
    <div style={{
      margin: '2px 0 6px', padding: '8px 12px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '6px',
    }}>
      <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
        {t('api.costs.rate_label')}
      </label>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>↑</span>
        <input value={input} onChange={e => { setInput(e.target.value); setVerdict('idle'); }} onBlur={() => { void persist(input, output); }}
               placeholder="0.00" inputMode="decimal" style={box} />
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>↓</span>
        <input value={output} onChange={e => { setOutput(e.target.value); setVerdict('idle'); }} onBlur={() => { void persist(input, output); }}
               placeholder="0.00" inputMode="decimal" style={box} />
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('api.costs.rate_unit')}</span>
      </div>
      {/* The verdict of the last blur. It is cleared the moment either field is
          edited again: a "saved" line above a number being retyped describes a
          value that is no longer on screen. */}
      {verdict !== 'idle' && (
        <p
          data-testid="rate-verdict"
          style={{
            fontSize: '11px', margin: 0,
            color: verdict === 'saved' ? 'var(--accent-success-text)'
              : verdict === 'failed' ? 'var(--accent-danger-text)'
              : 'var(--text-muted)',
          }}
        >
          {verdict === 'saved' ? t('api.costs.rate_saved')
            : verdict === 'failed' ? t('api.costs.rate_save_failed')
            : t('api.costs.rate_incomplete')}
        </p>
      )}
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('api.costs.rate_hint')}</p>
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Phase = 'idle' | 'loading' | 'ready' | 'error';
type ListedModel = { id: string; label?: string };

/** What one load sets. */
interface LoadSink {
  setErrorCode: (v: string) => void;
  setErrorDetail: (v: string) => void;
  setPhase: (v: Phase) => void;
  setModels: (v: ListedModel[]) => void;
}

/** Asks the provider for its models; every failure is said with its own code and words. */
async function loadCloudModels(prov: string, key: string | undefined, alive: MutableRefObject<boolean>, d: LoadSink): Promise<void> {
  const { setErrorCode, setErrorDetail, setPhase, setModels } = d;
  // A preload that does not expose the bridge is NOT a network failure. HMR
  // reloads the renderer but not the preload, so a window opened before this
  // feature shipped lands here — and calling it "provider unreachable" sends the
  // user hunting a connectivity problem that does not exist.
  const call = window.mnemo?.model?.listCloudModels;
  if (typeof call !== 'function') {
    setErrorCode('UNAVAILABLE');
    setErrorDetail('window.mnemo.model.listCloudModels');
    setPhase('error');
    return;
  }

  setPhase('loading');
  setErrorDetail('');
  try {
    const res = await call(prov, key);
    if (!alive.current) return;
    if (!res) {
      // The bridge answered nothing at all — still not the network.
      setErrorCode('UNAVAILABLE');
      setErrorDetail('empty IPC response');
      setPhase('error');
      return;
    }
    if (res.success) { setModels(res.models); setPhase('ready'); return; }
    setErrorCode(res.code);
    setErrorDetail(res.error ?? '');
    setPhase('error');
  } catch (e) {
    if (!alive.current) return;
    // Never silent: the panel says which failure happened, and with what words.
    console.error('[CloudModelPicker] listCloudModels threw:', e);
    setErrorCode('NETWORK');
    setErrorDetail(e instanceof Error ? e.message : String(e));
    setPhase('error');
  }
}

/** The rows the search leaves, general-availability ids first, then by number-aware id. */
function visibleModels(models: ListedModel[], q: string): ListedModel[] {
  return models
    .filter(m => !q || m.id.toLowerCase().includes(q) || (m.label ?? '').toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      const pa = PRERELEASE.test(a.id) ? 1 : 0;
      const pb = PRERELEASE.test(b.id) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    });
}

/** The search (once there is a list) and the load button. */
function loadRow(c: {
  t: Translate; phase: Phase; models: ListedModel[]; query: string; setQuery: (v: string) => void;
  runLoad: (prov: string, key?: string) => Promise<void>; provider: string; apiKey: string; canProbe: boolean;
}): JSX.Element {
  const { t, phase, models, query, setQuery, runLoad, provider, apiKey, canProbe } = c;
  return (
    <div style={{ display: 'flex', gap: '6px' }}>
      {phase === 'ready' && models.length > 3 && (
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('api.col02.model_search')}
          spellCheck={false}
          style={{ ...inputStyle, flex: 1, fontSize: '12px' }}
        />
      )}
      <button
        onClick={() => { void runLoad(provider, apiKey.trim() || undefined); }}
        disabled={phase === 'loading' || !canProbe}
        style={{
          fontSize: '12px', padding: '5px 10px', whiteSpace: 'nowrap',
          borderRadius: '6px', border: '1px solid var(--border-subtle)',
          background: 'transparent', color: 'var(--text-muted)',
          cursor: phase === 'loading' || !canProbe ? 'not-allowed' : 'pointer',
          opacity: phase === 'loading' || !canProbe ? 0.45 : 1,
          marginLeft: phase === 'ready' && models.length > 3 ? 0 : 'auto',
        }}
      >
        {phase === 'loading'
          ? t('api.col02.model_loading')
          : phase === 'ready' ? t('api.col02.model_reload') : t('api.col02.model_load')}
      </button>
    </div>
  );
}

/** The way back to the default, then the provider's own rows. */
function modelList(c: {
  t: Translate; q: string; defaultInUse: boolean; onChange: (v: string) => void; defaultLabel: string | undefined;
  visible: ListedModel[]; isActiveProvider: boolean; value: string;
}): JSX.Element {
  const { t, q, defaultInUse, onChange, defaultLabel, visible, isActiveProvider, value } = c;
  return (
    <div style={{
      maxHeight: '170px', overflowY: 'auto',
      display: 'flex', flexDirection: 'column', gap: '3px',
      border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '4px',
    }}>
      {/* The way back to the card's default. Without a row for it, clearing the
          choice meant emptying a text field that is no longer on screen. */}
      {!q && (
        <button
          data-testid="cloud-model-default-row"
          aria-pressed={defaultInUse}
          onClick={() => onChange('')}
          style={{
            display: 'flex', alignItems: 'baseline', gap: '6px', width: '100%',
            padding: '5px 7px', borderRadius: '5px', textAlign: 'left', cursor: 'pointer',
            border: `1px solid ${defaultInUse ? 'var(--border-focus)' : 'transparent'}`,
            background: defaultInUse ? 'var(--bg-surface-hover)' : 'transparent',
          }}
        >
          <span style={{ fontSize: '12px', color: defaultInUse ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            {defaultLabel ?? t('api.col02.model_use_default')}
          </span>
          {defaultLabel && (
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {t('api.col02.model_use_default')}
            </span>
          )}
        </button>
      )}
      {visible.map(m => {
        const active = isActiveProvider && value === m.id;
        return (
          <button
            key={m.id}
            onClick={() => onChange(m.id)}
            title={m.label ?? m.id}
            style={{
              display: 'flex', alignItems: 'baseline', gap: '6px', width: '100%',
              padding: '5px 7px', borderRadius: '5px', textAlign: 'left', cursor: 'pointer',
              border: `1px solid ${active ? 'var(--border-focus)' : 'transparent'}`,
              background: active ? 'var(--bg-surface-hover)' : 'transparent',
              transition: 'background 120ms ease-out',
            }}
          >
            <span style={{
              fontSize: '12px', fontFamily: 'var(--font-mono, monospace)',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}>
              {m.id}
            </span>
            {m.label && m.label !== m.id && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Every state said out loud: an error, an empty list, a list, or the hint. */
function statusLine(c: { t: Translate; phase: Phase; ERRORS: Record<string, string>; errorCode: string; models: ListedModel[] }): JSX.Element {
  const { t, phase, ERRORS, errorCode, models } = c;
  return (
    <p style={{
      fontSize: '11px', margin: 0,
      color: phase === 'error' ? 'var(--accent-danger-text)' : 'var(--text-muted)',
    }}>
      {phase === 'error'
        ? (ERRORS[errorCode] ?? ERRORS.HTTP)
        : phase === 'ready'
          ? (models.length === 0 ? t('api.col02.model_empty') : t('api.col02.model_ready'))
          : t('api.col02.model_hint')}
    </p>
  );
}

/** The hand-typed id: folded away unless asked for or already in use. */
function manualEntry(c: { t: Translate; manual: boolean; unlisted: boolean; value: string; onChange: (v: string) => void; setManual: (v: boolean) => void }): JSX.Element {
  const { t, manual, unlisted, value, onChange, setManual } = c;
  return (
    (manual || unlisted) ? (
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={t('api.col02.model_placeholder')}
        spellCheck={false}
        style={{ ...inputStyle, width: '100%', fontSize: '12px', fontFamily: 'var(--font-mono, monospace)' }}
      />
    ) : (
      <button
        onClick={() => setManual(true)}
        style={{
          alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
          fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer',
          textDecoration: 'underline', textUnderlineOffset: '2px',
        }}
      >
        {t('api.col02.model_manual')}
      </button>
    )
  );
}
