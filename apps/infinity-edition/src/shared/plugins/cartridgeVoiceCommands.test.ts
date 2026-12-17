// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spokenWithName, VOICE_COMMANDS_MAX, voiceCommandsFromManifest } from './cartridgeVoiceCommands';

describe('voiceCommandsFromManifest', () => {
  it('reads the person’s language, else English, else nothing — never invented sentences', () => {
    const m = { voiceCommands: { fr: ['montre le cœur'], en: ['show the heart'] } };
    expect(voiceCommandsFromManifest(m, 'fr')).toEqual(['montre le cœur']);
    expect(voiceCommandsFromManifest(m, 'fr-FR')).toEqual(['montre le cœur']);
    expect(voiceCommandsFromManifest(m, 'de')).toEqual(['show the heart']);
    expect(voiceCommandsFromManifest({}, 'fr')).toEqual([]);
    expect(voiceCommandsFromManifest(null, 'fr')).toEqual([]);
    expect(voiceCommandsFromManifest({ voiceCommands: { fr: 'montre' } }, 'fr')).toEqual([]);
  });

  it('drops what is not a sentence and caps the card', () => {
    const many = Array.from({ length: 20 }, (_, i) => `phrase ${i}`);
    expect(voiceCommandsFromManifest({ voiceCommands: { en: ['  a  ', '', 3, ...many] } }, 'en')).toHaveLength(VOICE_COMMANDS_MAX);
    expect(voiceCommandsFromManifest({ voiceCommands: { en: ['  a  ', '', 3] } }, 'en')).toEqual(['a']);
  });

  it('puts the name the person chose in front', () => {
    expect(spokenWithName('Irina', 'montre le cœur')).toBe('Irina, montre le cœur');
  });

  it('every cartridge that declares sentences declares them in fr, en and es, without the assistant’s name', () => {
    const apps = path.resolve(__dirname, '../../../..');
    const bad: string[] = [];
    for (const dir of fs.readdirSync(apps)) {
      const file = path.join(apps, dir, 'mnemo-plugin.json');
      if (!fs.existsSync(file)) continue;
      const m = JSON.parse(fs.readFileSync(file, 'utf8')) as { voiceCommands?: Record<string, unknown> };
      if (!m.voiceCommands) continue;
      for (const lang of ['fr', 'en', 'es']) {
        const list = voiceCommandsFromManifest({ voiceCommands: { [lang]: m.voiceCommands[lang] } }, lang);
        if (!list.length) bad.push(`${dir}: no ${lang}`);
        for (const s of list) if (/^(irina|mnemosyne|hermes)\b/i.test(s)) bad.push(`${dir}: « ${s} » carries a name`);
      }
    }
    expect(bad).toEqual([]);
  });
});
