// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbHelpToggle — « Afficher l'aide de l'orbe » in Settings › Voice (doc 31
 * §14.14). Tony, 2026-10-16: the card « Ce que tu peux me dire » should come
 * with the orb on a new desktop, and once hidden with « Ne plus afficher »
 * nothing in Settings brought it back: « fais un toggle afficher l'aide, c'est
 * ça qui manque ».
 *
 * The same stored facts the card and the ring's « ? » use (useOrbHelpSwitch):
 * off = « Ne plus afficher » (kept), on = both « Ne plus afficher » and this
 * session's « Fermer » undone, so the card is back at once wherever the orb is.
 */
import { useOrbHelpSwitch } from '../../../shell/floatingOrb/useOrbHelpSwitch';
import { Toggle } from './voiceShared';

export function OrbHelpToggle({ t }: { t: (key: string, params?: Record<string, string>) => string }) {
  const help = useOrbHelpSwitch();
  return (
    <Toggle
      label={t('voice.helpToggle')}
      sub={t('voice.helpToggleSub', { title: t('voice.help.title') })}
      on={help.shown}
      onToggle={() => { if (help.shown) help.never(); else help.toggle(); }}
    />
  );
}
