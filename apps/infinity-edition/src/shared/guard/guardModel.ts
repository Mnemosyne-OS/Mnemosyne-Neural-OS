// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guard/guardModel.ts — the pure half of the Guard mode (doc 152).
 *
 * Settings, the send ceiling, the retention rule and the bounds on what the
 * renderer may hand over. No electron, no fs: everything here is decided from
 * its arguments, so the rules that keep the Guard honest are tested without a
 * window, a disk or a network.
 *
 * ⚠️ The renderer mirrors `GuardSettings`, `GuardState` and `GuardIncidentView`
 * by hand in `types/global.d.ts` (the renderer cannot import from main).
 *
 * @module guard/guardModel
 */

// ── Settings ────────────────────────────────────────────────────────────────

/** What a calibration MEASURED (doc 152 §4.1). Never a chosen number. */
export interface GuardCalibration {
  /** p95 of the room's RMS over the calibration, in dBFS. */
  floorDb: number;
  /** Loudest window heard during the calibration, in dBFS. */
  peakDb: number;
  /** ISO date of the calibration. */
  at: string;
  /** Label of the microphone it was measured on, or null when unnamed. */
  device: string | null;
}

export interface GuardSettings {
  calibration: GuardCalibration | null;
  /** Threshold = floor + margin, in dB. */
  marginDb: number;
  /** Time above the threshold, within one second, that makes a trigger. */
  minAboveMs: number;
  /** The exit delay between the arming gesture and the armed state. */
  exitDelayS: number;
  /** Speak a sentence on a trigger. ON by default. */
  announce: boolean;
  /** Which sentence: a preset the app writes in its language, or the person's own. */
  announcePreset: GuardMessagePreset;
  /** The person's own sentence, used when the preset is `custom`. */
  announceText: string;
  /** Show a full-screen alert on a trigger. ON by default. */
  alertModal: boolean;
  alertPreset: GuardMessagePreset;
  /** The person's own title and text, used when the preset is `custom`. */
  alertTitle: string;
  alertText: string;
  /** Days an incident is kept on disk, unless marked "keep". */
  retentionDays: number;
  // ── Sentinel with a face (doc 152 §21) ──
  /** The avatar that watches; null = the one the active desktop wears. */
  avatarId: string | null;
  /** Cover every board window with the Sentinel screen while armed. ON by default. */
  screen: boolean;
  /** What the screen does on a trigger. */
  effect: GuardEffect;
  /** The move the avatar plays on a trigger. */
  expression: GuardExpression;
  /** A synthesized two-tone siren on a real trigger (never in a rehearsal). OFF by default. */
  siren: boolean;
  /** Armed = locked: only a verified unlock (code or biometric) disarms (§21.6). */
  lock: boolean;
  /** With the lock: how long a send waits for a verified unlock (§21.6). */
  entryDelayS: number;
  /** Keep the camera open while armed: motion triggers, an incident carries a clip (§21.5). */
  video: boolean;
  motionSensitivity: GuardMotionSensitivity;
  /** Length of the video clip of an incident. */
  videoClipS: number;
  /** The Sentinel screen on every display, a light window where the board has none (§21.7). */
  allScreens: boolean;
}

export const GUARD_EFFECTS = ['none', 'pulse', 'alarm', 'scan'] as const;
export type GuardEffect = typeof GUARD_EFFECTS[number];
export const GUARD_EXPRESSIONS = ['none', 'anger', 'surprise', 'fear', 'amused'] as const;
export type GuardExpression = typeof GUARD_EXPRESSIONS[number];
export const MOTION_SENSITIVITIES = ['low', 'medium', 'high'] as const;
export type GuardMotionSensitivity = typeof MOTION_SENSITIVITIES[number];
export const ENTRY_DELAYS_S = [0, 15, 30, 60] as const;
/** The lock code's length bounds (guardLock hashes it; the page checks the same pair). */
export const LOCK_CODE_MIN = 4;
export const LOCK_CODE_MAX = 32;
export const VIDEO_CLIP_S = [10, 20, 30] as const;
/** The avatar store's own id shape (renderer `useAvatars`): main keeps the id and nothing else. */
const AVATAR_ID_RE = /^avatar-[a-z0-9-]{1,40}$/;

/** Bounds of the settings the page offers; main clamps to the same pairs. */
export const MARGIN_DB = { min: 6, max: 30, def: 15 } as const;
// Field 2026-10-14: a clap or a slammed door lasts 50-150 ms, so 400 ms by default caught none.
export const MIN_ABOVE_MS = { min: 100, max: 2000, def: 200 } as const;
export const EXIT_DELAYS_S = [30, 60, 120] as const;
export const RETENTION_DAYS = [1, 7, 30] as const;

/**
 * The tone of what Sentinel says and shows to whoever is in the room. Tony
 * asked for both on 2026-10-14: some people want something fun, others serious.
 * The words of a preset live in the locales, so they follow the app's language.
 */
export const GUARD_MESSAGE_PRESETS = ['serious', 'firm', 'fun', 'custom'] as const;
export type GuardMessagePreset = typeof GUARD_MESSAGE_PRESETS[number];
export const ANNOUNCE_MAX = 200;
export const ALERT_TITLE_MAX = 80;
export const ALERT_TEXT_MAX = 300;

export const DEFAULT_GUARD_SETTINGS: GuardSettings = {
  calibration: null,
  marginDb: MARGIN_DB.def,
  minAboveMs: MIN_ABOVE_MS.def,
  exitDelayS: 60,
  announce: true,
  announcePreset: 'serious',
  announceText: '',
  alertModal: true,
  alertPreset: 'serious',
  alertTitle: '',
  alertText: '',
  retentionDays: 7,
  avatarId: null,
  screen: true,
  effect: 'pulse',
  expression: 'anger',
  siren: false,
  lock: false,
  entryDelayS: 30,
  video: false,
  motionSensitivity: 'medium',
  videoClipS: 10,
  allScreens: true,
};

/** A person's own text: control characters out, trimmed, bounded. */
function ownText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max);
}

function clampInt(raw: unknown, lo: number, hi: number, def: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return def;
  return Math.min(hi, Math.max(lo, Math.round(raw)));
}

function oneOfStr<T extends string>(raw: unknown, allowed: readonly T[], def: T): T {
  return allowed.includes(raw as T) ? (raw as T) : def;
}

function oneOf<T extends number>(raw: unknown, allowed: readonly T[], def: T): T {
  return allowed.includes(raw as T) ? (raw as T) : def;
}

/** A dBFS level the microphone can actually report: finite, at most 0. */
function isLevel(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw <= 0 && raw >= -160;
}

/**
 * A calibration is kept only when it is a MEASUREMENT.
 *
 * 🎭 A silent track (every window at −∞, so no finite level) or a floor above
 * the peak is refused, never stored as a floor of zero: a threshold built on
 * nothing triggers on nothing or on everything.
 */
export function normaliseCalibration(raw: unknown): GuardCalibration | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isLevel(r.floorDb) || !isLevel(r.peakDb) || r.floorDb > r.peakDb) return null;
  if (typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at))) return null;
  const device = typeof r.device === 'string' && r.device.trim() ? r.device.trim().slice(0, 200) : null;
  return { floorDb: r.floorDb, peakDb: r.peakDb, at: r.at, device };
}

/** Rebuilt field by field: nothing the renderer sends is written through. */
export function normaliseGuardSettings(raw: unknown): GuardSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    calibration: normaliseCalibration(r.calibration),
    marginDb: clampInt(r.marginDb, MARGIN_DB.min, MARGIN_DB.max, MARGIN_DB.def),
    minAboveMs: clampInt(r.minAboveMs, MIN_ABOVE_MS.min, MIN_ABOVE_MS.max, MIN_ABOVE_MS.def),
    exitDelayS: oneOf(r.exitDelayS, EXIT_DELAYS_S, 60),
    // Only an explicit false turns the announcement off: it is ON by default.
    announce: r.announce !== false,
    announcePreset: oneOfStr(r.announcePreset, GUARD_MESSAGE_PRESETS, 'serious'),
    announceText: ownText(r.announceText, ANNOUNCE_MAX),
    alertModal: r.alertModal !== false,
    alertPreset: oneOfStr(r.alertPreset, GUARD_MESSAGE_PRESETS, 'serious'),
    alertTitle: ownText(r.alertTitle, ALERT_TITLE_MAX),
    alertText: ownText(r.alertText, ALERT_TEXT_MAX),
    retentionDays: oneOf(r.retentionDays, RETENTION_DAYS, 7),
    avatarId: typeof r.avatarId === 'string' && AVATAR_ID_RE.test(r.avatarId) ? r.avatarId : null,
    // ON by default: only an explicit false hides the screen.
    screen: r.screen !== false,
    effect: oneOfStr(r.effect, GUARD_EFFECTS, 'pulse'),
    expression: oneOfStr(r.expression, GUARD_EXPRESSIONS, 'anger'),
    // OFF by default: only an explicit true sounds a siren, opens the camera or locks.
    siren: r.siren === true,
    lock: r.lock === true,
    entryDelayS: oneOf(r.entryDelayS, ENTRY_DELAYS_S, 30),
    video: r.video === true,
    motionSensitivity: oneOfStr(r.motionSensitivity, MOTION_SENSITIVITIES, 'medium'),
    videoClipS: oneOf(r.videoClipS, VIDEO_CLIP_S, 10),
    allScreens: r.allScreens !== false,
  };
}

/** The level a trigger needs, or null while nothing has been measured. */
export function thresholdDb(s: GuardSettings): number | null {
  return s.calibration ? s.calibration.floorDb + s.marginDb : null;
}

// ── State ───────────────────────────────────────────────────────────────────

export type GuardPhase = 'disarmed' | 'exit' | 'armed';

/** Why the Guard was disarmed. Every one of them is said on Telegram (§3.3). */
export type DisarmCause = 'click' | 'voice' | 'mic';
/** The causes a renderer may ask for. ⛔ Never `code` nor `biometric`: those only main decides. */
export const DISARM_CAUSES: readonly DisarmCause[] = ['click', 'voice', 'mic'];
/** A disarm main itself verified: the lock's code or the platform's biometric (§21.6). */
export type VerifiedCause = 'code' | 'biometric';

/** What opened an incident: the ears, the eyes, or a hand on the locked screen (§21.5, §21.6). */
export const TRIGGER_SOURCES = ['sound', 'motion', 'touch'] as const;
export type GuardTriggerSource = typeof TRIGGER_SOURCES[number];

/** Whether Telegram can carry an incident, and if not, what is missing. */
export type TelegramReadiness = 'ready' | 'no-assistant' | 'no-bot' | 'no-home';

export interface GuardSendResult {
  at: string;
  ok: boolean;
  /** Error code when `ok` is false. */
  error?: string;
}

export interface GuardState {
  phase: GuardPhase;
  /** A rehearsal detects and stores, never sends nor announces (§4.5). */
  rehearsal: boolean;
  /** ISO time of the arming gesture (exit) or of the armed state. */
  since: string | null;
  /** ISO time the exit delay ends; null outside the exit phase. */
  exitEndsAt: string | null;
  telegram: TelegramReadiness;
  cameraAllowed: boolean;
  lastSend: GuardSendResult | null;
  /** Incidents stored since the Guard was armed. */
  incidents: number;
  /** A window of the app is making sound (chime, cartridge, voice): the detector is deaf. */
  appAudible: boolean;
  /** Locked (§21.6): only a verified unlock disarms. */
  locked: boolean;
  /** Locked and the microphone lost: still armed, watching without sound (camera, touches). Tony, 2026-11-06. */
  earless: boolean;
  /** Too many wrong codes: no try before this ISO time. */
  unlockBlockedUntil: string | null;
  /** The displays left to right, added by the handlers for the reaction's wave (§21.7). */
  screens?: { x: number; width: number }[];
}

/**
 * Telegram readiness from the assistant's `.env`, the same source and the
 * same two keys as the nightly watches (`hermesWatches.telegramDeliverable`).
 */
export function telegramReadiness(home: string | null, env: Record<string, string> | null): TelegramReadiness {
  if (!home || !env) return 'no-assistant';
  if (!env.TELEGRAM_BOT_TOKEN) return 'no-bot';
  if (!env.TELEGRAM_HOME_CHANNEL) return 'no-home';
  return 'ready';
}

// ── The send ceiling ────────────────────────────────────────────────────────

/** Incidents sent per sliding hour; past it they stay on the computer (§5.4). */
export const SENDS_PER_HOUR = 6;
const HOUR_MS = 3_600_000;

/**
 * Whether one more incident may be sent at `now`, given the times the
 * previous ones were sent. A sliding hour, so a burst at :59 and another at
 * :01 still count together.
 */
export function underCeiling(sentAt: readonly number[], now: number, max = SENDS_PER_HOUR): boolean {
  return sentAt.filter(t => now - t < HOUR_MS && t <= now).length < max;
}

// ── Incidents from the renderer ─────────────────────────────────────────────

/** 16 kHz mono s16le: what `tapStream` hands over, once converted. */
export const CLIP_RATE = 16_000;
/** 60 s at most: the doc says 10 s before + 15 s after, with room to spare. */
export const MAX_CLIP_BYTES = 60 * CLIP_RATE * 2;
export const MAX_PHOTOS = 2;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
/** The video clip of an incident (doc 152 §21.5); Telegram's bots take 50 MB, we keep half. */
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export type GuardVideoKind = 'mp4' | 'webm';
const MAX_TEXT = 400;

export interface GuardTrigger {
  /** ms since the incident started. */
  atMs: number;
  peakDb: number;
  aboveMs: number;
}

export interface GuardIncidentInput {
  /** Epoch ms of the first trigger. */
  startedAt: number;
  peakDb: number;
  triggers: GuardTrigger[];
  /** 16 kHz mono s16le, little endian. May be empty when the mic gave nothing. */
  pcm: Uint8Array;
  /** Where the first trigger sits in the clip, in ms. */
  triggerOffsetMs: number;
  photos: Uint8Array[];
  /** Why there is no photo, when there is none (said in the caption). */
  photoNote: string | null;
  /** The Telegram caption, written by the renderer in the app's language. */
  caption: string;
  /** What opened the incident; `sound` when absent. */
  source: GuardTriggerSource;
  /** The video clip, when the camera watched and the clip is what it claims to be. */
  video: { bytes: Uint8Array; kind: GuardVideoKind } | null;
  /** Why a clip that was sent along was dropped (the incident itself is kept), or null. */
  videoNote: 'VIDEO_TOO_LARGE' | 'BAD_VIDEO' | null;
}

/** A bounded line of text, or the fallback. */
export function boundedText(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const t = raw.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
  return t ? t.slice(0, MAX_TEXT) : fallback;
}

function toBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return null;
}

/** JPEG starts with FF D8 FF. Anything else is not a photo the Guard took. */
export function isJpeg(b: Uint8Array): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** What a clip IS, read from its first bytes: MP4 says `ftyp` at 4, WebM starts with the EBML id. */
export function videoKind(b: Uint8Array): GuardVideoKind | null {
  if (b.length > 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'mp4';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return null;
}

/**
 * The clip of an incident. 🎭 A bad or oversized clip never costs the
 * incident: the sound and the photos still go, and the record says why the
 * video did not.
 */
function parseVideo(raw: unknown): Pick<GuardIncidentInput, 'video' | 'videoNote'> {
  if (raw == null) return { video: null, videoNote: null };
  const bytes = toBytes((raw as { bytes?: unknown }).bytes);
  if (!bytes) return { video: null, videoNote: 'BAD_VIDEO' };
  if (bytes.length > MAX_VIDEO_BYTES) return { video: null, videoNote: 'VIDEO_TOO_LARGE' };
  const kind = videoKind(bytes);
  return kind ? { video: { bytes, kind }, videoNote: null } : { video: null, videoNote: 'BAD_VIDEO' };
}

export type IncidentParse = { ok: true; incident: GuardIncidentInput } | { ok: false; error: string };

/**
 * Checks what the renderer reports. Every bound is a refusal with a name,
 * never a silent trim: a clip cut without saying so reads as "the intruder
 * stopped talking".
 */
export function parseIncident(raw: unknown, now: number): IncidentParse {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'BAD_INCIDENT' };
  const r = raw as Record<string, unknown>;
  const startedAt = r.startedAt;
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt > now + 60_000 || startedAt < now - 3_600_000) {
    return { ok: false, error: 'BAD_TIME' };
  }
  if (!isLevel(r.peakDb)) return { ok: false, error: 'BAD_LEVEL' };
  const pcm = toBytes(r.pcm);
  if (!pcm) return { ok: false, error: 'BAD_CLIP' };
  if (pcm.length > MAX_CLIP_BYTES) return { ok: false, error: 'CLIP_TOO_LONG' };
  if (pcm.length % 2 !== 0) return { ok: false, error: 'BAD_CLIP' };
  const photos = readIncidentPhotos(r);
  if (!Array.isArray(photos)) return photos;
  const triggers = readIncidentTriggers(r);
  const offset = typeof r.triggerOffsetMs === 'number' && Number.isFinite(r.triggerOffsetMs) && r.triggerOffsetMs >= 0
    ? Math.round(r.triggerOffsetMs) : 0;
  return {
    ok: true,
    incident: {
      startedAt,
      peakDb: r.peakDb,
      triggers,
      pcm,
      triggerOffsetMs: offset,
      photos,
      photoNote: r.photoNote == null ? null : boundedText(r.photoNote, ''),
      caption: boundedText(r.caption, `Sentinel: noise detected at ${new Date(startedAt).toISOString()}`),
      source: oneOfStr(r.source, TRIGGER_SOURCES, 'sound'),
      ...parseVideo(r.video),
    },
  };
}

/** The photos, each a JPEG within its size, or the refusal of the first that is not. */
function readIncidentPhotos(r: Record<string, unknown>): Uint8Array[] | IncidentParse {
  const rawPhotos = Array.isArray(r.photos) ? r.photos : [];
  if (rawPhotos.length > MAX_PHOTOS) return { ok: false, error: 'TOO_MANY_PHOTOS' };
  const photos: Uint8Array[] = [];
  for (const p of rawPhotos) {
    const b = toBytes(p);
    if (!b || !isJpeg(b)) return { ok: false, error: 'BAD_PHOTO' };
    if (b.length > MAX_PHOTO_BYTES) return { ok: false, error: 'PHOTO_TOO_LARGE' };
    photos.push(b);
  }
  return photos;
}

/** The triggers that read clean, at most 500; the others are dropped. */
function readIncidentTriggers(r: Record<string, unknown>): GuardTrigger[] {
  return (Array.isArray(r.triggers) ? r.triggers : [])
    .slice(0, 500)
    .flatMap((t): GuardTrigger[] => {
      const o = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
      return typeof o.atMs === 'number' && Number.isFinite(o.atMs) && o.atMs >= 0
        && isLevel(o.peakDb)
        && typeof o.aboveMs === 'number' && Number.isFinite(o.aboveMs) && o.aboveMs >= 0
        ? [{ atMs: Math.round(o.atMs), peakDb: o.peakDb, aboveMs: Math.round(o.aboveMs) }]
        : [];
    });
}

// ── Retention ───────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
/** The journal carries no sound and no image, so it keeps a longer memory. */
export const JOURNAL_DAYS = 30;

/** Whether an incident is past its retention. A kept one never is. */
export function isExpired(startedAt: number, keep: boolean, now: number, days: number): boolean {
  if (keep) return false;
  if (!Number.isFinite(startedAt)) return false; // 🎭 an unreadable date is never "old"
  return now - startedAt > days * DAY_MS;
}

/** A folder name for an incident: sortable, filesystem-safe, unique per ms. */
export function incidentId(startedAt: number): string {
  return new Date(startedAt).toISOString().replace(/[:.]/g, '-');
}

/** Only ids this module makes reach a path. */
export function isIncidentId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(raw);
}

/** Files an incident may contain; a request for anything else is refused. */
export const INCIDENT_MEDIA = ['clip.wav', 'photo-1.jpg', 'photo-2.jpg', 'clip.mp4', 'clip.webm'] as const;
export type IncidentMedia = typeof INCIDENT_MEDIA[number];
