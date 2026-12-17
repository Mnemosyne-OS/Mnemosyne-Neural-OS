// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicDashboard — the cable between the dashboard and spine:topics:* (doc 161 §15).
 *
 * What this pins is what only the screen decides: the archive is offered with
 * what was counted and undone as one gesture; no vault is picked for the
 * person; a tag is counted BEFORE any topic or rule exists; a "no" is kept; the
 * geometry's groups only appear once two topics reach the floor.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TopicStudioPanel from './TopicStudioPanel';
import { clearSignalsCache } from './topicDashboardModel';

const JARDIN: SpineTopicDTO = { id: 'JARDIN', label: 'Jardin', color: '#3fa34d', origin: 'user' };
const RAG: SpineTopicDTO = { id: 'RAG', label: 'rag', color: '#546e7a', origin: 'user' };

const census = (over: Partial<SpineTopicCensus> = {}): { success: true; data: SpineTopicCensus } => ({
  success: true,
  data: {
    vaults: [
      { vaultId: 'ws-code', name: 'Code', isApp: false, notes: 973, sorted: 708, unsorted: 265 },
      { vaultId: 'ws-notes', name: 'Notes', isApp: false, notes: 422, sorted: 0, unsorted: 422 },
      { vaultId: 'ws-app', name: 'app-mnemosyne-plugins-ariadne', isApp: true, notes: 0, sorted: 0, unsorted: 0 },
    ],
    unread: [{ vaultId: 'ws-j', name: 'Journal', reason: 'SUSPENDED' }],
    candidates: [{ id: 'GELATO', label: 'Gelato' }, { id: 'YOGA', label: 'Yoga' }],
    archived: [],
    at: '',
    ...over,
  },
});

const preview = (over: Partial<SpineTopicPreview> = {}) =>
  ({ success: true, data: { cards: [], totalFiles: 422, matchingFiles: 422, examplesByTopic: {}, dim: 4, topics: [JARDIN], ...over } });

const api = {
  listVaults: vi.fn(), preview: vi.fn(), create: vi.fn(), apply: vi.fn(), undo: vi.fn(), rules: vi.fn(),
  askModel: vi.fn(), proposals: vi.fn(), onProposalsChanged: vi.fn(), census: vi.fn(), archive: vi.fn(),
};

const VOY: SpineTopicDTO = { id: 'VOYAGES', label: 'Voyages', color: '#c2185b', origin: 'user' };
const strongTo = (topic: string) => ({ topic, strength: 'strong' as const, score: 0.9, examples: 12 });
const geoCard = (p: string, over: Partial<SpineTopicCard> = {}): SpineTopicCard => ({
  fileKey: p, filePath: p, title: p.replace(/^.*\//, '').replace(/\.md$/, ''), excerpt: '', chronicleIds: [1], current: 'NOTE',
  tags: [], folders: [], declared: null, draft: null, proposal: strongTo('JARDIN'), ...over,
});

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  window.localStorage.clear();
  clearSignalsCache();
  api.listVaults.mockResolvedValue({ success: true, vaults: [
    { id: 'ws-code', name: 'Code', state: 'ACTIVE' }, { id: 'ws-notes', name: 'Notes', state: 'ACTIVE' },
  ] });
  api.census.mockResolvedValue(census());
  api.preview.mockResolvedValue(preview());
  api.rules.mockImplementation(async (o: { op: string }) => {
    if (o.op === 'signals') return { success: true, data: { tags: [{ value: 'rag', files: 23 }, { value: 'seul', files: 1 }], folders: [], filesRead: 422, unreadable: 0 } };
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

describe('the archive offer', () => {
  it('says what was counted and what was not, archives what was shown, and undoes it as one', async () => {
    api.archive.mockImplementation(async (o: { op: string }) => (o.op === 'archive'
      ? { success: true, data: { batch: 'b-1', archived: 2, skipped: 0, unread: 1 } }
      : { success: true, data: { restored: 2 } }));
    render(<TopicStudioPanel view="dashboard" />);
    const offer = await screen.findByTestId('topic-archive-offer');
    expect(within(offer).getByText('Topics made by the model that file no note: 2')).toBeInTheDocument();
    expect(within(offer).getByText(/Counted in 3 vaults read · vaults not read: 1/)).toBeInTheDocument();
    expect(api.archive).not.toHaveBeenCalled();

    await userEvent.click(within(offer).getByRole('button', { name: 'Archive (2)' }));
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith({ op: 'archive', ids: ['GELATO', 'YOGA'] }));
    // The census is counted again after the write.
    await waitFor(() => expect(api.census).toHaveBeenLastCalledWith({ fresh: true }));

    const done = await screen.findByTestId('topic-archive-done');
    await userEvent.click(within(done).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith({ op: 'restore', batch: 'b-1' }));
  });

  it('a refusal becomes a sentence, and nothing is said archived', async () => {
    api.archive.mockResolvedValue({ success: false, error: 'NOTHING_TO_ARCHIVE' });
    render(<TopicStudioPanel view="dashboard" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive (2)' }));
    expect(await screen.findByText('Nothing left to archive: these topics file notes now.')).toBeInTheDocument();
    expect(screen.queryByTestId('topic-archive-done')).not.toBeInTheDocument();
  });
});

describe('what the census could not read', () => {
  it('names the unread vaults on the dashboard, even when nothing is offered for archive', async () => {
    api.census.mockResolvedValue(census({ candidates: [], unread: [{ vaultId: 'ws-j', name: 'Journal', reason: 'SUSPENDED' }] }));
    render(<TopicStudioPanel view="dashboard" />);
    expect(await screen.findByTestId('topic-unread')).toHaveTextContent('Vaults not read: Journal');
    expect(screen.queryByTestId('topic-archive-offer')).not.toBeInTheDocument();
  });

  it('a remembered vault the census could not read keeps its name, never its path', async () => {
    const JOURNAL = 'C:\\Users\\x\\infinity\\journal-personnel';
    window.localStorage.setItem('mnemo:topicStudio:vault', JOURNAL);
    api.listVaults.mockResolvedValue({ success: true, vaults: [{ id: JOURNAL, name: 'Journal personnel', state: 'ACTIVE' }] });
    api.census.mockResolvedValue(census({ unread: [{ vaultId: JOURNAL, name: 'Journal personnel', reason: 'disk I/O error' }] }));
    render(<TopicStudioPanel view="dashboard" />);
    const section = await screen.findByTestId('topic-vault-section');
    expect(within(section).getByText('Journal personnel')).toBeInTheDocument();
    expect(within(section).queryByText(/Users/)).not.toBeInTheDocument();
  });
});

describe('the archive gesture across tabs', () => {
  it('its Undo survives a look at another tab', async () => {
    api.archive.mockResolvedValue({ success: true, data: { batch: 'b-7', archived: 2, skipped: 0, unread: 0 } });
    const { rerender } = render(<TopicStudioPanel view="dashboard" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Archive (2)' }));
    await screen.findByTestId('topic-archive-done');
    rerender(<TopicStudioPanel view="advanced" />);
    rerender(<TopicStudioPanel view="dashboard" />);
    const done = await screen.findByTestId('topic-archive-done');
    api.archive.mockResolvedValue({ success: true, data: { restored: 2 } });
    await userEvent.click(within(done).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.archive).toHaveBeenLastCalledWith({ op: 'restore', batch: 'b-7' }));
  });

  it('a topic restored from Advanced is that one only', async () => {
    api.census.mockResolvedValue(census({ archived: [
      { id: 'GELATO', label: 'Gelato', origin: 'llm', archivedAt: '2026-10-18 06:00:00' },
      { id: 'YOGA', label: 'Yoga', origin: 'llm', archivedAt: '2026-10-18 06:00:00' },
    ] }));
    api.archive.mockResolvedValue({ success: true, data: { restored: 1 } });
    render(<TopicStudioPanel view="advanced" />);
    const list = await screen.findByTestId('topic-archived');
    await userEvent.click(within(list).getByText('Archived topics (2)'));
    await userEvent.click(within(list).getByRole('button', { name: 'Restore Yoga' }));
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith({ op: 'restore', ids: ['YOGA'] }));
  });
});

/**
 * 2026-11-14 audit, SPINE-1: a topic's name could not be corrected anywhere;
 * typing it again in another case gave the old one back (same folded id).
 */
describe('a topic renamed from its chip (SPINE-1)', () => {
  beforeEach(() => window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-notes'));

  it('Enter writes the new label, then the page and the census are read again; a built-in has no Rename', async () => {
    const setLabel = vi.fn().mockResolvedValue({ success: true });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.spineStudio = { setLabel };
    const THOUGHT: SpineTopicDTO = { id: 'THOUGHT', label: 'Thought', color: '#ce93d8', origin: 'system' };
    api.preview.mockResolvedValue(preview({ topics: [JARDIN, THOUGHT], examplesByTopic: { JARDIN: 4, THOUGHT: 2 } }));
    render(<TopicStudioPanel view="dashboard" />);

    const chip = await screen.findByTestId('topic-here-JARDIN');
    expect(within(screen.getByTestId('topic-here-THOUGHT')).queryByRole('button', { name: 'Rename' })).toBeNull();
    const before = api.preview.mock.calls.length;
    await userEvent.click(within(chip).getByRole('button', { name: 'Rename' }));
    const field = within(chip).getByRole('textbox', { name: 'New name' });
    expect(field).toHaveValue('Jardin');
    await userEvent.clear(field);
    await userEvent.type(field, 'Potager{Enter}');

    await waitFor(() => expect(setLabel).toHaveBeenCalledWith('JARDIN', 'Potager'));
    await waitFor(() => expect(api.preview.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(api.census).toHaveBeenLastCalledWith({ fresh: true }));
  });

  it('a refused rename is said, and nothing is read again', async () => {
    const setLabel = vi.fn().mockResolvedValue({ success: false, error: 'TOPIC_UNKNOWN' });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.spineStudio = { setLabel };
    api.preview.mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 4 } }));
    render(<TopicStudioPanel view="dashboard" />);

    const chip = await screen.findByTestId('topic-here-JARDIN');
    await userEvent.click(within(chip).getByRole('button', { name: 'Rename' }));
    await userEvent.type(within(chip).getByRole('textbox', { name: 'New name' }), 's{Enter}');
    await waitFor(() => expect(setLabel).toHaveBeenCalledWith('JARDIN', 'Jardins'));
    expect(await within(screen.getByTestId('topic-vault-section')).findByRole('alert')).toBeInTheDocument();
    expect(api.census).not.toHaveBeenCalledWith({ fresh: true });
  });

  it('a name main says is taken (another window, meanwhile) is said in words with the topic that holds it (doc 169 §11.7)', async () => {
    const setLabel = vi.fn().mockResolvedValue({ success: false, error: 'NAME_TAKEN', detail: 'Verger' });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.spineStudio = { setLabel };
    api.preview.mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 4 } }));
    render(<TopicStudioPanel view="dashboard" />);

    const chip = await screen.findByTestId('topic-here-JARDIN');
    await userEvent.click(within(chip).getByRole('button', { name: 'Rename' }));
    await userEvent.type(within(chip).getByRole('textbox', { name: 'New name' }), 's{Enter}');
    const alert = await within(screen.getByTestId('topic-vault-section')).findByRole('alert');
    expect(alert).toHaveTextContent('“Jardins” already belongs to “Verger”.');
    expect(alert).not.toHaveTextContent('NAME_TAKEN');
  });

  // Review F3: the id keeps the first name, so two topics could end up with one name.
  it('a name another topic already holds is refused and said; the chip keeps its name', async () => {
    const setLabel = vi.fn().mockResolvedValue({ success: true });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.spineStudio = { setLabel };
    const POTAGER: SpineTopicDTO = { id: 'POTAGER', label: 'Potager', color: '#3f6ba3', origin: 'user' };
    api.preview.mockResolvedValue(preview({ topics: [JARDIN, POTAGER], examplesByTopic: { JARDIN: 4, POTAGER: 2 } }));
    render(<TopicStudioPanel view="dashboard" />);

    const chip = await screen.findByTestId('topic-here-JARDIN');
    await userEvent.click(within(chip).getByRole('button', { name: 'Rename' }));
    await userEvent.clear(within(chip).getByRole('textbox', { name: 'New name' }));
    await userEvent.type(within(chip).getByRole('textbox', { name: 'New name' }), 'potager{Enter}');

    expect(await within(screen.getByTestId('topic-vault-section')).findByRole('alert')).toHaveTextContent('“potager” already belongs to “Potager”.');
    expect(setLabel).not.toHaveBeenCalled();
    expect(screen.getByTestId('topic-here-JARDIN')).toHaveTextContent('Jardin');
  });

  it('a name another topic still holds by its id is refused too: « Jardin » renamed « Potager » keeps JARDIN', async () => {
    const setLabel = vi.fn().mockResolvedValue({ success: true });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.spineStudio = { setLabel };
    const RENAMED: SpineTopicDTO = { id: 'JARDIN', label: 'Potager', color: '#3fa34d', origin: 'user' };
    api.preview.mockResolvedValue(preview({ topics: [RENAMED, VOY], examplesByTopic: { JARDIN: 4, VOYAGES: 2 } }));
    render(<TopicStudioPanel view="dashboard" />);

    const chip = await screen.findByTestId('topic-here-VOYAGES');
    await userEvent.click(within(chip).getByRole('button', { name: 'Rename' }));
    await userEvent.clear(within(chip).getByRole('textbox', { name: 'New name' }));
    await userEvent.type(within(chip).getByRole('textbox', { name: 'New name' }), 'Jardin{Enter}');

    expect(await within(screen.getByTestId('topic-vault-section')).findByRole('alert')).toHaveTextContent('“Jardin” already belongs to “Potager”.');
    expect(setLabel).not.toHaveBeenCalled();
  });

  it('a typed name that gives back a topic renamed since is said, and stays in the field', async () => {
    // JARDIN was renamed « Potager »: `create` folds « Jardin » onto its id and hands it back.
    const RENAMED: SpineTopicDTO = { id: 'JARDIN', label: 'Potager', color: '#3fa34d', origin: 'user' };
    api.preview.mockResolvedValue(preview({ topics: [RENAMED], examplesByTopic: { JARDIN: 4 } }));
    api.create.mockResolvedValue({ success: true, data: { ...RENAMED, existed: true } });
    render(<TopicStudioPanel view="dashboard" />);

    const section = await screen.findByTestId('topic-vault-section');
    const field = await within(section).findByRole('textbox', { name: 'Topic name' });
    await userEvent.type(field, 'Jardin{Enter}');
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ label: 'Jardin' }));
    expect(await within(section).findByRole('status')).toHaveTextContent('“Jardin” already belongs to “Potager”.');
    expect(field).toHaveValue('Jardin');
  });
});

describe('the vault lines', () => {
  it('lists the vaults with notes and picks none for the person; a click picks and is remembered', async () => {
    render(<TopicStudioPanel view="dashboard" />);
    await screen.findByTestId('topic-vault-ws-notes');
    // Most to sort first; the empty sandbox is counted, not listed.
    expect(screen.getAllByTestId(/^topic-vault-ws-/).map(el => el.dataset.testid)).toEqual(['topic-vault-ws-notes', 'topic-vault-ws-code']);
    expect(screen.getByText('Vaults with no note (app sandboxes included): 1')).toBeInTheDocument();
    expect(screen.getByText('Pick a vault in the list.')).toBeInTheDocument();
    expect(api.preview).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('topic-vault-ws-notes'));
    await waitFor(() => expect(api.preview).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'ws-notes' })));
    expect(window.localStorage.getItem('mnemo:topicStudio:vault')).toBe('ws-notes');
    expect(await screen.findByTestId('topic-vault-section')).toBeInTheDocument();
  });
});

describe('the grouped decisions', () => {
  beforeEach(() => window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-notes'));

  it('a vault page that cannot be read says so and offers a retry, never an endless loading', async () => {
    api.preview.mockResolvedValue({ success: false, error: 'VAULT_NOT_ACTIVE' });
    render(<TopicStudioPanel view="dashboard" />);
    const section = await screen.findByTestId('topic-vault-section');
    expect(await within(section).findByText(/not mounted/i)).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.preview.mock.calls.length).toBeGreaterThan(1));
  });

  it('a tag is counted before any topic or rule exists, then made a topic and filed in one run', async () => {
    api.apply.mockImplementation(async (o: { dryRun?: boolean }) => (o.dryRun
      ? { success: true, data: { runId: '', moved: 30, files: 21 } }
      : { success: true, data: { runId: 'r-1', moved: 30, files: 21 } }));
    api.create.mockResolvedValue({ success: true, data: { ...RAG, existed: false } });
    render(<TopicStudioPanel view="dashboard" />);
    const row = await screen.findByTestId('topic-decision-tag:rag');
    // A tag on one note is not a group.
    expect(screen.queryByTestId('topic-decision-tag:seul')).not.toBeInTheDocument();

    await userEvent.click(within(row).getByRole('button', { name: 'Make it a topic' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', dryRun: true, rules: [{ kind: 'tag', match: 'rag', topic: 'rag' }] }));
    expect(api.create).not.toHaveBeenCalled();
    expect(await within(row).findByText('21 notes will change topic')).toBeInTheDocument();

    await userEvent.click(within(row).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ label: 'rag' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({ vaultId: 'ws-notes', rules: [{ kind: 'tag', match: 'rag', topic: 'RAG' }] }));
    expect(await screen.findByText('21 notes filed')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.undo).toHaveBeenCalledWith({ vaultId: 'ws-notes', runId: 'r-1' }));
  });

  it('a count of zero cannot be confirmed', async () => {
    api.apply.mockResolvedValue({ success: true, data: { runId: '', moved: 0, files: 0 } });
    render(<TopicStudioPanel view="dashboard" />);
    const row = await screen.findByTestId('topic-decision-tag:rag');
    await userEvent.click(within(row).getByRole('button', { name: 'Make it a topic' }));
    expect(await within(row).findByText('0 notes will change topic')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('reads the tags of a vault once, not at every look at the dashboard', async () => {
    const { rerender } = render(<TopicStudioPanel view="dashboard" />);
    await screen.findByTestId('topic-decision-tag:rag');
    rerender(<TopicStudioPanel view="board" />);
    rerender(<TopicStudioPanel view="dashboard" />);
    await screen.findByTestId('topic-decision-tag:rag');
    expect(api.rules.mock.calls.filter(c => (c[0] as { op: string }).op === 'signals')).toHaveLength(1);
  });

  it('says no count rather than a zero while nothing has counted the vault yet', async () => {
    api.census.mockResolvedValue(census({ vaults: [{ vaultId: 'ws-code', name: 'Code', isApp: false, notes: 9, sorted: 0, unsorted: 9 }] }));
    api.preview.mockImplementation(() => new Promise(() => undefined));
    render(<TopicStudioPanel view="dashboard" />);
    expect(await screen.findByTestId('topic-open-board')).toHaveTextContent(/^Sort one by one$/);
  });

  it('a "no" hides the decision and is kept for next time', async () => {
    const { unmount } = render(<TopicStudioPanel view="dashboard" />);
    const row = await screen.findByTestId('topic-decision-tag:rag');
    await userEvent.click(within(row).getByRole('button', { name: 'No' }));
    expect(screen.queryByTestId('topic-decision-tag:rag')).not.toBeInTheDocument();
    unmount();
    render(<TopicStudioPanel view="dashboard" />);
    await screen.findByTestId('topic-vault-section');
    await waitFor(() => expect(api.rules).toHaveBeenCalledWith(expect.objectContaining({ op: 'signals' })));
    expect(screen.queryByTestId('topic-decision-tag:rag')).not.toBeInTheDocument();
  });

  it('says how far the geometry is from proposing, and asks it nothing until two topics reach the floor', async () => {
    api.preview.mockResolvedValue(preview({ topics: [JARDIN], examplesByTopic: { JARDIN: 4 } }));
    render(<TopicStudioPanel view="dashboard" />);
    const wait = await screen.findByTestId('topic-geo-wait');
    expect(wait.textContent).toContain('two topics each have 10 notes');
    expect(wait.textContent).toContain('Jardin 4');
    expect(api.preview).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
  });

  it('the groups are computed with the corrections pending on the board', async () => {
    api.preview.mockImplementation(async (o: { limit?: number }) => preview({
      topics: [JARDIN, VOY], examplesByTopic: { JARDIN: 12, VOYAGES: 10 },
      cards: o.limit === 200 ? [geoCard('/v/a.md'), geoCard('/v/b.md')] : [geoCard('/v/a.md'), geoCard('/v/b.md', { proposal: { ...strongTo('JARDIN'), strength: 'weak' } })],
    }));
    const { rerender } = render(<TopicStudioPanel view="board" />);
    const b = await screen.findByTestId('topic-card-b');
    await userEvent.click(within(b).getByRole('textbox', { name: 'Pick a topic' }));
    await userEvent.type(within(b).getByRole('textbox', { name: 'Pick a topic' }), 'Voy');
    await userEvent.click(within(b).getByRole('option', { name: /Voyages/ }));
    rerender(<TopicStudioPanel view="dashboard" />);
    await waitFor(() => expect(api.preview).toHaveBeenCalledWith(expect.objectContaining({ limit: 200, draft: { '/v/b.md': 'VOYAGES' } })));
  });

  it('a "no" to a geometry group is kept like a "no" to a tag, across a look at the board', async () => {
    api.preview.mockImplementation(async (o: { limit?: number }) => preview({
      topics: [JARDIN, VOY], examplesByTopic: { JARDIN: 12, VOYAGES: 10 },
      cards: o.limit === 200 ? [geoCard('/v/a.md'), geoCard('/v/b.md')] : [],
    }));
    const { rerender } = render(<TopicStudioPanel view="dashboard" />);
    const group = await screen.findByTestId('topic-geo-JARDIN');
    await userEvent.click(within(group).getByRole('button', { name: 'No' }));
    expect(screen.queryByTestId('topic-geo-JARDIN')).not.toBeInTheDocument();
    rerender(<TopicStudioPanel view="board" />);
    rerender(<TopicStudioPanel view="dashboard" />);
    await waitFor(() => expect(api.preview.mock.calls.filter(c => (c[0] as { limit?: number }).limit === 200).length).toBeGreaterThan(1));
    await screen.findByTestId('topic-vault-section');
    expect(screen.queryByTestId('topic-geo-JARDIN')).not.toBeInTheDocument();
  });

  it('once two topics reach the floor, the strong proposals come grouped, and a yes is one run', async () => {
    const VOY: SpineTopicDTO = { id: 'VOYAGES', label: 'Voyages', color: '#c2185b', origin: 'user' };
    const strong = { topic: 'JARDIN', strength: 'strong' as const, score: 0.9, examples: 12, runnerUpExamples: 10 };
    const mk = (p: string): SpineTopicCard => ({ fileKey: p, filePath: p, title: p, excerpt: '', chronicleIds: [1], current: 'NOTE', tags: [], folders: [], declared: null, draft: null, proposal: strong });
    api.preview.mockImplementation(async (o: { limit?: number }) => preview({
      topics: [JARDIN, VOY], examplesByTopic: { JARDIN: 12, VOYAGES: 10 },
      cards: o.limit === 200 ? [mk('/v/a.md'), mk('/v/b.md')] : [],
    }));
    api.apply.mockResolvedValue({ success: true, data: { runId: 'r-2', moved: 2, files: 2 } });
    render(<TopicStudioPanel view="dashboard" />);
    const group = await screen.findByTestId('topic-geo-JARDIN');
    expect(group.textContent).toContain('Notes that look like Jardin: 2');
    await userEvent.click(within(group).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith({
      vaultId: 'ws-notes', assignments: [{ filePath: '/v/a.md', topic: 'JARDIN' }, { filePath: '/v/b.md', topic: 'JARDIN' }],
    }));
  });
});
