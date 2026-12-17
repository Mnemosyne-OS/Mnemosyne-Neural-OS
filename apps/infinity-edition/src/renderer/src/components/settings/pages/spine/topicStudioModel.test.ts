// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { cardTopic, acceptable, undecidedPaths, countKinds, withDraft, agentByFile, canAccept, acceptableAgentCount, vaultKind, vaultRowLabel, labelVaults, groupVaults, needsAppNames, topicIdOf, defaultTopicName } from './topicStudioModel';

const card = (over: Partial<SpineTopicCard> = {}): SpineTopicCard => ({
  fileKey: 'k', filePath: '/v/k.md', title: 'k', excerpt: '', chronicleIds: [1], current: 'NOTE',
  tags: [], folders: [], declared: null, draft: null, proposal: null, ...over,
});

describe('cardTopic — one reading, in order of trust', () => {
  it('a correction beats a declaration (it becomes a pin, which outranks a rule), then model, then geometry', () => {
    const all = card({
      declared: { spine: 'A', source: 'tag', match: 'a' }, draft: 'B',
      proposal: { topic: 'C', strength: 'strong', score: 0.9, examples: 2 },
    });
    expect(cardTopic(all, { k: 'D' })).toEqual({ kind: 'draft', topic: 'B' });
    expect(cardTopic({ ...all, draft: null }, { k: 'D' })).toEqual({ kind: 'declared', topic: 'A', source: 'tag', match: 'a' });
    expect(cardTopic({ ...all, declared: null, draft: null }, { k: 'D' })).toEqual({ kind: 'model', topic: 'D' });
    expect(cardTopic({ ...all, declared: null, draft: null }, {})).toEqual({ kind: 'strong', topic: 'C' });
  });

  it('the model saying "none fits" hides the geometry guess, it is a verdict', () => {
    const c = card({ proposal: { topic: 'C', strength: 'weak', score: 0.5, examples: 1 } });
    expect(cardTopic(c, { k: null })).toEqual({ kind: 'model-none', topic: null });
    expect(cardTopic(card(), {})).toEqual({ kind: 'none', topic: null });
  });
});

describe('gestures', () => {
  const cards = [
    card({ fileKey: 'a', filePath: '/a', proposal: { topic: 'X', strength: 'strong', score: 1, examples: 1 } }),
    card({ fileKey: 'b', filePath: '/b', proposal: { topic: 'Y', strength: 'weak', score: 1, examples: 1 } }),
    card({ fileKey: 'c', filePath: '/c', draft: 'Z' }),
    card({ fileKey: 'd', filePath: '/d' }),
  ];

  it('"accept the strong ones" never takes a weak one', () => {
    expect(acceptable(cards, {}, new Set(['strong']))).toEqual({ '/a': 'X' });
    expect(acceptable(cards, { d: 'M' }, new Set(['model']))).toEqual({ '/d': 'M' });
  });

  it('a model run reads only what nothing has decided', () => {
    expect(undecidedPaths(cards)).toEqual(['/a', '/b', '/d']);
  });

  it('counts each kind once', () => {
    expect(countKinds(cards, {})).toMatchObject({ strong: 1, weak: 1, draft: 1, none: 1 });
  });

  it('a draft entry is set and cleared without touching the others', () => {
    expect(withDraft({ '/a': 'X' }, '/b', 'Y')).toEqual({ '/a': 'X', '/b': 'Y' });
    expect(withDraft({ '/a': 'X' }, '/a', null)).toEqual({});
  });
});

const proposal = (over: Partial<SpineTopicAgentProposal> = {}): SpineTopicAgentProposal => ({
  id: 1, kind: 'file', fileKey: 'k', filePath: '/v/k.md', ruleKind: null, match: null, topic: 'G',
  topicLabel: null, agent: 'Claude Code', source: 'Mnemosyne OS actions', why: null, createdAt: '', ...over,
});

describe("an agent's proposal (doc 161 §14)", () => {
  it(`sits below the person and the model's topic, above the geometry and the model's "none fits"`, () => {
    const geo = card({ proposal: { topic: 'C', strength: 'strong', score: 0.9, examples: 3 } });
    const agents = { k: proposal() };
    expect(cardTopic(geo, {}, agents)).toMatchObject({ kind: 'agent', topic: 'G' });
    expect(cardTopic(geo, { k: 'M' }, agents)).toEqual({ kind: 'model', topic: 'M' });
    expect(cardTopic(geo, { k: null }, agents)).toMatchObject({ kind: 'agent', topic: 'G' });
    expect(cardTopic({ ...geo, draft: 'B' }, {}, agents)).toEqual({ kind: 'draft', topic: 'B' });
    expect(cardTopic({ ...geo, declared: { spine: 'A', source: 'pin' } }, {}, agents)).toMatchObject({ kind: 'declared', topic: 'A' });
  });

  it('a topic still to create is shown, never accepted: the person creates it first', () => {
    const agents = { a: proposal({ fileKey: 'a', topic: 'VOYAGES', topicLabel: 'Voyages' }), b: proposal({ fileKey: 'b', topic: 'G' }) };
    const cards = [card({ fileKey: 'a', filePath: '/a' }), card({ fileKey: 'b', filePath: '/b' })];
    expect(acceptable(cards, {}, new Set(['agent']), agents)).toEqual({ '/b': 'G' });
    expect(canAccept(cardTopic(cards[0]!, {}, agents))).toBe(false);
    expect(canAccept(cardTopic(cards[1]!, {}, agents))).toBe(true);
    expect(acceptableAgentCount(cards, {}, agents)).toBe(1);
    expect(countKinds(cards, {}, agents)).toMatchObject({ agent: 2 });
  });

  it('indexes notes by file key, the newest proposal first, and leaves rules and topics out', () => {
    const list = [
      proposal({ id: 3, fileKey: 'a', topic: 'NEW' }),
      proposal({ id: 2, fileKey: 'a', topic: 'OLD' }),
      proposal({ id: 1, kind: 'rule', fileKey: null, filePath: null, ruleKind: 'tag', match: 'x' }),
    ];
    expect(Object.fromEntries(Object.entries(agentByFile(list)).map(([k, v]) => [k, v.topic]))).toEqual({ a: 'NEW' });
    expect(agentByFile(undefined)).toEqual({});
  });
});

describe('the vault selectors: real names, three groups (Tony, 18/10)', () => {
  const NOTES = { id: 'c:/v/notes', name: 'Notes', state: 'ACTIVE' };
  const AGENT = { id: 'c:/v/agent', name: 'Agent Memory', state: 'ACTIVE' };
  const ARIADNE = { id: 'c:/v/app-x-ariadne', name: 'app-mnemosyne-plugins-ariadne', state: 'ACTIVE', appSandbox: { appId: 'mnemosyne-plugins/ariadne' } };
  const CLIO = { id: 'c:/k/kp-clio', name: 'kp-mnemosyne-plugins-mnemo-clio-france', state: 'ACTIVE', knowledgePack: { appId: 'mnemosyne-plugins/mnemo-clio', pack: 'france' } };
  const OSV = { id: 'c:/k/kp-osv', name: 'kp-mnemosyne-plugins-mnemo-vulns-osv', state: 'ACTIVE', knowledgePack: { appId: 'mnemosyne-plugins/mnemo-vulns', pack: 'osv' } };
  const NAMES = { 'mnemosyne-plugins/mnemo-clio': 'MnemoClio', 'mnemosyne-plugins/ariadne': 'Ariadne' };

  it("names a pack by its app and pack, an app by its declared name, a person's vault by its own", () => {
    expect(vaultRowLabel(CLIO, NAMES)).toBe('MnemoClio · france');
    expect(vaultRowLabel(OSV, NAMES)).toBe('Mnemo Vulns · OSV'); // not installed: the app id, never a made-up name
    expect(vaultRowLabel(ARIADNE, NAMES)).toBe('Ariadne');
    expect(vaultRowLabel(NOTES, NAMES)).toBe('Notes');
  });

  it('a row main could not mark keeps its raw name', () => {
    expect(vaultRowLabel({ name: 'kp-mnemosyne-plugins-mnemo-clio-france' }, NAMES)).toBe('kp-mnemosyne-plugins-mnemo-clio-france');
    expect(vaultRowLabel({ name: 'app-mnemosyne-plugins-ariadne' }, NAMES)).toBe('app-mnemosyne-plugins-ariadne');
  });

  it('a pack is never one of my vaults; an unmarked app folder still files under Apps', () => {
    expect(vaultKind(CLIO)).toBe('packs');
    expect(vaultKind(ARIADNE)).toBe('apps');
    expect(vaultKind({ id: 'c:/v/app-old', name: 'app-old' })).toBe('apps');
    expect(vaultKind(NOTES)).toBe('mine');
  });

  it('lists my vaults, then the apps, then the packs, each by the name shown', () => {
    const labeled = labelVaults([CLIO, ARIADNE, NOTES, OSV, AGENT], NAMES);
    expect(labeled.map(l => l.label)).toEqual(['Agent Memory', 'Notes', 'Ariadne', 'Mnemo Vulns · OSV', 'MnemoClio · france']);
    const groups = groupVaults(labeled);
    expect(groups.map(g => [g.kind, g.vaults.map(v => v.vault.id)])).toEqual([
      ['mine', ['c:/v/agent', 'c:/v/notes']],
      ['apps', ['c:/v/app-x-ariadne']],
      ['packs', ['c:/k/kp-osv', 'c:/k/kp-clio']],
    ]);
  });

  it('a group with no vault is left out', () => {
    expect(groupVaults(labelVaults([NOTES, CLIO])).map(g => g.kind)).toEqual(['mine', 'packs']);
  });

  it("asks for the apps' names only when an app or a pack is listed", () => {
    expect(needsAppNames([NOTES, AGENT])).toBe(false);
    expect(needsAppNames([NOTES, CLIO])).toBe(true);
    expect(needsAppNames([ARIADNE])).toBe(true);
  });
});

describe('topic names from property values (doc 213, review F1)', () => {
  it('topicIdOf folds like the core and refuses what create refuses', () => {
    expect(topicIdOf('Read')).toBe('READ');
    expect(topicIdOf('Science fiction')).toBe('SCIENCE_FICTION');
    expect(topicIdOf('Évaluée')).toBe('EVALUEE');
    expect(topicIdOf('5')).toBe('');
    expect(topicIdOf('⭐⭐⭐⭐')).toBe('');
    expect(topicIdOf('x')).toBe('');
  });
  it('defaultTopicName keeps a usable value, puts the key in front of a number, counts stars', () => {
    expect(defaultTopicName('Status', 'Read')).toBe('Read');
    expect(defaultTopicName('Rating', '5')).toBe('Rating 5');
    expect(defaultTopicName('Rating', '⭐⭐⭐⭐')).toBe('Rating 4');
    expect(defaultTopicName('Rating', '⭐⭐⭐')).toBe('Rating 3');
    for (const v of ['5', '⭐⭐⭐⭐', '2026']) expect(topicIdOf(defaultTopicName('Rating', v))).not.toBe('');
  });
});
