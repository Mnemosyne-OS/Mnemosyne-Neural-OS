// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeGestures — the `gestures` block of a cartridge manifest, checked
 * the same way at install and at subscription (doc 106 §32).
 *
 * ⚠️ Import-free: the renderer bundles it (gestureClients.ts, the gesture
 * subscription), main reads it at install. One list, one check: two copies
 * would let an install accept what the subscription then refuses.
 *
 * @module shared/plugins/cartridgeGestures
 */

/** The gestures an app may take, in doc 106 §32.3's order. The OS gestures
 *  (move by the corner, full screen, close, the pad) are never in it. */
export const STANDARD_GESTURES = ['orbit', 'pan', 'depth', 'zoom', 'recenter', 'point', 'select', 'next', 'prev'] as const;
export type StandardGesture = typeof STANDARD_GESTURES[number];

/** The permission a cartridge declares to receive gestures. */
export const GESTURE_PERMISSION = 'gesture:receive';

/**
 * Check a declared `takes` list. An unknown name is refused, never dropped in
 * silence; `orbit` and `pan` together are refused, since they are the same
 * hand move (§32.3).
 */
export function validateTakes(raw: unknown): { ok: true; takes: StandardGesture[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'gestures.takes must be a list' };
  const takes: StandardGesture[] = [];
  for (const name of raw) {
    if (typeof name !== 'string' || !(STANDARD_GESTURES as readonly string[]).includes(name)) {
      return { ok: false, error: `unknown gesture: ${String(name)}` };
    }
    if (!takes.includes(name as StandardGesture)) takes.push(name as StandardGesture);
  }
  if (takes.includes('orbit') && takes.includes('pan')) {
    return { ok: false, error: 'orbit and pan are the same hand move: take one' };
  }
  return { ok: true, takes };
}

/**
 * An action of the app's own (doc 106 §32.2): the app names it, the person
 * teaches its pose in « Mes gestes », and the app receives `{ kind:
 * 'action', id }` when that pose is held.
 */
export interface ManifestGestureAction {
  id: string;
  /** The name shown in « Mes gestes », per language (`en`, `fr`, …). */
  label: Record<string, string>;
}

/** An action id: short, lower case, readable in a file. */
const ACTION_ID = /^[a-z0-9-]{1,32}$/;
/** At most this many actions per app: « Mes gestes » is a menu, not a list. */
export const MAX_APP_ACTIONS = 8;
const LABEL_MAX = 40;

/** Check a declared `actions` list. Absent = none. */
export function validateActions(raw: unknown): { ok: true; actions: ManifestGestureAction[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, actions: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'gestures.actions must be a list' };
  if (raw.length > MAX_APP_ACTIONS) return { ok: false, error: `gestures.actions holds more than ${MAX_APP_ACTIONS} actions` };
  const actions: ManifestGestureAction[] = [];
  for (const a of raw) {
    const o = (a ?? {}) as { id?: unknown; label?: unknown };
    if (typeof o.id !== 'string' || !ACTION_ID.test(o.id)) return { ok: false, error: `invalid action id: ${String(o.id)} (a-z, 0-9, -, up to 32)` };
    if (actions.some(x => x.id === o.id)) return { ok: false, error: `action declared twice: ${o.id}` };
    if (typeof o.label !== 'object' || o.label === null || Array.isArray(o.label)) {
      return { ok: false, error: `action ${o.id} needs a label per language, such as { "en": "…" }` };
    }
    const label: Record<string, string> = {};
    for (const [lang, text] of Object.entries(o.label as Record<string, unknown>)) {
      if (typeof text !== 'string' || !text.trim() || text.length > LABEL_MAX) {
        return { ok: false, error: `action ${o.id}: the "${lang}" label must be 1 to ${LABEL_MAX} characters` };
      }
      label[lang] = text.trim();
    }
    if (Object.keys(label).length === 0) return { ok: false, error: `action ${o.id} has no label` };
    actions.push({ id: o.id, label });
  }
  return { ok: true, actions };
}

/**
 * An app's own words for what a STANDARD gesture does in it (doc 106 §32.14).
 *
 * The host's cheat-sheet describes each standard gesture with a fixed line
 * (« Pincer à deux mains → zoomer »). An app that maps the gesture to
 * something else (the Atlas opens the body with both hands) would otherwise
 * show two sheets that contradict each other. The app names only the EFFECT;
 * the pose stays the host's, since the host is the one that recognises it.
 * Keyed by a gesture the app TAKES: a label for one it does not take is
 * refused, never ignored.
 */
export type GestureLabels = Partial<Record<StandardGesture, Record<string, string>>>;

/** Check a declared `labels` block. Absent = none. */
export function validateLabels(raw: unknown, takes: readonly StandardGesture[]): { ok: true; labels: GestureLabels } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, labels: {} };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'gestures.labels must be an object keyed by gesture' };
  const labels: GestureLabels = {};
  for (const [gesture, perLang] of Object.entries(raw as Record<string, unknown>)) {
    if (!(takes as readonly string[]).includes(gesture)) return { ok: false, error: `label for a gesture not in takes: ${gesture}` };
    if (typeof perLang !== 'object' || perLang === null || Array.isArray(perLang)) {
      return { ok: false, error: `label ${gesture} needs a text per language, such as { "en": "…" }` };
    }
    const out: Record<string, string> = {};
    for (const [lang, text] of Object.entries(perLang as Record<string, unknown>)) {
      if (typeof text !== 'string' || !text.trim() || text.length > LABEL_MAX) {
        return { ok: false, error: `label ${gesture}: the "${lang}" text must be 1 to ${LABEL_MAX} characters` };
      }
      out[lang] = text.trim();
    }
    if (Object.keys(out).length === 0) return { ok: false, error: `label ${gesture} has no text` };
    labels[gesture as StandardGesture] = out;
  }
  return { ok: true, labels };
}

/** A per-language text in `lang`, else English, else its first one. */
export function pickLang(texts: Record<string, string>, lang: string): string | undefined {
  return texts[lang] ?? texts.en ?? Object.values(texts)[0];
}

/** An action's label in `lang`, else English, else its first one. */
export function actionLabel(action: ManifestGestureAction, lang: string): string {
  return action.label[lang] ?? action.label.en ?? Object.values(action.label)[0] ?? action.id;
}

/**
 * What a manifest grants to ask for: the declared gestures and actions, or
 * why not. Used by the subscription, where a cartridge without gestures is
 * refused.
 */
export function gesturesFromManifest(manifest: unknown): { ok: true; takes: StandardGesture[]; actions: ManifestGestureAction[]; labels: GestureLabels } | { ok: false; error: string } {
  const m = (manifest ?? {}) as { permissions?: unknown; gestures?: unknown };
  if (!Array.isArray(m.permissions) || !m.permissions.includes(GESTURE_PERMISSION)) {
    return { ok: false, error: `mnemo-plugin.json does not declare the "${GESTURE_PERMISSION}" permission` };
  }
  const g = m.gestures as { takes?: unknown; actions?: unknown; labels?: unknown } | undefined;
  if (!g || typeof g !== 'object' || g.takes === undefined) {
    return { ok: false, error: 'mnemo-plugin.json declares no "gestures.takes" list' };
  }
  const v = validateTakes(g.takes);
  if (!v.ok) return { ok: false, error: `mnemo-plugin.json gestures.takes: ${v.error}` };
  const a = validateActions(g.actions);
  if (!a.ok) return { ok: false, error: `mnemo-plugin.json gestures.actions: ${a.error}` };
  if (v.takes.length === 0 && a.actions.length === 0) {
    return { ok: false, error: 'mnemo-plugin.json gestures declares neither takes nor actions' };
  }
  const l = validateLabels(g.labels, v.takes);
  if (!l.ok) return { ok: false, error: `mnemo-plugin.json gestures.labels: ${l.error}` };
  return { ok: true, takes: v.takes, actions: a.actions, labels: l.labels };
}

/**
 * The install check: a manifest that says nothing about gestures is fine
 * (most cartridges take none). One that says something must say it whole:
 * a `gestures` block without the permission, or the permission without the
 * block, or an invalid list, is refused with the reason. Refused at install,
 * the creator learns it before a user ever opens the app.
 *
 * @returns null when the manifest is acceptable, else the reason.
 */
export function gestureManifestProblem(manifest: unknown): string | null {
  const m = (manifest ?? {}) as { permissions?: unknown; gestures?: unknown };
  const declaresPermission = Array.isArray(m.permissions) && m.permissions.includes(GESTURE_PERMISSION);
  if (m.gestures === undefined && !declaresPermission) return null;
  const r = gesturesFromManifest(manifest);
  return r.ok ? null : r.error;
}
