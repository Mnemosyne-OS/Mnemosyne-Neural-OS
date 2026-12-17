// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * micDevice — shared microphone input-device selection.
 *
 * Windows often exposes several audio inputs (real mic, webcam mic, "Stereo
 * Mix"…); the default isn't always the one with signal. The user picks one in
 * Settings → Voice; it's persisted and used by both the level test and the real
 * recorder.
 */
export const MIC_DEVICE_KEY = 'mnemo:mic_device';

export function readMicDeviceId(): string {
  try { return localStorage.getItem(MIC_DEVICE_KEY) ?? ''; } catch { return ''; }
}

export function writeMicDeviceId(id: string): void {
  try {
    if (id) localStorage.setItem(MIC_DEVICE_KEY, id);
    else localStorage.removeItem(MIC_DEVICE_KEY);
  } catch { /* ignore */ }
}

/** getUserMedia audio constraints honoring the saved device (else system default).
 *  Echo cancellation / noise suppression are on so the assistant doesn't pick up
 *  its own voice (essential for barge-in) and ignores steady room noise. */
export function micConstraints(): MediaStreamConstraints {
  const id = readMicDeviceId();
  const base: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  return { audio: id ? { ...base, deviceId: { exact: id } } : base };
}

/**
 * `base` plus the microphone picked in Settings → Voice, for a listener that
 * stays open all the time (the wake word).
 *
 * 🪤 Without it the wake word opened the Windows DEFAULT input. On a Bluetooth
 * headset that is its hands-free mic, and opening it switches the headset to
 * the hands-free profile: the assistant's voice then plays chopped and
 * compressed (field 2026-12-11, JBL headset). Picking the PC's mic in Settings
 * did not help, since this listener never read the choice.
 *
 * `ideal`, not `exact`: a headset that is unplugged must not stop the wake
 * word. The browser falls back to the default input.
 */
export function withChosenMic(base: MediaTrackConstraints, id = readMicDeviceId()): MediaTrackConstraints {
  return id ? { ...base, deviceId: { ideal: id } } : base;
}

/** List available microphones (labels require a prior permission grant). */
export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'audioinput');
  } catch {
    return [];
  }
}

// ── Who has the microphone open ─────────────────────────────────────────────
/**
 * One registry, because there are EIGHT doors to the microphone in this app:
 * dictation, the chat recorder, the two-track recorder, barge-in, the
 * conversation listener, the level test, the speaker check and the TTS output
 * check. An indicator wired to any one of them would be silent about the other
 * seven, and a light that is wrong once is a light nobody reads again.
 *
 * 🚨 It OBSERVES, it does not modify. An earlier version wrapped each track's
 * `stop()` so a caller could tear down the way it always did — which worked,
 * and replaced a spy that four test files hold a reference to, so
 * `expect(track.stop).toHaveBeenCalled()` started inspecting the wrapper. A
 * registry that rewrites objects it was only handed is a registry that will
 * surprise somebody again. So: `ended` when the track offers it, and a slow
 * sweep of `readyState` for the case that fires nothing — `stop()` is the one
 * thing everybody calls and the one thing that reports nothing.
 *
 * ⚠️ The sweep costs up to a second of a light that is still on after the
 * microphone closed. That is the right direction to be wrong in.
 */
export interface OpenMic {
  id: number;
  /** What asked for it, so the indicator can say WHO rather than just "on". */
  label: string;
  since: number;
}

/** How often the registry checks whether a track died without saying so. */
const SWEEP_MS = 1_000;

interface Entry extends OpenMic { tracks: MediaStreamTrack[] }

let entries: Entry[] = [];
let mics: OpenMic[] = [];
let nextId = 1;
let sweep: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

/** 🪤 The same array until something changes: `useSyncExternalStore` loops on a
 *  snapshot that is a fresh object every read. */
export function openMics(): OpenMic[] {
  return mics;
}

export function subscribeMics(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Drop whatever has ended, and publish if that changed anything. */
function prune(): void {
  const alive = entries.filter(e => e.tracks.some(t => t.readyState !== 'ended'));
  if (alive.length === entries.length) return;
  entries = alive;
  publish();
}

function publish(): void {
  mics = entries.map(({ id, label, since }) => ({ id, label, since }));
  // 🚨 Rule 13's cousin: the sweep only exists while something is open.
  if (entries.length === 0 && sweep !== null) { clearInterval(sweep); sweep = null; }
  if (entries.length > 0 && sweep === null) sweep = setInterval(prune, SWEEP_MS);
  for (const cb of listeners) cb();
}

/**
 * Open the microphone, and be counted.
 *
 * `micDoorDrift` refuses a raw `getUserMedia` anywhere else in the renderer, so
 * a ninth door cannot appear without the light learning about it.
 */
export async function openMic(
  label: string,
  constraints: MediaStreamConstraints = micConstraints(),
): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const tracks = stream.getTracks();
  entries = [...entries, { id: nextId++, label, since: Date.now(), tracks }];
  for (const track of tracks) {
    // Instant when the device offers it (unplugged, revoked). The sweep is the
    // floor under it, never the other way round.
    if (typeof track.addEventListener === 'function') {
      track.addEventListener('ended', prune);
    }
  }
  publish();
  return stream;
}

/** Fired by {@link cutAllMics}: whoever loops on the microphone stops looping. */
export const MICS_CUT_EVENT = 'mnemo:mics-cut';

/**
 * Cut every open microphone.
 *
 * ⚠️ It stops the TRACKS; whatever was reading them finds a dead stream and
 * stops on its own terms. It does not pretend to cancel a recording — the
 * recorder has its own stop button, and this is the panic lever next to the
 * light.
 *
 * It then fires {@link MICS_CUT_EVENT}: a door that reopens the microphone on
 * its own (the orb's continuous listen) stops instead of reopening it.
 */
export function cutAllMics(): number {
  const n = entries.length;
  for (const entry of entries) {
    for (const track of entry.tracks) {
      if (track.readyState !== 'ended') track.stop();
    }
  }
  // Swept at once rather than in a second: this one we DID cause.
  prune();
  // A door that reopens the microphone on its own (the orb's continuous
  // listen, doc 31 §14) must hear the lever, or it would reopen it a second later.
  window.dispatchEvent(new CustomEvent(MICS_CUT_EVENT));
  return n;
}

