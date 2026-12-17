// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbCapabilities — the search that runs before the orb says it cannot
 * (doc 149 §19.5): the installed apps by what they DECLARE, then what the orb
 * can name but not drive.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  capabilityApps, capabilityVocabulary, searchElsewhere, searchLogLine, voiceSentenceTerms, MAX_FOUND,
  type CapabilitySources,
} from './orbCapabilities';
import { driveOrb, driveScope, type DriveApp, type DriveDeps } from './orbDrive';

const act = (id: string, summary = 'Does it.') => ({ id, summary, effect: 'write' as const, params: {}, required: [] });

const PLAYER_MANIFEST = {
  name: '@x/player', displayName: 'Player', keywords: ['youtube', 'playlist'],
  descriptionI18n: { fr: 'Écoute des chansons et regarde des vidéos.', en: 'Listen to songs and watch videos.' },
  voiceCommands: {
    fr: ['joue ma musique', 'prépare une réponse à Léa : merci beaucoup', 'mets ma playlist Jazz du dimanche'],
    en: ['play my music'],
    es: ['pon mi música'],
  },
  agentActions: [{ id: 'playMusic', summary: 'Play the person\'s folder from its first song.' }, { id: 'search', summary: 'Search public videos.' }],
};
const CRM_MANIFEST = {
  name: '@x/crm', displayName: 'Archipel', keywords: ['contacts'],
  voiceCommands: { fr: ['note que Léa adore le jazz', 'ajoute un contact'] },
  agentActions: [{ id: 'addContact', summary: 'Add a contact.' }],
};
const ATLAS_MANIFEST = {
  name: '@x/atlas', displayName: 'Atlas', keywords: ['anatomy'],
  voiceCommands: { fr: ['affiche le cœur', 'fais tourner le squelette'] },
  agentActions: [{ id: 'focus', summary: 'Show one structure.' }, { id: 'rotate', summary: 'Turn the camera.' }],
};
const MOLECULE_MANIFEST = {
  name: '@x/molecule', displayName: 'Molecule', keywords: ['chemistry'],
  voiceCommands: { fr: ['fais tourner la molécule'] },
  agentActions: [{ id: 'rotate', summary: 'Turn the molecule.' }],
};

function app(manifest: { name: string; displayName: string; agentActions: Array<{ id: string; summary: string }> }, open = false): DriveApp {
  return {
    cartridgeId: manifest.name, name: manifest.displayName, open,
    actions: manifest.agentActions.map((a) => act(a.id, a.summary)),
    vocabulary: capabilityVocabulary(manifest as unknown as Record<string, unknown>),
  };
}
const PLAYER = app(PLAYER_MANIFEST);
const CRM = app(CRM_MANIFEST);
const ATLAS = app(ATLAS_MANIFEST);
const MOLECULE = app(MOLECULE_MANIFEST);
const BOARD: DriveApp = { cartridgeId: '@mnemosyne/board', name: 'Mnemosyne board', open: true, actions: [act('windows')] };

describe('what an app declares it does (capabilityVocabulary)', () => {
  it('keywords, the voice card in every language and the words of the action ids are declared; descriptions and summaries are prose', () => {
    const v = capabilityVocabulary(PLAYER_MANIFEST);
    const declared = v.declared.split(' ');
    expect(declared).toEqual(expect.arrayContaining(['youtube', 'playlist', 'musique', 'music', 'musica']));
    // « playMusic » declares « music », the imperative « play » is no domain.
    expect(declared).not.toContain('play');
    expect(v.prose.split(' ')).toEqual(expect.arrayContaining(['chanson', 'video']));
    // A word declared once is never counted again as prose.
    for (const t of declared) expect(v.prose.split(' ')).not.toContain(t);
  });

  // Field measurement 2026-10-16: « merci » proposed the player and « mets du jazz » the CRM.
  it('the EXAMPLE value of a voice sentence lends nothing: after a colon, a quote, or the first capitalised word after the first', () => {
    expect(voiceSentenceTerms('prépare une réponse à Léa : merci beaucoup')).not.toContain('merci');
    expect(voiceSentenceTerms('note que Léa adore le jazz')).toEqual([]);
    expect(voiceSentenceTerms('mets ma playlist Jazz du dimanche')).toEqual(['playlist']);
    expect(voiceSentenceTerms('Joue ma musique')).toEqual(['musique']);
    expect(voiceSentenceTerms('can I hear my music')).toContain('music');
    expect(capabilityVocabulary(CRM_MANIFEST).declared.split(' ')).not.toContain('jazz');
  });

  it('a manifest with nothing declared has empty words, never a crash', () => {
    expect(capabilityVocabulary(undefined)).toEqual({ declared: '', prose: '' });
    expect(capabilityVocabulary({ voiceCommands: 'nope', agentActions: [null, { id: 3 }] })).toEqual({ declared: '', prose: '' });
  });
});

describe('the installed apps found by what they declare (capabilityApps)', () => {
  it('« mets de la musique relaxante » finds the closed player by its voice card, and says which words', () => {
    const r = capabilityApps('mets de la musique relaxante', [ATLAS, CRM, PLAYER]);
    expect(r.found.map((a) => a.cartridgeId)).toEqual(['@x/player']);
    expect(r.because['@x/player']).toEqual(['musique']);
  });

  it('a request only the prose holds is weak: named in the journal, never in the scope', () => {
    const r = capabilityApps('trouve des chansons', [PLAYER]);
    expect(r.found).toEqual([]);
    expect(r.weak).toEqual([{ cartridgeId: '@x/player', because: ['chansons'] }]);
  });

  it('a request nothing declares is silent', () => {
    expect(capabilityApps('tu peux me faire un massage', [ATLAS, CRM, PLAYER, MOLECULE]).found).toEqual([]);
    expect(capabilityApps('mets du jazz', [CRM]).found).toEqual([]);
  });

  it('an OPEN app the words match keeps the scope: a closed one is never added beside it', () => {
    expect(capabilityApps('fais tourner le cœur', [{ ...ATLAS, open: true }, MOLECULE]).found).toEqual([]);
    // Closed, both are found: « tourner » is declared by both, and the heart is Atlas'.
    expect(capabilityApps('fais tourner le cœur', [ATLAS, MOLECULE]).found.map((a) => a.cartridgeId)).toEqual(['@x/atlas']);
  });

  it('built-ins, apps with no action, apps that failed, and apps with no words are never found', () => {
    const builtin: DriveApp = { ...PLAYER, cartridgeId: '@mnemosyne/notes' };
    const noAction: DriveApp = { ...PLAYER, cartridgeId: '@x/a', actions: [] };
    const failed: DriveApp = { ...PLAYER, cartridgeId: '@x/b', error: 'BAD' };
    const mute: DriveApp = { ...PLAYER, cartridgeId: '@x/c', vocabulary: undefined };
    expect(capabilityApps('joue ma musique', [builtin, noAction, failed, mute]).found).toEqual([]);
  });

  it('a word four apps declare tells none of them apart (the line\'s noise cap); ties keep at most MAX_FOUND', () => {
    const same = (id: string): DriveApp => ({ ...PLAYER, cartridgeId: id });
    expect(capabilityApps('joue ma musique', [same('@x/1'), same('@x/2'), same('@x/3'), same('@x/4')]).found).toEqual([]);
    expect(capabilityApps('joue ma musique', [same('@x/1'), same('@x/2'), same('@x/3')]).found).toHaveLength(MAX_FOUND);
  });
});

describe('the drive scope takes the found apps (2026-10-16)', () => {
  it('nothing named or open: the found app and the board, and `found` says which', () => {
    const s = driveScope({ text: 'mets de la musique relaxante' }, [BOARD, ATLAS, PLAYER]);
    expect(s.apps.map((a) => a.cartridgeId)).toEqual(['@x/player', '@mnemosyne/board']);
    expect(s.found).toEqual(['@x/player']);
  });

  it('beside an open app that cannot do it, the found app joins; a sentence about the board finds nothing', () => {
    const s = driveScope({ text: 'mets de la musique relaxante' }, [BOARD, { ...ATLAS, open: true }, PLAYER]);
    expect(s.apps.map((a) => a.cartridgeId)).toEqual(['@x/atlas', '@x/player', '@mnemosyne/board']);
    expect(driveScope({ text: 'range mon bureau et joue ma musique' }, [BOARD, PLAYER]).found).toBeUndefined();
  });
});

describe('driveOrb with a found app', () => {
  const plan = '{"steps":[{"app":"@x/player","action":"playMusic","args":{}}],"say":"Player : ta musique."}';
  function deps(planned: string, over: Partial<DriveDeps> = {}) {
    const plan = vi.fn(async (_system: string, _prompt: string) => planned);
    const run = vi.fn(async () => ({ ok: true as const, result: {} }));
    const warm = vi.fn(async () => undefined);
    const all: DriveDeps = { list: () => ({ success: true as const, cartridges: [BOARD, ATLAS, PLAYER] }), plan, run, warm, ...over };
    return Object.assign(all, { plan, run, warm });
  }

  it('the planner is told the app was FOUND, the found app is never opened before the plan, and the step runs', async () => {
    const d = deps(plan);
    const r = await driveOrb({ text: 'mets de la musique relaxante' }, d);
    expect(r).toMatchObject({ ok: true, found: ['@x/player'], say: 'Player : ta musique.' });
    expect(d.plan.mock.calls[0]![0]).toMatch(/App "Player" — id @x\/player — found by the words of the request/);
    expect(d.plan.mock.calls[0]![0]).toMatch(/Use a found app only if its actions really do the request/);
    expect(d.warm).not.toHaveBeenCalled();
    expect(d.run).toHaveBeenCalledWith({ cartridgeId: '@x/player', action: 'playMusic', args: {} }, expect.any(Number));
  });

  it('the found app planned nothing: NO_STEPS carries the wider search', async () => {
    const search = { apps: 2, programs: 3, hub: null, music: 10, tracks: [] };
    const r = await driveOrb({ text: 'mets de la musique relaxante' }, deps('{"steps":[],"say":"non"}', { elsewhere: vi.fn(async () => search) }));
    expect(r).toMatchObject({ ok: false, error: 'NO_STEPS', found: ['@x/player'], searched: search });
  });

  it('nothing to take it: NOT_DRIVABLE carries what was searched, counting the installed apps (not the built-ins)', async () => {
    const elsewhere = vi.fn(() => ({ apps: 0, programs: null, hub: null, music: null, tracks: [] }));
    const r = await driveOrb({ text: 'tu peux me faire un massage' }, deps(plan, { elsewhere }));
    expect(r).toMatchObject({ ok: false, error: 'NOT_DRIVABLE', searched: { apps: 0 } });
    expect(elsewhere).toHaveBeenCalledWith('tu peux me faire un massage', 2);
  });

  it('a search that throws is « not searched »: no `searched`, never a crash', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await driveOrb({ text: 'tu peux me faire un massage' }, deps(plan, { elsewhere: () => { throw new Error('disk'); } }));
    expect(r.error).toBe('NOT_DRIVABLE');
    expect(r.searched).toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[ORB-DRIVE] the wider search failed:', 'disk');
    warn.mockRestore();
  });
});

describe('what the orb can name but not drive (searchElsewhere)', () => {
  const sources: CapabilitySources = {
    programs: [{ name: 'VLC media player' }, { name: 'Outlook (classic)' }, { name: 'Microsoft Word' }, { name: 'Microsoft Excel' }, { name: 'Microsoft Teams' }, { name: 'Microsoft Edge' }],
    hub: [
      { id: '@x/player', name: 'mnemo-youtube', displayName: 'MnemoPlayer', description: 'Watch videos and listen to songs.' },
      { id: '@x/cine', name: 'mnemo-cine', displayName: 'MnemoCine', description: 'Your films and series, with their posters.' },
    ],
    music: { total: 12, names: ['Kill Bill – Mix 1', 'Kill Bill – Mix 2', 'Kill Bill – Mix 3', 'Kill Bill – Mix 4', 'Trip-hop & downtempo'] },
  };

  it('a program by its name, three letters included; a word every Microsoft program carries tells none apart', () => {
    expect(searchElsewhere('ouvre VLC', 5, sources, new Set()).tracks).toEqual([{ kind: 'program', name: 'VLC media player', because: ['vlc'] }]);
    expect(searchElsewhere('ouvre microsoft', 5, sources, new Set()).tracks).toEqual([]);
    expect(searchElsewhere('ouvre microsoft word', 5, sources, new Set()).tracks.map((t) => t.name)).toEqual(['Microsoft Word']);
  });

  it('the Hub by name and description, never what is installed', () => {
    expect(searchElsewhere('mets des films', 5, sources, new Set()).tracks).toEqual([{ kind: 'hub', name: 'MnemoCine', because: ['film'] }]);
    expect(searchElsewhere('mets des films', 5, sources, new Set(['@x/cine'])).tracks).toEqual([]);
  });

  it('the Music folder by its names, with no noise cap: eight renders of one song name what was asked', () => {
    const t = searchElsewhere('joue Kill Bill', 5, sources, new Set()).tracks;
    expect(t.map((x) => x.kind)).toEqual(['music', 'music']);
    expect(t[0]!.because).toEqual(['kill', 'bill']);
    expect(searchElsewhere('joue du downtempo', 5, sources, new Set()).tracks.map((x) => x.name)).toEqual(['Trip-hop & downtempo']);
  });

  it('a source not read is null, never zero; nothing found is an empty list with the counts', () => {
    const r = searchElsewhere('fais-moi un massage', 7, { programs: null, hub: null, music: null }, new Set());
    expect(r).toEqual({ apps: 7, programs: null, hub: null, music: null, tracks: [] });
    expect(searchElsewhere('fais-moi un massage', 7, sources, new Set())).toMatchObject({ programs: 6, hub: 2, music: 12, tracks: [] });
    expect(searchLogLine(r)).toBe('searched apps=7 programs=unread hub=unread music=unread tracks=none');
  });
});
