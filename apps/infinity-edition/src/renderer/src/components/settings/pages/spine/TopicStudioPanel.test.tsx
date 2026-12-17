// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicStudioPanel — the CABLE between the screen and spine:topics:*.
 *
 * The core and the handlers are tested on a real vault table. What this pins is
 * what only the screen decides: nothing is pre-ticked for the person, a
 * proposal reaches `apply` only through a gesture, the model is asked only
 * after its number of calls is shown, and a refusal code becomes a sentence.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TopicStudioPanel from './TopicStudioPanel';
import { OFFER_READ_THIS_SESSION } from './topicStudioModel';
import { TOPIC_STUDIO_CSS } from './topicStudioCss';
import { SettingsLeaveGuardContext, createLeaveGuardRegistry } from '../../settingsLeaveGuard';
import { resetObsidianVaultsCache } from '../../../widgets/chat/obsidianVaults';

const card = (over: Partial<SpineTopicCard>): SpineTopicCard => ({
  fileKey: 'k', filePath: '/v/k.md', title: 'k', excerpt: 'texte', chronicleIds: [1], current: 'NOTE',
  tags: [], folders: [], declared: null, draft: null, proposal: null, ...over,
});

const JARDIN: SpineTopicDTO = { id: 'JARDIN', label: 'Jardin', color: '#3fa34d', origin: 'user' };

/**
 * A correction made on a card: its topic is chosen in a search field (doc 161
 * §15 — no longer a row of every topic). The field lists the vault's own topics
 * when focused; another one is found by typing.
 */
async function pickOnCard(cardEl: HTMLElement, label: string, type = false) {
  const field = within(cardEl).getByRole('textbox', { name: 'Pick a topic' });
  await userEvent.click(field);
  if (type) await userEvent.type(field, label.slice(0, 3));
  await userEvent.click(within(cardEl).getByRole('option', { name: new RegExp(label) }));
}

function preview(over: Partial<SpineTopicPreview> = {}) {
  return { success: true, data: { cards: [], totalFiles: 3, matchingFiles: 3, examplesByTopic: {}, dim: 4, topics: [], ...over } };
}

const api = {
  listVaults: vi.fn(),
  preview: vi.fn(),
  create: vi.fn(),
  apply: vi.fn(),
  undo: vi.fn(),
  rules: vi.fn(),
  askModel: vi.fn(),
  proposals: vi.fn(),
  onProposalsChanged: vi.fn(),
  census: vi.fn(),
  archive: vi.fn(),
};

beforeEach(() => {
  OFFER_READ_THIS_SESSION.clear();
  for (const f of Object.values(api)) f.mockReset();
  // The vault is the person's choice; most tests start with it already made.
  window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-notes');
  api.listVaults.mockResolvedValue({ success: true, vaults: [{ id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 3 }] });
  api.census.mockResolvedValue({ success: true, data: { vaults: [], unread: [], candidates: [], archived: [], at: '' } });
  api.rules.mockImplementation(async (o: { op: string }) => {
    if (o.op === 'signals') return { success: true, data: { tags: [{ value: 'jardin', files: 2 }], folders: [{ value: 'compta', files: 1 }], filesRead: 3, unreadable: 0 } };
    if (o.op === 'count') return { success: true, data: { files: 2, match: 'jardin' } };
    return { success: true, data: { rules: [] } };
  });
  (window as unknown as { mnemo: unknown }).mnemo = {
    conversation: { listVaults: api.listVaults },
    spineTopics: {
      preview: api.preview, create: api.create, apply: api.apply, undo: api.undo, rules: api.rules, askModel: api.askModel,
      proposals: api.proposals, onProposalsChanged: api.onProposalsChanged, census: api.census, archive: api.archive,
    },
  };
});

describe('which vault the studio opens on', () => {
  const vaults = [
    { id: 'C:\\v\\app-mnemosyne-plugins-ariadne', name: 'app-mnemosyne-plugins-ariadne', state: 'ACTIVE', chronicleCount: 9000 },
    { id: 'ws-code', name: 'Code', state: 'ACTIVE', chronicleCount: 29395 },
    { id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 2144 },
  ];

  it('none until the person picks — not the biggest vault, which can be the code', async () => {
    window.localStorage.removeItem('mnemo:topicStudio:vault');
    api.listVaults.mockResolvedValue({ success: true, vaults });
    api.preview.mockResolvedValue(preview());
    render(<TopicStudioPanel />);
    const select = await screen.findByRole('combobox', { name: 'Vault' });
    expect(select).toHaveValue('');
    expect(api.preview).not.toHaveBeenCalled();
    expect([...select.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Choose a vault', 'Code · 29395', 'Notes · 2144', 'app-mnemosyne-plugins-ariadne · 9000']);
    await userEvent.selectOptions(select, 'ws-notes');
    await waitFor(() => expect(api.preview).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'ws-notes' })));
    expect(window.localStorage.getItem('mnemo:topicStudio:vault')).toBe('ws-notes');
  });
});

describe('vaults by their real names, in three groups (Tony, 18/10)', () => {
  const ROWS = [
    { id: 'ws-clio', name: 'kp-mnemosyne-plugins-mnemo-clio-france', state: 'ACTIVE', chronicleCount: 89, knowledgePack: { appId: 'mnemosyne-plugins/mnemo-clio', pack: 'france' } },
    { id: 'ws-ariadne', name: 'app-mnemosyne-plugins-ariadne', state: 'ACTIVE', chronicleCount: 12, appSandbox: { appId: 'mnemosyne-plugins/ariadne' } },
    { id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 2144 },
  ];
  const getInstalled = vi.fn();

  beforeEach(() => {
    api.listVaults.mockResolvedValue({ success: true, vaults: ROWS });
    api.preview.mockResolvedValue(preview());
    getInstalled.mockReset().mockResolvedValue({
      success: true,
      plugins: [
        { id: 'mnemosyne-plugins/mnemo-clio', manifest: { displayName: 'MnemoClio' } },
        { id: 'mnemosyne-plugins/ariadne', manifest: { displayName: 'Ariadne' } },
      ],
    });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.plugins = { getInstalled };
  });

  it('the selector shows My vaults, Apps, Memory Packs, each by the name the app gives it', async () => {
    render(<TopicStudioPanel view="board" />);
    const select = await screen.findByRole('combobox', { name: 'Vault' });
    await waitFor(() => expect(within(select).getByRole('option', { name: 'MnemoClio · france · 89' })).toBeInTheDocument());
    const groups = [...select.querySelectorAll('optgroup')].map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.textContent)]);
    expect(groups).toEqual([
      ['My vaults', ['Notes · 2144']],
      ['Apps', ['Ariadne · 12']],
      ['Memory Packs', ['MnemoClio · france · 89']],
    ]);
  });

  it('the dashboard names the same vaults the same way, a pack marked as one', async () => {
    api.census.mockResolvedValue({
      success: true,
      data: {
        vaults: [
          { vaultId: 'ws-clio', name: 'kp-mnemosyne-plugins-mnemo-clio-france', isApp: false, notes: 89, sorted: 0, unsorted: 89 },
          { vaultId: 'ws-notes', name: 'Notes', isApp: false, notes: 10, sorted: 5, unsorted: 5 },
        ],
        unread: [{ vaultId: 'ws-ariadne', name: 'app-mnemosyne-plugins-ariadne', reason: 'locked' }],
        candidates: [], archived: [], at: '',
      },
    });
    window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-clio');
    const { container } = render(<TopicStudioPanel view="dashboard" />);
    const line = await screen.findByTestId('topic-vault-ws-clio');
    await waitFor(() => expect(container.querySelector('.ts-vault-title')).toHaveTextContent('MnemoClio · france'));
    expect(line).toHaveTextContent('MnemoClio · france · Memory Pack');
    expect(line).not.toHaveTextContent('kp-mnemosyne');
    expect(screen.getByTestId('topic-unread')).toHaveTextContent('Ariadne');
    expect(screen.getByTestId('topic-unread')).not.toHaveTextContent('app-mnemosyne');
  });
});

describe('the two doors, while the vault has no topic', () => {
  it('"sort for me" ticks nothing for the person, then creates a topic and its rule per tick', async () => {
    api.preview.mockResolvedValueOnce(preview()).mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.create.mockResolvedValue({ success: true, data: JARDIN });
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r1', moved: 2, files: 2 } });
    api.apply.mockImplementation(async (o: { dryRun?: boolean }) => (o.dryRun
      ? { success: true, data: { runId: '', moved: 3, files: 2 } }
      : { success: true, data: { runId: 'r1', moved: 2, files: 2 } }));
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Sort automatically/ }));
    const tile = await screen.findByRole('button', { name: /#jardin/ });
    expect(tile).toHaveAttribute('aria-pressed', 'false');
    const create = screen.getByRole('button', { name: /Create the topics \(0\)/ });
    expect(create).toBeDisabled();
    await userEvent.click(tile);
    await userEvent.click(screen.getByRole('button', { name: /Create the topics \(1\)/ }));
    // The count comes first, and nothing exists yet: no topic created, nothing applied for real.
    expect(await screen.findByTestId('topic-auto-count')).toHaveTextContent('2 notes will change topic');
    expect(api.create).not.toHaveBeenCalled();
    expect(api.apply).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    // One run for the whole door, so one Undo gives it back.
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', rules: [{ kind: 'tag', match: 'jardin', topic: 'JARDIN' }] }));
    expect(api.apply).toHaveBeenCalledTimes(2); // the dry run, then the one real run
    expect(api.create).toHaveBeenCalledWith({ label: 'jardin' });
    expect(await screen.findByRole('button', { name: /^Undo$/ })).toBeInTheDocument();
  });

  it('a property value is a tile: ticked, it becomes a topic named as written and a `key=value` rule (doc 213)', async () => {
    api.preview.mockResolvedValueOnce(preview()).mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.rules.mockImplementation(async (o: { op: string }) => {
      if (o.op === 'signals') {
        return { success: true, data: {
          tags: [], folders: [], filesRead: 4, unreadable: 0,
          properties: [{ key: 'status', label: 'Status', files: 4, values: [{ value: 'read', label: 'Read', files: 3 }, { value: 'abandoned', label: 'Abandoned', files: 1 }] }],
          pendingProperties: ['status'],
        } };
      }
      if (o.op === 'answer') return { success: true, data: { key: 'status' } };
      return { success: true, data: { rules: [] } };
    });
    api.create.mockResolvedValue({ success: true, data: { id: 'READ', label: 'Read', color: '#3fa34d', origin: 'user' } });
    api.apply.mockImplementation(async (o: { dryRun?: boolean }) => (o.dryRun
      ? { success: true, data: { runId: '', moved: 3, files: 3 } }
      : { success: true, data: { runId: 'r1', moved: 3, files: 3 } }));
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Sort automatically/ }));
    expect(await screen.findByText('Status · 4 notes')).toBeInTheDocument();
    const tile = screen.getByRole('button', { name: /^Read/ });
    expect(tile).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(tile);
    await userEvent.click(screen.getByRole('button', { name: /Create the topics \(1\)/ }));
    expect(api.apply).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true, rules: [{ kind: 'property', match: 'status=read', topic: 'Read' }] }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', rules: [{ kind: 'property', match: 'status=read', topic: 'READ' }] }));
    expect(api.create).toHaveBeenCalledWith({ label: 'Read' });
  });

  it('a value that makes no topic is offered as « Rating 5 », renamable, and a bad name stops everything before any topic exists (review F1)', async () => {
    api.preview.mockResolvedValue(preview());
    api.rules.mockImplementation(async (o: { op: string }) => (o.op === 'signals'
      ? { success: true, data: {
        tags: [], folders: [], filesRead: 4, unreadable: 0, pendingProperties: [],
        properties: [{ key: 'rating', label: 'Rating', files: 4, values: [{ value: '5', label: '5', files: 3 }, { value: '3', label: '3', files: 1 }] }],
      } }
      : { success: true, data: { rules: [] } }));
    api.create.mockResolvedValue({ success: true, data: { id: 'RATING_5', label: 'Rating 5', color: '#3fa34d', origin: 'user' } });
    api.apply.mockImplementation(async (o: { dryRun?: boolean }) => (o.dryRun
      ? { success: true, data: { runId: '', moved: 3, files: 3 } }
      : { success: true, data: { runId: 'r1', moved: 3, files: 3 } }));
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Sort automatically/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^5/ }));
    const name = screen.getByRole('textbox', { name: 'Topic for 5' });
    expect(name).toHaveValue('Rating 5');
    await userEvent.clear(name);
    await userEvent.type(name, '5');
    await userEvent.click(screen.getByRole('button', { name: /Create the topics \(1\)/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('These names give no topic: 5.');
    expect(api.apply).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
    await userEvent.clear(name);
    await userEvent.type(name, 'Five stars');
    await userEvent.click(screen.getByRole('button', { name: /Create the topics \(1\)/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ label: 'Five stars' }));
  });

  it('a card filed by a property rule says so, never « pinned » (review F2)', async () => {
    api.preview.mockResolvedValue(preview({
      topics: [JARDIN], examplesByTopic: { JARDIN: 1 },
      cards: [card({ title: 'Dune', current: 'JARDIN', declared: { spine: 'JARDIN', source: 'property', match: 'status=read' } as SpineTopicCard['declared'] })],
    }));
    render(<TopicStudioPanel view="board" />);
    expect(await screen.findByText('property status = read')).toBeInTheDocument();
    expect(screen.queryByText('pinned')).not.toBeInTheDocument();
  });

  it('« Not this one » answers the offer for that key and keeps its tiles', async () => {
    api.preview.mockResolvedValue(preview());
    api.rules.mockImplementation(async (o: { op: string }) => {
      if (o.op === 'signals') {
        return { success: true, data: {
          tags: [], folders: [], filesRead: 4, unreadable: 0,
          properties: [{ key: 'format', label: 'Format', files: 3, values: [{ value: 'book', label: 'Book', files: 2 }, { value: 'audio', label: 'Audio', files: 1 }] }],
          pendingProperties: ['format'],
        } };
      }
      return { success: true, data: { key: 'format' } };
    });
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Sort automatically/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Not this one' }));
    expect(api.rules).toHaveBeenCalledWith({ vaultId: 'ws-notes', op: 'answer', key: 'format', answer: 'dismissed' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Not this one' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^Book/ })).toBeInTheDocument();
  });

  it('the dashboard recalls an unanswered property offer, and its button opens « sort for me »', async () => {
    api.preview.mockResolvedValue(preview());
    api.rules.mockImplementation(async (o: { op: string }) => {
      if (o.op === 'offer') return { success: true, data: { properties: [{ key: 'status', label: 'Status', files: 4, values: [] }], filesRead: 4 } };
      if (o.op === 'signals') return { success: true, data: { tags: [], folders: [], properties: [], pendingProperties: [], filesRead: 4, unreadable: 0 } };
      return { success: true, data: { rules: [] } };
    });
    const onView = vi.fn();
    render(<TopicStudioPanel view="dashboard" onView={onView} />);
    const banner = await screen.findByTestId('topic-property-reminder');
    expect(banner).toHaveTextContent('Properties could sort this vault: Status.');
    await userEvent.click(within(banner).getByRole('button', { name: /Sort automatically/ }));
    expect(onView).toHaveBeenCalledWith('board');
    expect(screen.queryByTestId('topic-property-reminder')).not.toBeInTheDocument();
  });

  it('the offer card\'s link opens « sort for me » on its vault, even one that already has topics', async () => {
    api.preview.mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    render(<TopicStudioPanel view="board" openAuto={{ vaultId: 'ws-notes', at: 1 }} />);
    expect(await screen.findByTestId('topic-auto')).toBeInTheDocument();
  });

  it('a vault where no note is filed yet shows its doors, even when topics exist for another vault', async () => {
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [JARDIN], examplesByTopic: {} }));
    render(<TopicStudioPanel />);
    expect(await screen.findByRole('button', { name: /Sort automatically/ })).toBeInTheDocument();
  });
});

describe('the history', () => {
  it('every act in force can be undone, not only the last', async () => {
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.undo.mockImplementation(async (o: { op?: string }) => (o.op === 'list'
      ? { success: true, data: { runs: [
        { runId: 'new', at: '2026-10-18 03:02:07', moves: 5, pins: 5, rules: 0, ruleList: [] },
        { runId: 'old', at: '2026-10-18 03:01:08', moves: 19215, pins: 0, rules: 22, ruleList: [{ kind: 'folder', match: 'apps', spineId: 'APPS' }] },
      ] } }
      : { success: true, data: { restored: 19215, rules: 22, pins: 0, reapplied: 0, reread: 0, pendingReread: 0 } }));
    // The history lives in the Advanced view since doc 161 §15.
    render(<TopicStudioPanel view="advanced" />);
    const runs = await screen.findByTestId('topic-runs');
    await userEvent.click(within(runs).getByText('History (2)'));
    const old = within(runs).getByText('apps/').closest('.ts-run') as HTMLElement;
    await userEvent.click(within(old).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith({ vaultId: 'ws-notes', runId: 'old' }));
  });
});

describe('the board', () => {
  const cards = [
    card({ fileKey: 'a', filePath: '/v/a.md', title: 'a', proposal: { topic: 'JARDIN', strength: 'strong', score: 0.9, examples: 2 } }),
    card({ fileKey: 'b', filePath: '/v/b.md', title: 'b', proposal: { topic: 'JARDIN', strength: 'weak', score: 0.6, examples: 2 }, tags: ['jardin'] }),
  ];

  it('a proposal reaches apply only through its card, and the run can be undone', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r9', moved: 1, files: 1 } });
    api.undo.mockResolvedValue({ success: true, data: { restored: 1, rules: 0, pins: 1, reread: 0, pendingReread: 0 } });
    render(<TopicStudioPanel />);
    const applyBtn = await screen.findByRole('button', { name: /Apply \(0\)/ });
    expect(applyBtn).toBeDisabled();

    // No bulk gesture for the geometry, even on a strong proposal (doc 161 §15.2):
    // the ✓ of the card is the only way to accept it.
    const actions = within(screen.getByTestId('topic-actions')).getAllByRole('button').map(b => b.textContent);
    expect(actions).toEqual(['Ask the model', 'Apply (0)']);
    await userEvent.click(within(screen.getByTestId('topic-card-a')).getByRole('button', { name: 'Accept' }));
    await userEvent.click(await screen.findByRole('button', { name: /Apply \(1\)/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: '/v/a.md', topic: 'JARDIN' }] }));

    await userEvent.click(await screen.findByRole('button', { name: /^Undo$/ }));
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith({ vaultId: 'ws-notes', runId: 'r9' }));
  });

  it('a topic chosen in the search field of a card is a correction', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r2', moved: 1, files: 1 } });
    render(<TopicStudioPanel />);
    const b = await screen.findByTestId('topic-card-b');
    await pickOnCard(b, 'Jardin');
    await userEvent.click(await screen.findByRole('button', { name: /Apply \(1\)/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: '/v/b.md', topic: 'JARDIN' }] }));
  });

  // Doc 161 §16.2: a .docx of screenshots is known only through its pictures.
  it('a document known only through its pictures says how many, and is pinned like a note', async () => {
    const doc = card({ fileKey: 'c:/v/cours.docx', filePath: 'C:/v/Cours.docx', title: 'Cours', excerpt: '', chronicleIds: [4, 5, 6], current: 'MEDIA', pictures: 3 });
    api.preview.mockResolvedValue(preview({ cards: [doc], topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r3', moved: 3, files: 1 } });
    render(<TopicStudioPanel />);
    const c = await screen.findByTestId('topic-card-Cours');
    // Worded without a plural: "1 pictures" is what a count in the middle of a sentence gives.
    expect(within(c).getByText('Pictures from this document: 3')).toBeInTheDocument();
    await pickOnCard(c, 'Jardin');
    await userEvent.click(await screen.findByRole('button', { name: /Apply \(1\)/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: 'C:/v/Cours.docx', topic: 'JARDIN' }] }));
  });

  it('a correction shows on the card at once, even when the refreshed preview fails', async () => {
    api.preview.mockResolvedValueOnce(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } })).mockResolvedValue({ success: false, error: 'boom' });
    render(<TopicStudioPanel />);
    const b = await screen.findByTestId('topic-card-b');
    await pickOnCard(b, 'Jardin');
    expect(within(await screen.findByTestId('topic-card-b')).getByText('corrected')).toBeInTheDocument();
    // The refresh fails behind it: the board and the correction stay, the error is said.
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(within(screen.getByTestId('topic-card-b')).getByText('corrected')).toBeInTheDocument();
  });

  it('a tag on a card becomes a rule, with the count said before applying', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r3', moved: 2, files: 2 } });
    render(<TopicStudioPanel />);
    const b = await screen.findByTestId('topic-card-b');
    await userEvent.click(within(b).getByRole('button', { name: '#jardin' }));
    const composer = await screen.findByTestId('topic-rule');
    await waitFor(() => expect(within(composer).getByText('2 notes')).toBeInTheDocument());
    await userEvent.click(within(composer).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', rules: [{ kind: 'tag', match: 'jardin', topic: 'JARDIN' }] }));
  });

  it('a card a rule caught can still be corrected', async () => {
    const VOYAGES: SpineTopicDTO = { id: 'VOYAGES', label: 'Voyages', color: '#c2185b', origin: 'user' };
    const caught = card({ fileKey: 'c', filePath: '/v/c.md', title: 'c', declared: { spine: 'JARDIN', source: 'tag', match: 'jardin' } });
    api.preview.mockResolvedValue(preview({ cards: [caught], topics: [JARDIN, VOYAGES], examplesByTopic: { JARDIN: 1 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r4', moved: 1, files: 1 } });
    render(<TopicStudioPanel />);
    const c = await screen.findByTestId('topic-card-c');
    expect(c).toHaveAttribute('draggable', 'true');
    // Voyages files nothing in this vault: the field finds it once typed.
    await pickOnCard(c, 'Voyages', true);
    await userEvent.click(await screen.findByRole('button', { name: /Apply \(1\)/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: '/v/c.md', topic: 'VOYAGES' }] }));
  });

  it('a correction not yet applied survives a look at the dashboard: the panel stays mounted', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    const { rerender } = render(<TopicStudioPanel view="board" />);
    await pickOnCard(await screen.findByTestId('topic-card-b'), 'Jardin');
    expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
    rerender(<TopicStudioPanel view="dashboard" />);
    rerender(<TopicStudioPanel view="board" />);
    expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
  });

  it('Enter in the search field of a card takes the first topic it shows', async () => {
    const VOYAGES: SpineTopicDTO = { id: 'VOYAGES', label: 'Voyages', color: '#c2185b', origin: 'user' };
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN, VOYAGES], examplesByTopic: { JARDIN: 2 } }));
    render(<TopicStudioPanel />);
    const field = within(await screen.findByTestId('topic-card-b')).getByRole('textbox', { name: 'Pick a topic' });
    await userEvent.type(field, 'voy{Enter}');
    expect(within(screen.getByTestId('topic-card-b')).getByText('corrected')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
  });

  it('turning the page keeps the corrections not yet applied', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], matchingFiles: 90, examplesByTopic: { JARDIN: 2 } }));
    render(<TopicStudioPanel />);
    const b = await screen.findByTestId('topic-card-b');
    await pickOnCard(b, 'Jardin');
    expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.preview).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 40, draft: { '/v/b.md': 'JARDIN' } })));
    expect(screen.getByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
  });

  it('closing the panel during a model run stops the model', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.askModel.mockImplementation((o: { op: string }) => (o.op === 'estimate'
      ? Promise.resolve({ success: true, data: { calls: 1, notes: 2, topics: 1 } })
      : o.op === 'stop' ? Promise.resolve({ success: true, data: { stopping: true } }) : new Promise(() => {})));
    const view = render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Ask the model/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Run · 1 calls/ }));
    await waitFor(() => expect(api.askModel).toHaveBeenCalledWith(expect.objectContaining({ op: 'run' })));
    view.unmount();
    expect(api.askModel).toHaveBeenCalledWith({ vaultId: 'ws-notes', op: 'stop' });
  });

  it('the model is asked only after its number of calls is on screen, and writes nothing', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.askModel.mockImplementation(async (o: { op: string }) => (o.op === 'estimate'
      ? { success: true, data: { calls: 1, notes: 2, topics: 1 } }
      : { success: true, data: { verdicts: { b: null }, calls: 1, failedCalls: 0, unanswered: 1 } }));
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Ask the model/ }));
    expect(api.askModel).toHaveBeenCalledTimes(1);
    expect(api.askModel.mock.calls[0]![0]).toMatchObject({ op: 'estimate' });
    await userEvent.click(await screen.findByRole('button', { name: /Run · 1 calls/ }));
    await waitFor(() => expect(api.askModel).toHaveBeenCalledTimes(2));
    expect(within(await screen.findByTestId('topic-card-b')).getByText('no topic fits')).toBeInTheDocument();
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('a refusal code becomes a sentence', async () => {
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.create.mockResolvedValue({ success: false, error: 'TOPIC_EXISTS' });
    render(<TopicStudioPanel />);
    const bar = await screen.findByTestId('topic-bar');
    // A nature: refused by main (a name already on screen never reaches it).
    await userEvent.type(within(bar).getByRole('textbox'), 'Document');
    await userEvent.click(within(bar).getByRole('button', { name: 'Add topic' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A topic with this name already exists.');
  });

  it('a name already on screen is that target, in any case or accent: nothing is created (field 2026-10-21)', async () => {
    const THOUGHT: SpineTopicDTO = { id: 'THOUGHT', label: 'Thought', color: '#ce93d8', origin: 'system' };
    api.preview.mockResolvedValue(preview({ cards, topics: [JARDIN, THOUGHT], examplesByTopic: { JARDIN: 2 } }));
    api.create.mockClear();
    render(<TopicStudioPanel />);
    const bar = await screen.findByTestId('topic-bar');
    await userEvent.type(within(bar).getByRole('textbox'), 'jardín');
    await userEvent.click(within(bar).getByRole('button', { name: 'Add topic' }));
    expect(api.create).not.toHaveBeenCalled();
  });

  it('a failed preview says so and offers a retry', async () => {
    api.preview.mockResolvedValue({ success: false, error: 'VAULT_NOT_ACTIVE' });
    render(<TopicStudioPanel />);
    expect(await screen.findByText(/not mounted right now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('what agents proposed (doc 161 §14)', () => {
  const proposal = (over: Partial<SpineTopicAgentProposal>): SpineTopicAgentProposal => ({
    id: 1, kind: 'file', fileKey: 'k', filePath: '/v/k.md', ruleKind: null, match: null, topic: 'JARDIN',
    topicLabel: null, agent: 'Claude Code', source: 'Mnemosyne OS actions', why: 'talks about sowing', createdAt: '', ...over,
  });
  const agentState = (proposals: SpineTopicAgentProposal[], pruned = { missingFile: 0, unknownTopic: 0, settled: 0 }) => ({ proposals, pruned });

  it('an agent card says who proposed and why, and reaches apply only through the gesture', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({ proposal: { topic: 'X', strength: 'strong', score: 0.9, examples: 3 } })],
      topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
      agent: agentState([proposal({})]),
    }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r', moved: 1, files: 1 } });
    render(<TopicStudioPanel />);
    const c = await screen.findByTestId('topic-card-k');
    expect(c).toHaveClass('ts-k-agent');
    expect(c).toHaveTextContent('proposed by Claude Code via Mnemosyne OS actions');
    expect(c).toHaveTextContent('talks about sowing');
    expect(api.apply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: "Accept the agents' proposals (1)" }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply (1)' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: '/v/k.md', topic: 'JARDIN' }] }));
  });

  it('a topic the agent proposes is created by the person, never accepted before it exists', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
      agent: agentState([
        proposal({ id: 2, kind: 'topic', fileKey: null, filePath: null, topic: 'VOYAGES', topicLabel: 'Voyages', why: null }),
        proposal({ id: 1, topic: 'VOYAGES', topicLabel: 'Voyages' }),
      ]),
    }));
    api.create.mockResolvedValue({ success: true, data: { id: 'VOYAGES', label: 'Voyages', color: '#000', origin: 'user' } });
    render(<TopicStudioPanel />);
    const c = await screen.findByTestId('topic-card-k');
    expect(c).toHaveTextContent('Voyages');
    expect(c).toHaveTextContent('new topic');
    expect(within(c).queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Accept the agents/ })).toBeNull();
    await userEvent.click(within(screen.getByTestId('topic-agent-topic-VOYAGES')).getByRole('button', { name: 'Create' }));
    expect(api.create).toHaveBeenCalledWith({ label: 'Voyages' });
  });

  it('a proposed rule is counted before it can be applied, and a dismissal is the person saying no', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
      agent: agentState([proposal({ id: 7, kind: 'rule', fileKey: null, filePath: null, ruleKind: 'tag', match: 'jardin' })]),
    }));
    api.proposals.mockResolvedValue({ success: true, data: { dismissed: 1 } });
    // The count is held back: while it is not known, Apply cannot be pressed.
    let answerCount: (v: unknown) => void = () => undefined;
    api.rules.mockImplementation((o: { op: string }) => (o.op === 'count'
      ? new Promise(resolve => { answerCount = resolve; })
      : Promise.resolve({ success: true, data: { rules: [] } })));
    render(<TopicStudioPanel />);
    const row = await screen.findByTestId('topic-agent-rule-jardin');
    await userEvent.click(within(row).getByRole('button', { name: 'Count and review' }));
    await waitFor(() => expect(api.rules).toHaveBeenCalledWith(expect.objectContaining({ op: 'count', kind: 'tag', match: 'jardin' })));
    const composer = await screen.findByTestId('topic-rule');
    expect(within(composer).getByRole('button', { name: 'Apply' })).toBeDisabled();
    answerCount({ success: true, data: { files: 2, match: 'jardin', unreadable: 0 } });
    await waitFor(() => expect(within(composer).getByRole('button', { name: 'Apply' })).toBeEnabled());
    expect(api.apply).not.toHaveBeenCalled();
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss this proposal' }));
    await waitFor(() => expect(api.proposals).toHaveBeenCalledWith({ vaultId: 'ws-notes', op: 'dismiss', ids: [7] }));
  });

  it('the ✕ on an agent card dismisses that proposal, and nothing else', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 }, agent: agentState([proposal({ id: 9 })]),
    }));
    api.proposals.mockResolvedValue({ success: true, data: { dismissed: 1 } });
    render(<TopicStudioPanel />);
    const c = await screen.findByTestId('topic-card-k');
    await userEvent.click(within(c).getByRole('button', { name: 'Dismiss this proposal' }));
    await waitFor(() => expect(api.proposals).toHaveBeenCalledWith({ vaultId: 'ws-notes', op: 'dismiss', ids: [9] }));
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('no "see them on the cards" while the vault has no topic: the board could not open', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({})], topics: [], agent: agentState([
        proposal({ id: 2, kind: 'topic', fileKey: null, filePath: null, topic: 'VOYAGES', topicLabel: 'Voyages' }),
        proposal({ id: 1, topic: 'VOYAGES', topicLabel: 'Voyages' }),
      ]),
    }));
    render(<TopicStudioPanel />);
    const strip = await screen.findByTestId('topic-agent');
    expect(within(strip).getByRole('button', { name: 'Create' })).toBeInTheDocument();
    expect(within(strip).queryByRole('button', { name: /see them on the cards/ })).toBeNull();
  });

  it('says how many outdated proposals were removed, and redraws when an agent proposes', async () => {
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 }, agent: agentState([], { missingFile: 2, unknownTopic: 1, settled: 4 }) }));
    let push: (() => void) | null = null;
    api.onProposalsChanged.mockImplementation((cb: () => void) => { push = cb; return () => { push = null; }; });
    const view = render(<TopicStudioPanel />);
    expect(await screen.findByText('3 outdated proposals removed (note gone or topic deleted)')).toBeInTheDocument();
    const before = api.preview.mock.calls.length;
    push!();
    await waitFor(() => expect(api.preview.mock.calls.length).toBe(before + 1));
    view.unmount();
    expect(push).toBeNull();
  });
});

/** 2026-11-14 audit fixes, each test failing on the code before it. */
describe('the corrections not applied when the page is left (SPINE-7)', () => {
  const boardCards = [
    card({ fileKey: 'b', filePath: '/v/b.md', title: 'b', proposal: { topic: 'JARDIN', strength: 'weak', score: 0.6, examples: 2 } }),
  ];

  it('the Settings container is told the board holds a draft, and its Save applies it as one run', async () => {
    api.preview.mockResolvedValue(preview({ cards: boardCards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r7', moved: 1, files: 1 } });
    const guards = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={guards.registry}>
        <TopicStudioPanel />
      </SettingsLeaveGuardContext.Provider>,
    );
    await pickOnCard(await screen.findByTestId('topic-card-b'), 'Jardin');
    await waitFor(() => expect(guards.current()?.dirty).toBe(true));

    let saved: boolean | null = null;
    await act(async () => { saved = await guards.current()!.save(); });
    expect(saved).toBe(true);
    expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', assignments: [{ filePath: '/v/b.md', topic: 'JARDIN' }] });
    await waitFor(() => expect(guards.current()?.dirty).toBe(false));
  });

  it('a refused apply keeps the person here, on the board where the refusal is said', async () => {
    api.preview.mockResolvedValue(preview({ cards: boardCards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.apply.mockResolvedValue({ success: false, error: 'TOPIC_TIMEOUT' });
    const onView = vi.fn();
    const guards = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={guards.registry}>
        <TopicStudioPanel view="board" onView={onView} />
      </SettingsLeaveGuardContext.Provider>,
    );
    await pickOnCard(await screen.findByTestId('topic-card-b'), 'Jardin');
    await waitFor(() => expect(guards.current()?.dirty).toBe(true));

    let saved: boolean | null = null;
    await act(async () => { saved = await guards.current()!.save(); });
    expect(saved).toBe(false);
    expect(onView).toHaveBeenCalledWith('board');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(guards.current()?.dirty).toBe(true);
  });

  // Review F4: « Save » during an Apply answered false in silence.
  it('a Save asked while Apply runs waits for that same run: one apply, and the page may be left', async () => {
    api.preview.mockResolvedValue(preview({ cards: boardCards, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    let finish: (v: unknown) => void = () => undefined;
    api.apply.mockImplementation(() => new Promise(r => { finish = r; }));
    const guards = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={guards.registry}>
        <TopicStudioPanel />
      </SettingsLeaveGuardContext.Provider>,
    );
    await pickOnCard(await screen.findByTestId('topic-card-b'), 'Jardin');
    await userEvent.click(await screen.findByRole('button', { name: /Apply \(1\)/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));

    let saved: boolean | null = null;
    await act(async () => {
      const leaving = guards.current()!.save();
      finish({ success: true, data: { runId: 'r8', moved: 1, files: 1 } });
      saved = await leaving;
    });
    expect(saved).toBe(true);
    expect(api.apply).toHaveBeenCalledTimes(1);
  });

  it('a Save asked while another run holds the studio says so, and the person stays', async () => {
    const tagged = [card({ fileKey: 'b', filePath: '/v/b.md', title: 'b', tags: ['jardin'], proposal: { topic: 'JARDIN', strength: 'weak', score: 0.6, examples: 2 } })];
    api.preview.mockResolvedValue(preview({ cards: tagged, topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    let finish: (v: unknown) => void = () => undefined;
    api.apply.mockImplementation(() => new Promise(r => { finish = r; }));
    const onView = vi.fn();
    const guards = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={guards.registry}>
        <TopicStudioPanel view="board" onView={onView} />
      </SettingsLeaveGuardContext.Provider>,
    );
    await pickOnCard(await screen.findByTestId('topic-card-b'), 'Jardin');
    // A rule from the card's tag: counted, then applied, and still running.
    await userEvent.click(within(screen.getByTestId('topic-card-b')).getByRole('button', { name: '#jardin' }));
    const composer = await screen.findByTestId('topic-rule');
    await waitFor(() => expect(within(composer).getByRole('button', { name: 'Apply' })).toBeEnabled());
    await userEvent.click(within(composer).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));

    let saved: boolean | null = null;
    await act(async () => { saved = await guards.current()!.save(); });
    expect(saved).toBe(false);
    expect(onView).toHaveBeenCalledWith('board');
    expect(await screen.findByRole('alert')).toHaveTextContent('Another run is in progress: the corrections are not applied yet.');
    expect(api.apply).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ success: true, data: { runId: 'r1', moved: 2, files: 2 } }); });
  });
});

describe('a topic name that gives back a topic renamed since (review F3)', () => {
  it('is said on the board: nothing of that name appears', async () => {
    const RENAMED: SpineTopicDTO = { id: 'JARDIN', label: 'Potager', color: '#3fa34d', origin: 'user' };
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [RENAMED], examplesByTopic: { JARDIN: 2 } }));
    api.create.mockResolvedValue({ success: true, data: { ...RENAMED, existed: true } });
    render(<TopicStudioPanel />);
    const bar = await screen.findByTestId('topic-bar');
    await userEvent.type(within(bar).getByRole('textbox', { name: 'Topic name' }), 'Jardin{Enter}');
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ label: 'Jardin' }));
    expect(await screen.findByRole('status')).toHaveTextContent('“Jardin” already belongs to “Potager”.');
  });
});

describe('removing a rule (SPINE-6)', () => {
  it('counts first, says how many notes may lose the topic, removes on the second click, then says what was filed elsewhere', async () => {
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.undo.mockResolvedValue({ success: true, data: { runs: [] } });
    api.rules.mockImplementation(async (o: { op: string }) => {
      if (o.op === 'list') return { success: true, data: { rules: [{ kind: 'tag', match: 'jardin', spineId: 'JARDIN', runId: 'r1', createdAt: '' }] } };
      if (o.op === 'count') return { success: true, data: { files: 5, match: 'jardin', unreadable: 0 } };
      if (o.op === 'remove') return { success: true, data: { reapplied: 2, reread: 0, pendingReread: 0 } };
      return { success: true, data: {} };
    });
    render(<TopicStudioPanel view="advanced" />);
    await userEvent.click(await screen.findByText('Rules (1)'));

    await userEvent.click(screen.getByRole('button', { name: 'Remove rule #jardin' }));
    const ask = await screen.findByTestId('topic-rule-remove');
    await waitFor(() => expect(ask).toHaveTextContent('Remove the rule #jardin: up to 5 notes lose this topic.'));
    expect(api.rules).toHaveBeenCalledWith(expect.objectContaining({ op: 'count', kind: 'tag', match: 'jardin' }));
    expect(api.rules).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'remove' }));

    await userEvent.click(within(ask).getByRole('button', { name: 'Remove rule' }));
    await waitFor(() => expect(api.rules).toHaveBeenCalledWith({ vaultId: 'ws-notes', op: 'remove', kind: 'tag', match: 'jardin' }));
    expect(await screen.findByText('Rule removed. Notes filed elsewhere: 2.')).toBeInTheDocument();
  });

  it('Cancel removes nothing', async () => {
    api.preview.mockResolvedValue(preview({ cards: [card({})], topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    api.undo.mockResolvedValue({ success: true, data: { runs: [] } });
    api.rules.mockImplementation(async (o: { op: string }) => {
      if (o.op === 'list') return { success: true, data: { rules: [{ kind: 'folder', match: 'compta', spineId: 'JARDIN', runId: null, createdAt: '' }] } };
      if (o.op === 'count') return { success: true, data: { files: 3, match: 'compta', unreadable: 0 } };
      return { success: true, data: {} };
    });
    render(<TopicStudioPanel view="advanced" />);
    await userEvent.click(await screen.findByText('Rules (1)'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove rule compta/' }));
    const ask = await screen.findByTestId('topic-rule-remove');
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('topic-rule-remove')).not.toBeInTheDocument();
    expect(api.rules).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'remove' }));
  });
});

describe('the model the board asks (SPINE-9)', () => {
  it('is named, local or cloud, before « Run », with where it is chosen', async () => {
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.tasks = {
      getRouting: vi.fn().mockResolvedValue({ success: true, data: {
        tasks: {}, localModels: [],
        resolved: [{ id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:gemini-3.5-flash', mode: 'cloud' }],
      } }),
    };
    api.preview.mockResolvedValue(preview({
      cards: [card({ fileKey: 'b', filePath: '/v/b.md', title: 'b', proposal: { topic: 'JARDIN', strength: 'weak', score: 0.6, examples: 2 } })],
      topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
    }));
    api.askModel.mockResolvedValue({ success: true, data: { calls: 1, notes: 1, topics: 1 } });
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Ask the model/ }));
    expect(await screen.findByTestId('spine-sort-model')).toHaveTextContent('Uses gemini-3.5-flash (cloud) for “Spine sorting”. Chosen in Dream › Models.');
    expect(api.askModel).toHaveBeenCalledTimes(1);
  });

  it('a routing table it cannot read is said, never guessed', async () => {
    api.preview.mockResolvedValue(preview({
      cards: [card({ fileKey: 'b', filePath: '/v/b.md', title: 'b', proposal: { topic: 'JARDIN', strength: 'weak', score: 0.6, examples: 2 } })],
      topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
    }));
    api.askModel.mockResolvedValue({ success: true, data: { calls: 1, notes: 1, topics: 1 } });
    render(<TopicStudioPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Ask the model/ }));
    expect(await screen.findByTestId('spine-sort-model')).toHaveTextContent('The model for “Spine sorting” could not be read.');
  });
});

describe('the studio at a readable size (SPINE-10)', () => {
  it('nothing in the stylesheet is under 12 px, the card gestures are 13 px words', async () => {
    expect(TOPIC_STUDIO_CSS).not.toMatch(/font-size: (9|10|11)(\.\d+)?px/);
    expect(TOPIC_STUDIO_CSS).toContain('.ts-mini { padding: 4px 10px; font-size: 13px;');
    expect(TOPIC_STUDIO_CSS).toContain('.ts-why { color: var(--text-secondary); font-size: 12px; }');

    api.preview.mockResolvedValue(preview({
      cards: [card({ fileKey: 'a', filePath: '/v/a.md', title: 'a', proposal: { topic: 'JARDIN', strength: 'strong', score: 0.9, examples: 2 } })],
      topics: [JARDIN], examplesByTopic: { JARDIN: 2 },
    }));
    render(<TopicStudioPanel />);
    const accept = within(await screen.findByTestId('topic-card-a')).getByRole('button', { name: 'Accept' });
    expect(accept).toHaveTextContent('Accept');
    expect(accept).toHaveClass('ts-mini');
  });
});

describe('a filed note of an Obsidian vault can carry its topic in its header (doc 174 §19)', () => {
  it('offered on a card filed by a pin or a rule, never on one its own header already files', async () => {
    resetObsidianVaultsCache();
    const m = window.mnemo as unknown as Record<string, unknown>;
    m.profile = { get: vi.fn().mockResolvedValue({ obsidianUser: true }) };
    m.obsidian = { vaults: vi.fn().mockResolvedValue({ success: true, data: { vaults: [{ path: '/v', name: 'v' }] } }), noteTopic: vi.fn() };
    const pinned = card({ fileKey: 'p', filePath: '/v/p.md', title: 'p', declared: { spine: 'JARDIN', source: 'pin' } });
    const own = card({ fileKey: 'o', filePath: '/v/o.md', title: 'o', declared: { spine: 'JARDIN', source: 'frontmatter' } });
    const loose = card({ fileKey: 'l', filePath: '/v/l.md', title: 'l', proposal: { topic: 'JARDIN', strength: 'strong', score: 0.9, examples: 2 } });
    api.preview.mockResolvedValue(preview({ cards: [pinned, own, loose], topics: [JARDIN], examplesByTopic: { JARDIN: 2 } }));
    render(<TopicStudioPanel />);
    const p = await screen.findByTestId('topic-card-p');
    await waitFor(() => expect(within(p).getByTestId('note-topic')).toBeInTheDocument());
    expect(within(screen.getByTestId('topic-card-o')).queryByTestId('note-topic')).toBeNull();
    expect(within(screen.getByTestId('topic-card-l')).queryByTestId('note-topic')).toBeNull();
    resetObsidianVaultsCache();
  });
});
