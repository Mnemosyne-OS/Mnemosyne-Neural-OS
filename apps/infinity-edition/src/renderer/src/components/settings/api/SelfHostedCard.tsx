// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settings/api/SelfHostedCard.tsx — the three fields that make a server the user
 * runs usable as a model route.
 *
 * Every other provider in the accordion needs at most a key: we know their
 * address and we publish their model list. Here we know neither, so the card is
 * the whole configuration, and it is the only place either value may come from.
 *
 * What it renders, and why each part exists:
 *
 *  - **Base URL**, free text, `http://` accepted. Under it, the endpoint that
 *    will ACTUALLY be called, computed by the same function the route calls
 *    (`resolveSelfHostedUrl`). A field that accepts a value and says nothing back
 *    leaves the person guessing whether `/v1` was needed; showing the resolved
 *    URL answers that before a call is ever made.
 *  - **Model**, free text, never a dropdown. We cannot know what they named it in
 *    their own server. This is the documented `catalogue id ≠ API model` trap,
 *    which already killed six BYOK providers once.
 *  - **Context window**, optional, in tokens (doc 97, 2026-10-17). Declared,
 *    never read from the server: Ollama's `/api/show` gives the TRAINED maximum
 *    (32 768 for Qwen 2.5) while it runs the model at 4 096 by default under
 *    24 GiB of VRAM, and its `/v1` takes no `num_ctx`. When filled, the chat fits
 *    retrieved memory inside it; empty, nothing changes. The hint says the one
 *    useful thing: how to give Ollama more.
 *  - **API key**, optional and stated as optional. Most self-hosted servers on a
 *    private network have no auth at all, and a field that looks required is a
 *    reason to think the feature is unavailable.
 *
 * No rate input, unlike every other provider: their own machine bills nobody per
 * call, the journal files these calls at a cost of null, and offering a price
 * field would invite a number nobody can source.
 *
 * And a **Check** button, which is the part that matters most: this route cannot
 * be covered by any test we own, because the server is theirs. So the verification
 * is handed to the person who has one. It asks `/models` on the SAME base the
 * answers will use, and reports six outcomes rather than a green tick, because
 * "we could not tell" must never render as "your server is wrong": reachable with
 * a list, reachable with none, refused, answered without a list, no answer at all,
 * and nothing to ask.
 *
 * A model name suggested there comes from THEIR server, never from us. That is the
 * whole difference from a dropdown, whose trap is a name we invented.
 *
 * @module settings/api/SelfHostedCard
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { inputStyle } from './shared.styles';
import { InlineKeyInput } from './CloudModelPicker';
import { resolveSelfHostedUrl } from '../../../../../shared/models/cloud/selfHostedUrl';
import { parseDeclaredWindow } from '../../../../../shared/models/cloud/selfHostedWindow';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** Longer than main's own 15 s on the request, so main's verdict arrives first. */
const CHECK_CEILING_MS = 20_000;

interface SelfHostedCardProps {
  /** The address as typed. Empty until the user declares one. */
  baseUrl: string;
  onBaseUrlChange: (v: string) => void;
  /** The model name as their server calls it. Sent verbatim. */
  model: string;
  onModelChange: (v: string) => void;
  /**
   * The server's context window in tokens, as typed. Optional props: a mount that
   * cannot persist it (the onboarding wizard) does not render the field at all.
   */
  contextWindow?: string;
  onContextWindowChange?: (v: string) => void;
  /** Optional key. Empty means the route sends no Authorization header at all. */
  apiKey: string;
  onApiKeyChange: (v: string) => void;
  hasStoredKey: boolean;
  /** True when this route is the active one. Editing a field selects it. */
  selected: boolean;
  onSelect: () => void;
}

/** What the last check said. `idle` until someone presses the button. */
type CheckState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'served'; models: string[] }
  | { kind: 'noList'; detail: string }
  | { kind: 'refused'; detail: string }
  | { kind: 'silent'; detail: string };

/** A field label, read as written (INT-17, 2026-11-14): no forced capitals, 11px. */
const labelStyle: React.CSSProperties = {
  fontSize: '11px', color: 'var(--text-muted)',
  display: 'block', marginBottom: '5px',
};

export function SelfHostedCard({
  baseUrl, onBaseUrlChange, model, onModelChange,
  contextWindow = '', onContextWindowChange,
  apiKey, onApiKeyChange, hasStoredKey, selected, onSelect,
}: SelfHostedCardProps): JSX.Element {
  const { t } = useI18n();
  const [check, setCheck] = useState<CheckState>({ kind: 'idle' });
  /**
   * The verdict describes ONE address. It used to survive the address changing
   * under it, so typing a new host left "Reachable · 12 models" in success green
   * on screen, describing a server that is no longer in the box — a verification
   * badge over an unverified endpoint, which is the one thing this card exists to
   * avoid. Clearing it costs the person nothing: the button is right there.
   */
  /** Only the newest check may speak, so a slow answer cannot outrank a fresh one. */
  const checkGen = useRef(0);
  useEffect(() => {
    // Bumping the generation too: a check ALREADY in flight was started against
    // the previous address, so its answer must not land under this one either.
    checkGen.current += 1;
    setCheck({ kind: 'idle' });
  }, [baseUrl]);

  const resolved = resolveSelfHostedUrl(baseUrl);
  // MISSING is not a complaint. Nothing typed yet is the starting state of the
  // field, and an error under an empty box reads as something already broken.
  const problem = resolved.ok || resolved.problem === 'MISSING' ? null : resolved.problem;

  // A typed value that is not a window is SAID, under the field; main refuses it
  // too, so the stored window survives a typo instead of becoming a guess.
  const windowInvalid = contextWindow.trim() !== '' && parseDeclaredWindow(contextWindow) === null;

  /** Typing anywhere in this card means "I intend to use this route". */
  const touch = (fn: () => void) => { fn(); if (!selected) onSelect(); };

  /**
   * Asks the server what it serves, on the address currently in the box rather
   * than on the saved one: checking after saving would answer about a different
   * server than the one being typed.
   *
   * Every branch keeps "unknown" out of "bad". A gateway that serves no `/models`
   * is a normal deployment, not a broken one, and the answers never travel through
   * that path anyway.
   */
  const runCheck = async () => {
    const mine = ++checkGen.current;
    // A verdict that arrives for an address the box no longer holds is thrown
    // away rather than displayed under the new one.
    const settle = (next: CheckState) => { if (checkGen.current === mine) setCheck(next); };
    setCheck({ kind: 'busy' });
    try {
      // Main bounds the request itself at 15 s; this ceiling, a little longer,
      // is for a bridge that never answers, which would leave the button busy.
      const ask = window.mnemo?.model?.listCloudModels?.('selfhosted', apiKey, baseUrl);
      const res = ask ? await withIpcTimeout(ask, 'model.listCloudModels', CHECK_CEILING_MS) : undefined;
      if (!res) { settle({ kind: 'silent', detail: 'window.mnemo.model.listCloudModels' }); return; }
      if (res.success) { settle({ kind: 'served', models: res.models.map(m => m.id) }); return; }
      if (res.code === 'AUTH') { settle({ kind: 'refused', detail: res.error }); return; }
      if (res.code === 'NETWORK' || res.code === 'NO_BASE_URL') { settle({ kind: 'silent', detail: res.error }); return; }
      settle({ kind: 'noList', detail: res.error });
    } catch (err) {
      // An exception here is our bridge failing, not their server.
      console.error('[SelfHostedCard] the check could not run:', err);
      settle({ kind: 'silent', detail: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '2px 2px 4px' }}>

      {/* The claim this route exists to serve, in one line, before the fields. */}
      <p style={{ fontSize: '11px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
        {t('api.selfHosted.blurb')}
      </p>

      <div>
        <label style={labelStyle} htmlFor="selfhosted-base-url">{t('api.selfHosted.baseUrl')}</label>
        <input
          id="selfhosted-base-url"
          type="text"
          spellCheck={false}
          autoComplete="off"
          value={baseUrl}
          onChange={e => touch(() => onBaseUrlChange(e.target.value))}
          placeholder="http://10.0.0.12:8000/v1"
          style={{ ...inputStyle, fontSize: '12px' }}
        />
        {/* What will actually be called, or the one thing to change. Never both. */}
        <p
          data-testid="selfhosted-url-verdict"
          style={{
          fontSize: '11px', margin: '5px 0 0', lineHeight: 1.5,
          color: problem ? 'var(--accent-warning-text)' : 'var(--text-muted)',
          wordBreak: 'break-all',
        }}>
          {problem === 'MALFORMED' ? t('api.selfHosted.errScheme')
            : problem === 'BAD_SCHEME' ? t('api.selfHosted.errProtocol')
            : resolved.ok ? `${t('api.selfHosted.willCall')} ${resolved.url}`
            : t('api.selfHosted.baseUrlHint')}
        </p>
      </div>

      <div>
        <label style={labelStyle} htmlFor="selfhosted-model">{t('api.selfHosted.model')}</label>
        <input
          id="selfhosted-model"
          type="text"
          spellCheck={false}
          autoComplete="off"
          value={model}
          onChange={e => touch(() => onModelChange(e.target.value))}
          placeholder="Qwen/Qwen2.5-72B-Instruct"
          style={{ ...inputStyle, fontSize: '12px' }}
        />
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '5px 0 0', lineHeight: 1.5 }}>
          {t('api.selfHosted.modelHint')}
        </p>
      </div>

      {onContextWindowChange && (
        <div>
          <label style={labelStyle} htmlFor="selfhosted-context-window">{t('api.selfHosted.contextWindow')}</label>
          <input
            id="selfhosted-context-window"
            type="text"
            inputMode="numeric"
            spellCheck={false}
            autoComplete="off"
            value={contextWindow}
            onChange={e => touch(() => onContextWindowChange(e.target.value))}
            placeholder="4096"
            style={{ ...inputStyle, fontSize: '12px' }}
          />
          <p
            data-testid="selfhosted-window-hint"
            style={{
              fontSize: '11px', margin: '5px 0 0', lineHeight: 1.5,
              color: windowInvalid ? 'var(--accent-warning-text)' : 'var(--text-muted)',
            }}
          >
            {windowInvalid ? t('api.selfHosted.contextWindowInvalid') : t('api.selfHosted.contextWindowHint')}
          </p>
        </div>
      )}

      <div>
        <label style={labelStyle}>{t('api.selfHosted.keyOptional')}</label>
        <InlineKeyInput
          modelValue="selfhosted"
          providerLabel={t('api.selfHosted.name')}
          prefix=""
          value={apiKey}
          onChange={v => touch(() => onApiKeyChange(v))}
          hasStoredKey={hasStoredKey}
        />
      </div>

      {/* The verification we cannot run ourselves, handed to whoever has a server.
          Disabled while the address cannot even be turned into a URL: pressing it
          then would report a failure that is ours, under their server's name. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <button
          onClick={runCheck}
          disabled={!resolved.ok || check.kind === 'busy'}
          style={{
            alignSelf: 'flex-start', padding: '6px 11px', borderRadius: '7px', fontSize: '12px',
            cursor: resolved.ok && check.kind !== 'busy' ? 'pointer' : 'default',
            background: 'var(--bg-surface-hover)',
            border: '1px solid var(--border-subtle)',
            color: resolved.ok ? 'var(--text-secondary)' : 'var(--text-muted)',
          }}
        >
          {check.kind === 'busy' ? t('api.selfHosted.checking') : t('api.selfHosted.check')}
        </button>

        {check.kind !== 'idle' && check.kind !== 'busy' && (
          <div data-testid="selfhosted-check-verdict" style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <p style={{
              fontSize: '11px', margin: 0, lineHeight: 1.5,
              color: check.kind === 'served' ? 'var(--accent-success-text)'
                : check.kind === 'refused' ? 'var(--accent-danger-text)'
                : 'var(--text-muted)',
            }}>
              {check.kind === 'served'
                ? (check.models.length > 0
                    ? t('api.selfHosted.reachable', { n: check.models.length })
                    : t('api.selfHosted.reachableNoModels'))
                : check.kind === 'refused' ? t('api.selfHosted.refused')
                : check.kind === 'noList' ? t('api.selfHosted.noList')
                : t('api.selfHosted.silent')}
            </p>
            {/* The raw answer next to the sentence, never instead of it: a code
                nobody translated is what makes a strange deployment diagnosable. */}
            {check.kind !== 'served' && (
              <code style={{ fontSize: '11px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                {check.detail}
              </code>
            )}
            {/* Their server's own names. Clicking one fills the field; none is
                chosen for them, because we do not know which one they meant. */}
            {check.kind === 'served' && check.models.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {check.models.slice(0, 12).map(id => (
                  <button
                    key={id}
                    onClick={() => touch(() => onModelChange(id))}
                    title={id}
                    style={{
                      padding: '2px 7px', borderRadius: '10px', fontSize: '11px', cursor: 'pointer',
                      maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      background: model === id ? 'var(--accent-info-bg)' : 'transparent',
                      border: `1px solid ${model === id ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                      color: model === id ? 'var(--accent-info-text)' : 'var(--text-secondary)',
                    }}
                  >{id}</button>
                ))}
                {/* A truncated list under a correct count would assert two
                    incompatible things at once, so it says how many it hides. */}
                {check.models.length > 12 && (
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', alignSelf: 'center' }}>
                    {t('api.selfHosted.moreModels', { n: check.models.length - 12 })}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selecting the route without touching a field: the same gesture every other
          group gets from its model row, which this group does not have. */}
      <button
        onClick={onSelect}
        disabled={selected}
        style={{
          padding: '8px 12px', borderRadius: '7px', fontSize: '12px',
          cursor: selected ? 'default' : 'pointer',
          background: selected ? 'var(--bg-surface)' : 'var(--bg-surface-hover)',
          border: `1px solid ${selected ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
          color: selected ? 'var(--accent-success-text)' : 'var(--text-secondary)',
          transition: 'all 150ms ease-out',
        }}
      >
        {selected ? t('api.selfHosted.active') : t('api.selfHosted.use')}
      </button>
    </div>
  );
}
