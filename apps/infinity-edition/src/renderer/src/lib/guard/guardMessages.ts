// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardMessages.ts — what Sentinel says and shows to whoever is in
 * the room (doc 152 §5.3). Pure: settings and a translator in, words out.
 *
 * A preset is written in the app's language (its words live in the locales).
 * `custom` uses the person's own text; an EMPTY custom text falls back to the
 * serious preset, so a trigger never speaks silence or shows a blank window.
 *
 * @module lib/guard/guardMessages
 */

type Translate = (key: string, vars?: Record<string, string>) => string;

export interface GuardAlertWords {
  title: string;
  text: string;
}

/** Codes the Guard can show; each has a sentence in the locales. */
export const GUARD_ERROR_CODES = [
  'NOT_CALIBRATED', 'ALREADY_ARMED', 'NO_BRIDGE',
  'MIC_REFUSED', 'NO_MIC', 'MIC_BUSY', 'MIC_FAILED', 'MIC_ENDED', 'NO_TRACK_PROCESSOR',
] as const;

/** A known code as its sentence; an unknown one shown as it is, never hidden. */
export function guardErrorText(code: string, t: Translate): string {
  return (GUARD_ERROR_CODES as readonly string[]).includes(code) ? t(`guard.err.${code}`) : code;
}

/** The sentence spoken on a trigger. */
export function announceSentence(s: Pick<GuardSettings, 'announcePreset' | 'announceText'>, t: Translate): string {
  if (s.announcePreset === 'custom' && s.announceText.trim()) return s.announceText.trim();
  const preset = s.announcePreset === 'custom' ? 'serious' : s.announcePreset;
  return t(`guard.msg.voice.${preset}`);
}

/** The title and text of the full-screen alert. */
export function alertWords(
  s: Pick<GuardSettings, 'alertPreset' | 'alertTitle' | 'alertText'>,
  t: Translate,
): GuardAlertWords {
  if (s.alertPreset === 'custom' && (s.alertTitle.trim() || s.alertText.trim())) {
    return { title: s.alertTitle.trim(), text: s.alertText.trim() };
  }
  const preset = s.alertPreset === 'custom' ? 'serious' : s.alertPreset;
  return { title: t(`guard.msg.alert.${preset}.title`), text: t(`guard.msg.alert.${preset}.text`) };
}
