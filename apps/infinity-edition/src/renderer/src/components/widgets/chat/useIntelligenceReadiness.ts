// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useIntelligenceReadiness — gathers the probes behind the first-run chat gate.
 *
 * Read-only, four bridges, no hot path: cloud key status, installed local chat
 * models, the sponsored credit balance, and physical RAM (for the local-model
 * door). Every failure is carried as `null` — the interpretation of what may be
 * SAID about a silent probe lives in intelligenceReadiness, deliberately pure.
 *
 * Refreshes on 'mnemo:modelChanged' and when the window regains focus, so
 * wiring a key in Settings and coming back retires the gate without a restart.
 * The credit balance is the exception: main owns it and pushes it
 * (`useCreditBalance`, doc 284 §10 line 3), so focus no longer asks the gate;
 * a pushed balance re-reads the verdict with the probes already gathered.
 *
 * @module chat/useIntelligenceReadiness
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEV_FLAG_NO_INTELLIGENCE, useDevFlag } from '../../../lib/devMode';
import { useCreditBalance } from '../../../hooks/useCreditBalance';
import {
  hasEverBeenReady,
  interpretReadiness,
  markEverReady,
  recommendLocalModel,
  remainingUsdMicro,
  type CreditProbe,
  type ReadinessVerdict,
  type RegistryChatModel,
} from './intelligenceReadiness';

export interface IntelligenceReadiness {
  verdict: ReadinessVerdict | 'loading';
  /** Remaining sponsored credit in micro-USD — null when the balance is unknown. */
  creditUsdMicro: number | null;
  /** Best local chat model this machine can host, or null when unclaimable. */
  localSuggestion: ReturnType<typeof recommendLocalModel>;
  /** True while this install has never had a working route (first-run window). */
  firstRun: boolean;
  /** True when the dev flag forces this state — the card must SAY so on screen. */
  simulated: boolean;
  refresh: () => void;
}

/** What one gather found, kept so a pushed balance can be read against it. */
interface GatheredProbes {
  cloudProviders: string[] | null;
  vertexConfigured: boolean;
  readyLocalModels: number | null;
  localSuggestion: ReturnType<typeof recommendLocalModel>;
}

export function useIntelligenceReadiness(): IntelligenceReadiness {
  const [verdict, setVerdict] = useState<ReadinessVerdict | 'loading'>('loading');
  const [creditUsdMicro, setCreditUsdMicro] = useState<number | null>(null);
  const [localSuggestion, setLocalSuggestion] =
    useState<ReturnType<typeof recommendLocalModel>>(null);
  // Read once at mount: the latch flips to "seen" mid-session the moment a route
  // works, and the card must disappear then — but it must not REAPPEAR later in
  // the same session, which reading it live on every render would allow.
  const [firstRun, setFirstRun] = useState(() => !hasEverBeenReady());
  const aliveRef = useRef(true);
  // 🪤 Raised in the body, not only lowered in the cleanup: written the short
  // way this is a ONE-WAY switch, and any re-run of the effect (a hot reload,
  // a future StrictMode) leaves it false forever, after which every async
  // result is dropped in silence. Cost a night in the image studio, 2026-08-27.
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  /** Mirrors `firstRun` for the listeners, which close over their first value. */
  const firstRunRef = useRef(firstRun);
  firstRunRef.current = firstRun;
  /** Dev mode: draw the first-run gate on a machine that is already configured. */
  const simulateNone = useDevFlag(DEV_FLAG_NO_INTELLIGENCE);
  const simulateRef = useRef(simulateNone);
  simulateRef.current = simulateNone;

  // The balance as main pushes it. Subscribed only while the gate can still
  // show: a settled install pays for no snapshot, exactly as it pays no probe.
  const balance = useCreditBalance(firstRun || simulateNone);
  /** The four local probes from the last gather; null until one finished. */
  const [probes, setProbes] = useState<GatheredProbes | null>(null);

  const gather = useCallback(async () => {
    const model = window.mnemo.model as unknown as {
      getCloudKeyStatus(): Promise<{ providers?: string[]; serviceAccountJsonPath?: string | null }>;
      getInstalled(): Promise<Array<{ id: string; task?: string }>>;
      getRegistry(): Promise<RegistryChatModel[]>;
      isReady(id: string): Promise<boolean>;
      getSystemRam(): Promise<{ totalGb: number; freeGb: number }>;
    };

    // null on rejection, everywhere. `[]` would be a claim we did not measure.
    const [keyStatus, installed, registry, ram] = await Promise.all([
      model.getCloudKeyStatus().catch(() => null),
      model.getInstalled().catch(() => null),
      model.getRegistry().catch(() => null),
      model.getSystemRam().catch(() => null),
    ]);
    if (!aliveRef.current) return;

    // A local model counts only if its GGUF is actually on disk.
    let readyLocalModels: number | null = null;
    if (installed !== null) {
      const chat = installed.filter(m => !m.task || m.task === 'llm' || m.task === 'chat');
      const flags = await Promise.all(
        chat.map(m => model.isReady(m.id).catch(() => null)),
      );
      if (!aliveRef.current) return;
      // One unreadable readiness check poisons the count: "3 installed, 1 unknown"
      // cannot be reported as a number of usable models.
      readyLocalModels = flags.some(f => f === null) ? null : flags.filter(Boolean).length;
    }

    setProbes({
      cloudProviders: keyStatus ? (keyStatus.providers ?? []) : null,
      vertexConfigured: !!keyStatus?.serviceAccountJsonPath,
      readyLocalModels,
      localSuggestion: recommendLocalModel(registry, ram ? ram.freeGb : null),
    });
  }, []);

  // The verdict needs both halves: the probes gathered here and the balance
  // main pushed. It waits for both (still 'loading'), then follows either.
  useEffect(() => {
    if (!probes || balance.loading) return;
    const credits: CreditProbe = balance.data && !balance.error
      ? {
          kind: 'account',
          status: balance.data.status,
          grantedUsdMicro: balance.data.grantedUsdMicro,
          usedUsdMicro: balance.data.usedUsdMicro,
        }
      : { kind: 'unreadable' };

    const next = interpretReadiness({
      cloudProviders: probes.cloudProviders,
      vertexConfigured: probes.vertexConfigured,
      readyLocalModels: probes.readyLocalModels,
      credits,
    });

    setVerdict(next);
    setCreditUsdMicro(remainingUsdMicro(credits));
    setLocalSuggestion(probes.localSuggestion);
    if (next === 'ready') { markEverReady(); setFirstRun(false); }
  }, [probes, balance]);

  useEffect(() => {
    // An install that has already had a working route can never show the gate
    // again, so it must not pay for a single probe — not at mount, not on focus.
    // Every chat widget mounts this hook; without the latch check, opening three
    // chats would re-run five bridges each, forever, to answer a settled question.
    // …but the dev flag needs them anyway: the simulated card still shows this
    // machine's real memory reading, so the local-model door can be judged on
    // what it will actually say to a user.
    if (!firstRunRef.current && !simulateRef.current) return;
    const run = () => {
      if (!firstRunRef.current && !simulateRef.current) return;
      gather().catch(err => console.error('[useIntelligenceReadiness] probe failed:', err));
    };
    run();
    // A key wired in Settings, a model loaded — both come back through one of
    // these two, so the gate retires itself without a restart. A top-up comes
    // back through the pushed balance instead.
    window.addEventListener('mnemo:modelChanged', run);
    window.addEventListener('focus', run);
    return () => {
      window.removeEventListener('mnemo:modelChanged', run);
      window.removeEventListener('focus', run);
    };
    // simulateNone re-arms the probes the moment the dev toggle flips on.
  }, [gather, simulateNone]);

  const refresh = useCallback(() => {
    gather().catch(err => console.error('[useIntelligenceReadiness] refresh failed:', err));
    // The balance is main's: a fresh read reaches the gate now and comes back
    // through the push, to this card and every other screen.
    void window.mnemo.credits.status({ fresh: true })
      .catch((err: unknown) => console.warn('[useIntelligenceReadiness] balance refresh failed:', err));
  }, [gather]);

  // The dev override is applied HERE, at the boundary, and only to what is drawn:
  // the probes above ran for real, the latch above was written (or not) for real.
  // Turning the flag off returns the exact state that was there before it.
  // `simulated` travels with the forced state itself, so the on-screen marker
  // can never claim "dev" on a real first run or stay silent on a forced one.
  if (simulateNone) {
    return {
      verdict: 'none', creditUsdMicro: null, localSuggestion,
      firstRun: true, simulated: true, refresh,
    };
  }
  return { verdict, creditUsdMicro, localSuggestion, firstRun, simulated: false, refresh };
}
