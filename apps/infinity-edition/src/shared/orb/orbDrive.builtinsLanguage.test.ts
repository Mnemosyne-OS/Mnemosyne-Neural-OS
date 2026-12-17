// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The planner's prompt for the four built-ins (To-do, Agenda, Notes, IDE
 * Timeline), read on their REAL declarations, on an English install.
 *
 * Sweep 2026-10-17: an English tester got French replies at random. The
 * built-ins' `details` and parameter descriptions reach the planner verbatim
 * (`appBlock`), in every language, and their only examples were French
 * (« ajoute "acheter du pain" à ma liste de courses », « dentiste »…). The
 * planner's whole prompt is English and the arguments are copied AS SAID, so
 * the request's own language carries through without them.
 *
 * ⚠️ Kept on purpose: the DAY / TIME lists name forms in several languages
 * (the app parses them), and the IDE Timeline guide quotes « résume les
 * tâches en cours » because the French « tâches » would otherwise go to the
 * To-do. Neither is an example of a gesture.
 */
import { describe, it, expect } from 'vitest';
import { driveSystemPrompt, type DriveApp } from './orbDrive';
import { agentActionsFromManifest, agentGuideFromManifest } from '../plugins/cartridgeAgentActions';
import { BUILTIN_APPS } from '../plugins/builtinAppsAgentActions';

function asDriveApp(b: typeof BUILTIN_APPS[number]): DriveApp {
  const manifest = b.manifest as unknown as Record<string, unknown>;
  const actions = agentActionsFromManifest(manifest);
  if (!actions.ok) throw new Error(actions.error);
  return {
    cartridgeId: b.id, name: b.manifest.displayName, open: false,
    actions: actions.value, guide: agentGuideFromManifest(manifest) ?? undefined,
  };
}

describe('the built-ins on the planner, English install', () => {
  const prompt = driveSystemPrompt(BUILTIN_APPS.map(asDriveApp), 'en');

  it('carries none of the French gesture examples it used to', () => {
    for (const french of [
      'acheter du pain', 'liste de courses', 'décoche', 'dentiste', 'réunion avec',
      'déplace le', 'rejoins ma réunion', 'synchronise mon agenda', 'crée une note', 'idées vidéo',
      'mets un rendez-vous',
    ]) expect(prompt, french).not.toContain(french);
  });

  it('still shows the planner an example for each gesture that had one', () => {
    expect(prompt).toContain('« add "buy bread" to my shopping list »');
    expect(prompt).toContain('« put a dentist appointment on thursday at 3 pm »');
    expect(prompt).toContain('« move the dentist to friday »');
    expect(prompt).toContain('« create a note "video ideas" »');
    expect(prompt).toContain('« sync my calendar »');
  });

  it('keeps the multilingual day forms the app parses', () => {
    expect(prompt).toContain('« demain »');
    expect(prompt).toContain('« mañana »');
    expect(prompt).toContain('« tomorrow »');
  });
});
