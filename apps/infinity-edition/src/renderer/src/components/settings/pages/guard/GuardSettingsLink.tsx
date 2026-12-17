// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardSettingsLink — the way to the Settings page a Sentinel sentence names.
 *
 * 2026-11-14 (renvois-sans-lien): « The camera is not allowed in Settings ›
 * Gestures », « see the microphone chosen in Settings › Voice » were prose. The
 * person had to leave Sentinel, find the page in the rail, then its tab. The
 * button carries the page's own rail label (`nav.*`), so the sentence and the
 * button name the same place, and it opens the tab the sentence is about.
 * It names a place, never an action: « Allow the camera » would promise a
 * click that this button does not make.
 *
 * @module settings/pages/guard/GuardSettingsLink
 */
import { ChevronRight } from 'lucide-react';
import { openSettingsAt, type SettingsDeepLink } from '../../../../lib/settingsDeepLink';
import { panelBtn } from '../../panelStyles';

export default function GuardSettingsLink({ to, label, testId }: {
  /** The page and the tab to open. */
  to: SettingsDeepLink;
  /** The destination page's rail label. */
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={() => openSettingsAt(to)}
      style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}
    >
      {label}
      <ChevronRight size={13} aria-hidden />
    </button>
  );
}
