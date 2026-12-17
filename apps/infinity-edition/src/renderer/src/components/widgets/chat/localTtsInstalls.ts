// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localTtsInstalls — the live progress of a voice install, kept OUTSIDE React.
 *
 * The install itself runs in MAIN and survives everything the renderer does. The
 * Settings card, however, used to subscribe to `tts:localProgress` from inside
 * the async function that started the download — so the subscription lived and
 * died with that one call, on that one mount. Change settings page and come
 * back: the new card had no listener and no state, and offered to download a
 * 2.3 GB torch that was already 13% of the way in. The header showed it the
 * whole time, because the header reads a global activity bus.
 *
 * So the state belongs where the component isn't: a module-level store with one
 * subscription for the whole session. Same shape as `lib/devMode` — a tiny store
 * plus a hook that re-renders its readers.
 *
 * A full renderer reload empties the store — every pushed event before it is
 * simply gone. So the first subscriber also ASKS main (`tts:localJobs`), which
 * is the only thing that outlives the reload and knows where the download is.
 *
 * @module widgets/chat/localTtsInstalls
 */
import { useEffect, useState } from 'react';

export interface LocalTtsInstall {
  engine: string;
  pct: number;
  stage?: string;
}

/** At most one at a time — that is what the Settings row's guards enforce. */
let current: LocalTtsInstall | null = null;
const listeners = new Set<() => void>();
let subscribed = false;

function notify(): void {
  for (const l of listeners) l();
}

/**
 * Attach the single session-wide progress listener, once.
 *
 * Never detached: it belongs to the session, not to a mount, which is the whole
 * point. One listener on a channel main pushes to anyway costs nothing.
 */
function subscribeOnce(): void {
  if (subscribed) return;
  subscribed = true;
  try {
    window.mnemo.tts.onLocalProgress(({ engine, data }) => {
      const d = data as { progress?: number; stage?: string; voiceId?: string } | undefined;
      // A single Piper VOICE download reports on this same channel with a
      // voiceId. It is its own job in main and must not read as progress on the
      // engine install itself.
      if (!d || d.voiceId !== undefined || typeof d.progress !== 'number') return;
      current = { engine, pct: Math.round(d.progress), stage: d.stage };
      notify();
    });
  } catch (err) {
    // Without the bridge there is no progress to show — but the card must still
    // render, and main stays the authority on what is installed.
    console.warn('[tts] cannot subscribe to install progress:', err);
  }
  void seedFromMain();
}

/**
 * Ask main what is already running. Only for the reload case, so it never
 * overwrites a live value: by the time the answer comes back a pushed event may
 * already have landed, and that one is newer than this snapshot.
 *
 * A single Piper VOICE download (`piper-voice:<id>`) is its own job and is not
 * an engine install — same exclusion as the event path.
 */
async function seedFromMain(): Promise<void> {
  try {
    const res = await window.mnemo.tts.localJobs();
    if (current !== null) return;
    const job = res?.data?.jobs?.find(j => !j.key.startsWith('piper-voice:'));
    if (!job) return;
    current = { engine: job.key, pct: Math.round(job.pct), stage: job.stage };
    notify();
  } catch (err) {
    // Nothing to seed from is not an error state — the next pushed tick fixes it.
    console.warn('[tts] cannot read the running installs from main:', err);
  }
}

/** Called when an install starts, so the card shows 0% before the first tick. */
export function beginLocalTtsInstall(engine: string): void {
  subscribeOnce();
  current = { engine, pct: 0 };
  notify();
}

/** Called when the install settles — finished, failed or cancelled. */
export function endLocalTtsInstall(engine: string): void {
  if (current?.engine !== engine) return;
  current = null;
  notify();
}

export function getLocalTtsInstall(): LocalTtsInstall | null {
  return current;
}

/**
 * The install in flight, if any. Subscribing on MOUNT is the fix: a card opened
 * midway through a download picks up the very next tick instead of offering to
 * start it over.
 */
export function useLocalTtsInstall(): LocalTtsInstall | null {
  const [state, setState] = useState<LocalTtsInstall | null>(getLocalTtsInstall);
  useEffect(() => {
    subscribeOnce();
    const handler = () => setState(getLocalTtsInstall());
    listeners.add(handler);
    handler();                       // catch anything that landed before this mount
    return () => { listeners.delete(handler); };
  }, []);
  return state;
}

/**
 * Test seam — the store is module state, and each test needs it empty.
 * Also re-arms the once-only subscription, so a test can observe it being made.
 * Never called in the app: there, subscribing twice would double every event.
 */
export function resetLocalTtsInstalls(): void {
  current = null;
  listeners.clear();
  subscribed = false;
}
