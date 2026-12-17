// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webPrereq — is web search actually able to run, not merely configured?
 *
 * `webConfigured` answers a narrower question than it looks: enabled, and a URL
 * (or a Jina key) is filled in. The SearXNG provider then needs two more things
 * nobody is holding: the Docker daemon up, and our container running. Turn web
 * search on, forget Docker, and the first question is the one that tells you —
 * after the wait, as an error, with the answer already lost.
 *
 * This module turns the container probe into a verdict that can be shown BEFORE
 * a question is asked. The interpretation is pure so the cases that matter —
 * above all the ones where nothing may be claimed — are testable.
 *
 * @module chat/webPrereq
 */

/** Mirrors main/web/searxngContainer: DockerState + ContainerState. */
export interface SearxngStatus {
  docker: 'no-cli' | 'no-daemon' | 'ready';
  container: 'absent' | 'stopped' | 'running';
  url?: string;
}

export type WebPrereqVerdict =
  /** Web search can run right now. */
  | 'ok'
  /** No `docker` binary — Docker Desktop has to be installed, which we cannot do. */
  | 'docker-missing'
  /** Docker is installed but the daemon is down — one click, in Docker Desktop. */
  | 'docker-stopped'
  /** Daemon up, our container absent or stopped — one click, right here. */
  | 'container-stopped'
  /** The Hermes provider is chosen but Hermes is not installed — Settings → Web installs it. */
  | 'hermes-missing'
  /**
   * The probe did not answer. NOT a failure: `docker info` can time out on a
   * machine that is merely busy, and announcing "Docker is not running" on the
   * strength of a question nobody answered invents the outage it reports.
   */
  | 'unknown';

export interface WebPrereqInput {
  /** Which provider the config selects. */
  provider: string | null;
  /** SearXNG container probe result — null when it failed or has not run. */
  status: SearxngStatus | null;
  /** Hermes provider only: is Hermes installed? null = not measured. */
  hermesInstalled?: boolean | null;
}

/**
 * The verdict.
 *
 * Jina is a hosted API: its only prerequisite is the key, which `webConfigured`
 * already covers, so Docker must never be mentioned to a Jina user. Same for an
 * unknown provider — silence beats a guess.
 */
export function interpretWebPrereq({ provider, status, hermesInstalled }: WebPrereqInput): WebPrereqVerdict {
  // Hermes: only a MEASURED absence warns. An unanswered probe says nothing.
  if (provider === 'hermes') return hermesInstalled === false ? 'hermes-missing' : hermesInstalled ? 'ok' : 'unknown';
  if (provider !== 'searxng') return 'ok';
  if (status === null) return 'unknown';
  if (status.docker === 'no-cli') return 'docker-missing';
  if (status.docker === 'no-daemon') return 'docker-stopped';
  return status.container === 'running' ? 'ok' : 'container-stopped';
}

/** Verdicts the user can resolve from the notice itself, with one click. */
export function isStartable(v: WebPrereqVerdict): boolean {
  return v === 'container-stopped';
}

/** Verdicts worth interrupting for. 'unknown' is deliberately not one of them. */
export function shouldWarn(v: WebPrereqVerdict): boolean {
  return v === 'docker-missing' || v === 'docker-stopped' || v === 'container-stopped' || v === 'hermes-missing';
}

// ── Probe cache ─────────────────────────────────────────────────────────────
//
// `web:searxngStatus` shells out to `docker info` and `docker ps`, each with a
// 15s ceiling. Every open chat mounts this, and the state changes only when a
// human starts or stops something — so one probe is shared across widgets and
// held briefly. Explicitly invalidated after a start, where staleness would
// show the warning we just resolved.

const TTL_MS = 20_000;
let cached: { value: SearxngStatus | null; at: number } | null = null;
let inFlight: Promise<SearxngStatus | null> | null = null;

/** Drop the cached probe — call after anything that changes the container. */
export function invalidateWebPrereqCache(): void {
  cached = null;
}

/**
 * Probe the container, at most once per TTL across every caller.
 *
 * @param now - injectable clock, for the tests
 * @returns the status, or null when it could not be read (never a fabricated one)
 */
export async function probeSearxngStatus(now: () => number = Date.now): Promise<SearxngStatus | null> {
  if (cached && now() - cached.at < TTL_MS) return cached.value;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const res = await window.mnemo.web.searxngStatus();
      const value = res?.success && res.data ? (res.data as SearxngStatus) : null;
      cached = { value, at: now() };
      return value;
    } catch (err) {
      console.warn('[webPrereq] container probe failed:', err);
      // Cached as null so a machine without Docker does not re-shell every
      // few seconds — "could not read" is itself worth remembering briefly.
      cached = { value: null, at: now() };
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
