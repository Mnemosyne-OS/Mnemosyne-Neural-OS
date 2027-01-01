/**
 * Host origin resolution, design-token bridge, orb-state subscription, and
 * correlation helpers for `@mnemosyne_os/cartridge-sdk`.
 */
import type { MnemoHostConfig, MnemoOrbState } from './types';

/**
 * Best-effort host origin for a targeted postMessage — never broadcast to '*'.
 * The cartridge's parent is the trusted host shell; we restrict to its concrete
 * origin and fall back to '*' only for opaque/file:// hosts so delivery never
 * breaks (the host also validates event.source).
 */
function resolveHostOrigin(): string {
  const usable = (o: string | null | undefined): o is string => !!o && o !== 'null' && o !== 'file://';
  try { const ao = window.location.ancestorOrigins?.[0]; if (usable(ao)) return ao; } catch (err) { console.debug('[MNEMO-SDK] ancestorOrigins unavailable:', err); }
  try { if (document.referrer) { const o = new URL(document.referrer).origin; if (usable(o)) return o; } } catch (err) { console.debug('[MNEMO-SDK] referrer origin unavailable:', err); }
  return '*';
}

export const MNEMO_HOST_ORIGIN = resolveHostOrigin();

/** Default reply timeout. The host replies to EVERY dispatched request — even an
 *  unknown action gets an error reply — so a non-reply means the host is gone,
 *  wedged, or a native permission dialog is waiting for the human to answer.
 *  The bound must therefore be HUMAN-paced, not machine-paced: the FIRST call of
 *  any permission-gated action can open the host's "Security Authorization
 *  Required" dialog, and a 30s bound races the human reading it (the grant lands
 *  seconds after the timeout and the cartridge boots into a dead session). The
 *  timeout still exists so a dead bridge settles the promise and releases the
 *  listener instead of leaking it for the life of the page. */
export const DEFAULT_INVOKE_TIMEOUT_MS = 300_000;

/** A collision-resistant correlation id for one request/stream. Wider than
 *  invoke()'s `Math.random().slice` so two concurrent streams never share an id
 *  (the whole streaming contract is keyed on it). */
export function newMessageId(): string {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** The rejection reason for an aborted stream — the signal's own reason when it
 *  carries one, else a standard AbortError. */
export function abortReason(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  return new DOMException('The stream was aborted.', 'AbortError');
}

/** Writes host design tokens onto this document's `<html>` as inline custom
 *  properties, so every `var(--…)` in the cartridge resolves to the shell's
 *  live value. Non-`--` keys are ignored. */
export function applyDesignTokens(tokens: Record<string, string>): void {
  const root = document.documentElement.style;
  for (const [key, value] of Object.entries(tokens)) {
    if (key.startsWith('--')) root.setProperty(key, value);
  }
}

/**
 * Subscribes to the host's config broadcasts. By default it also APPLIES them:
 * `data-theme` lands on `<html>` and the design tokens land as inline custom
 * properties — one call in your entrypoint and the cartridge follows the
 * shell's theme AND the user's custom colors, live. Pass `{ apply: false }`
 * to only observe. Returns an unsubscribe.
 *
 * @example
 * // main.tsx
 * onHostConfig();                       // just inherit the host look
 * onHostConfig(cfg => setLang(cfg.lang)); // and react to language changes
 */
export function onHostConfig(
  cb?: (config: MnemoHostConfig) => void,
  opts: { apply?: boolean } = {},
): () => void {
  const apply = opts.apply !== false;
  const listener = (event: MessageEvent) => {
    // SECURITY: only the host frame (our parent) may configure us.
    if (event.source !== window.parent) return;
    const d = event.data;
    if (!d || d.type !== 'MNEMO_CONFIG_UPDATE') return;
    if (apply) {
      if (d.theme) document.documentElement.setAttribute('data-theme', d.theme);
      if (d.tokens) applyDesignTokens(d.tokens);
    }
    // Every field of MnemoHostConfig has to be forwarded here. `zoom`, then
    // `assistantName`, were added to the type and to the host's broadcast but
    // not to this line, so they were dropped in transit — a declared field that
    // never arrives is worse than an absent one, because it looks done. The
    // mapped type makes tsc refuse a field left out (the test that pinned it is
    // never type-checked: tsconfig excludes *.test.ts).
    const forwarded: { [K in keyof Required<MnemoHostConfig>]: MnemoHostConfig[K] | undefined } = {
      theme: d.theme, lang: d.lang, tokens: d.tokens, zoom: d.zoom, version: d.version, update: d.update,
      assistantName: d.assistantName,
    };
    // Unread fields travel as undefined, as they always did.
    cb?.(forwarded as MnemoHostConfig);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

/**
 * Subscribes to the orb's state. The host posts it at every change and again
 * at every new turn, so the same value can arrive twice: treat it as a level,
 * not an event. A late `false` is always safe. The host releases the state on
 * its own after a while without news, so a cartridge is never left lowered.
 * Returns an unsubscribe.
 *
 * @example
 * onOrbState(({ active }) => setDucked(active));
 */
export function onOrbState(cb: (state: MnemoOrbState) => void): () => void {
  const listener = (event: MessageEvent) => {
    // SECURITY: only the host frame (our parent) speaks for the orb.
    if (event.source !== window.parent) return;
    const d = event.data;
    if (!d || d.type !== 'MNEMO_ORB_STATE') return;
    cb({ active: d.active === true });
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}
