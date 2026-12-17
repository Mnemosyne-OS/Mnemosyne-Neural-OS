// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbTone — the orb's « free tone » switch (doc 159 §14).
 *
 * Off, the orb speaks as Mnemosyne's assistant: warm, brief, bound to the
 * person's memory. On, the model the person chose speaks as itself — its own
 * humour, its own opinions — and the memory is served as background, not as
 * the only thing it may answer from.
 *
 * A preference of this machine, like barge-in (useBargeIn). It is READ AT
 * EVERY TURN, never cached at mount: the floating orb is another window on the
 * same localStorage, and nothing carries a change from one window to the
 * other except the next read.
 *
 * @module components/shell/voice/orbTone
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { LLM_LOCAL_OPTIONS } from '../../settings/api/models.catalog';

export const ORB_FREE_TONE_KEY = 'mnemo:orb_free_tone';
/** Fired on this window after a write, so every menu that shows the switch follows it. */
export const ORB_TONE_EVENT = 'mnemo:orbToneChanged';

/** The switch as stored. A store that cannot be read answers « Mnemosyne tone ». */
export function readOrbFreeTone(): boolean {
  try {
    return localStorage.getItem(ORB_FREE_TONE_KEY) === '1';
  } catch (err) {
    console.warn('[orb-tone] could not read the tone switch, Mnemosyne tone:', err);
    return false;
  }
}

/** Records the switch and tells this window's menus. A refused write leaves it as it was. */
export function writeOrbFreeTone(on: boolean): void {
  try {
    localStorage.setItem(ORB_FREE_TONE_KEY, on ? '1' : '0');
  } catch (err) {
    console.warn('[orb-tone] could not save the tone switch, it stays as it was:', err);
  }
  window.dispatchEvent(new CustomEvent(ORB_TONE_EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(ORB_TONE_EVENT, cb);
  // The `storage` event is how ANOTHER window of the same origin learns of a
  // write: the floating orb's menu follows a switch flipped on the board.
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(ORB_TONE_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** The switch, live: `[on, set]`. */
export function useOrbFreeTone(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, readOrbFreeTone, () => false);
  const set = useCallback((v: boolean) => writeOrbFreeTone(v), []);
  return [on, set];
}

/** The part of `model:getConfig` the identity reads. */
export interface ModelIdentityConfig {
  mode?: 'local' | 'cloud' | 'hybrid';
  local?: { activeModel?: string };
  cloud?: { provider?: string; model?: string };
}

/** The maker behind a provider id, as the prompt names it. An id not listed is said as is. */
const PROVIDER_NAMES: Record<string, string> = {
  gemini: 'Google',
  vertex: 'Google Vertex AI',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  grok: 'xAI',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  minimax: 'MiniMax',
};

/**
 * Who speaks when the tone is free, as the prompt names it: « grok-4 (xAI) »,
 * a local model by its file name, « Mnemosyne Cloud » when the model behind
 * the credit program is not the person's choice (the chat pill hides it the
 * same way). Null when nothing is known: the prompt then says « the model the
 * user chose » and names no one, rather than guessing.
 *
 * @param cfg - What `model:getConfig` answered, or null when it did not
 * @returns The identity line, or null
 */
export function spokenModelIdentity(cfg: ModelIdentityConfig | null | undefined): string | null {
  if (!cfg) return null;
  if (cfg.mode === 'local') {
    const local = (cfg.local?.activeModel ?? '').trim();
    return local ? `${local} (a local model)` : null;
  }
  const provider = (cfg.cloud?.provider ?? '').trim();
  const model = (cfg.cloud?.model ?? '').trim();
  if (provider === 'mnemo') return 'Mnemosyne Cloud';
  if (provider === 'selfhosted') return model ? `${model} (the user's own server)` : null;
  if (!provider && !model) return null;
  const by = PROVIDER_NAMES[provider] ?? provider;
  if (!model) return by;
  return by ? `${model} (${by})` : model;
}

/**
 * The identity of the active model, kept current: read at mount, re-read on
 * the chat pill's switch (`mnemo:modelChanged`) and on a switch made from
 * another window (`model.onConfigChanged`), as useChatModelState does.
 *
 * Returned as a ref, not as state: a turn reads it when it builds its prompt,
 * and a model switch must not re-render the orb, which already re-renders on
 * every partial transcript. A read that fails leaves null: the free tone then
 * names no model, it never names a stale one.
 */
export function useModelIdentityRef(): { readonly current: string | null } {
  return useModelConfigRef(spokenModelIdentity, null, 'the free tone names no model');
}

/**
 * Does the active model want the compact spoken prompt (`compactVoice` in
 * LLM_LOCAL_OPTIONS)? Local mode only: in hybrid or cloud another model may answer.
 *
 * @param cfg - What `model:getConfig` answered, or null when it did not
 * @returns True for a local model flagged compact
 */
export function compactVoiceModel(cfg: ModelIdentityConfig | null | undefined): boolean {
  if (cfg?.mode !== 'local') return false;
  const id = (cfg.local?.activeModel ?? '').trim();
  return LLM_LOCAL_OPTIONS.some(o => o.value === id && o.compactVoice === true);
}

/** Same reading as useModelIdentityRef: false until known, false when the read fails (the full prompt). */
export function useCompactVoiceRef(): { readonly current: boolean } {
  return useModelConfigRef(compactVoiceModel, false, 'the orb keeps its full prompt');
}

/**
 * Does the active model want the compact TYPED prompt? Every `compactVoice`
 * model, plus those flagged `compactChat` alone (their orb prompt stays full).
 * Local mode only, like `compactVoiceModel`.
 *
 * @param cfg - What `model:getConfig` answered, or null when it did not
 * @returns True for a local model flagged compactVoice or compactChat
 */
export function compactChatModel(cfg: ModelIdentityConfig | null | undefined): boolean {
  if (cfg?.mode !== 'local') return false;
  const id = (cfg.local?.activeModel ?? '').trim();
  return LLM_LOCAL_OPTIONS.some(o => o.value === id && (o.compactVoice === true || o.compactChat === true));
}

/** The chat's reading of `compactChatModel`: false until known, false when the read fails (the full prompt). */
export function useCompactChatRef(): { readonly current: boolean } {
  return useModelConfigRef(compactChatModel, false, 'the chat keeps its full prompt');
}

function useModelConfigRef<T>(derive: (cfg: ModelIdentityConfig | null) => T, fallback: T, onFail: string): { readonly current: T } {
  const ref = useRef<T>(fallback);
  useEffect(() => {
    let gone = false;
    const read = (): void => {
      const call = window.mnemo?.model?.getConfig?.() as Promise<ModelIdentityConfig | null> | undefined;
      withIpcTimeout(Promise.resolve(call ?? null), 'model.getConfig')
        .then(cfg => { if (!gone) ref.current = derive(cfg); })
        .catch(err => {
          if (gone) return;
          ref.current = fallback;
          console.warn(`[orb-tone] the active model could not be read, ${onFail}:`, err);
        });
    };
    read();
    window.addEventListener('mnemo:modelChanged', read);
    const offMain = window.mnemo?.model?.onConfigChanged?.(read);
    return () => {
      gone = true;
      window.removeEventListener('mnemo:modelChanged', read);
      offMain?.();
    };
    // Mounted once: its two callers pass module-level functions and constants, never values that change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}
