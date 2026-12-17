// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The « Check a message » window on the orb's real router (doc 243 lot 1):
 * scam words open it, and a request that only says « check » or « vérifie »
 * never does. A label word weighs three keywords (dockConfig.ts), which is
 * why the dock label is « Anti-scam » and not « Scam check ».
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, type VoiceActionItem } from '../../shell/voice/voiceCommands';
import { builtinEntries } from '../../../lib/intentCatalogue';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';

const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map((a) => ({ id: a.id, label: a.label }));
const idOf = (r: ReturnType<typeof interpretVoice>): string | null => ('id' in r && typeof r.id === 'string' ? r.id : null);

describe('scam-check on the real router', () => {
  it('opens on scam words, in French and English', () => {
    expect(idOf(interpretVoice('ouvre arnaque', DOCK, undefined, builtinEntries('fr')))).toBe('scam-check');
    expect(idOf(interpretVoice('open scam', DOCK, undefined, builtinEntries('en')))).toBe('scam-check');
  });

  it('never takes a request that only says « check » or « vérifie »', () => {
    const en = builtinEntries('en');
    const fr = builtinEntries('fr');
    const taken = [
      ['check it', en], ['check this', en], ['open check', en], ['check', en],
      ['check the weather', en], ['check my agenda', en], ['check my todo list', en], ['check the battery', en],
      ['vérifie ça', fr], ['vérifie', fr], ['vérifie la météo', fr], ['vérifie mon agenda', fr], ['vérifie mes tâches', fr],
    ].filter(([s, cat]) => idOf(interpretVoice(s as string, DOCK, undefined, cat as ReturnType<typeof builtinEntries>)) === 'scam-check')
      .map(([s]) => s);
    expect(taken).toEqual([]);
  });
});
