// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevCartridgesSection's `renderActions`, pinned before it moves out of the
 * component (CONVENTIONS §4.3).
 *
 * One set of linked apps covers every action a row can draw: launch (valid
 * with an id), go live (approved, founder), sync the catalog (live update
 * whose repo moved, founder), publish (never submitted, live update whose repo
 * is behind, or not a founder), the repository link and its test, the details
 * of a submitted app, and unlink; an invalid link draws unlink alone. Each
 * scenario changes who is looking (founder or not), which props are given and
 * the view, records the DOM once the reads have settled, then clicks every
 * enabled action in turn and records the calls that reach the bridge and the
 * props, and the DOM after.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import { DevCartridgesSection } from './DevCartridgesSection';
import type { Submission } from './submissionShared';
import { mockMnemo } from '../../../../../test/setup';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const who = vi.hoisted(() => ({ licensed: true as boolean | null, isFounder: false, submissions: [] as unknown[] }));

vi.mock('./useHubLicense', () => ({ useHubLicense: () => ({ licensed: who.licensed, isFounder: who.isFounder }) }));
vi.mock('./submissionsStore', async (orig) => ({ ...(await orig<object>()), useSubmissions: () => who.submissions }));
vi.mock('./devBoardStore', async (orig) => ({
  ...(await orig<object>()),
  useBoardState: () => ({ cards: [{ id: 'k1', col: 'todo', app: 'approved' }], unreadable: false }),
}));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
});
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); localStorage.clear(); });

const REPO = (n: string) => `https://github.com/dev/${n}`;

const LINKED = [
  { path: 'C:/dev/approved', id: '@dev/approved', displayName: 'Approved', version: '1.0.0', repository: REPO('approved'), valid: true },
  { path: 'C:/dev/updated', id: '@dev/updated', displayName: 'Updated', version: '2.0.0', repository: REPO('updated'), valid: true },
  { path: 'C:/dev/behind', id: '@dev/behind', displayName: 'Behind', version: '3.0.0', repository: REPO('behind'), valid: true },
  { path: 'C:/dev/new', id: '@dev/new', displayName: 'New', version: '0.1.0', valid: true },
  { path: 'C:/dev/live', id: '@dev/live', displayName: 'Live', version: '1.0.0', repository: REPO('live'), valid: true },
  { path: 'C:/dev/review', id: '@dev/review', displayName: 'Review', version: '0.2.0', valid: true },
  { path: 'C:/dev/broken', valid: false, error: 'NO_MANIFEST' },
];

const CATALOG = [
  { id: '@dev/updated', version: '1.0.0' },
  { id: '@dev/behind', version: '1.0.0' },
  { id: '@dev/live', version: '1.0.0' },
];

/** What each public repo serves at HEAD: `updated` moved past the store, `behind` did not. */
const REPO_VERSION: Record<string, string> = {
  [REPO('updated')]: '2.0.0', [REPO('behind')]: '2.0.0', [REPO('live')]: '1.0.0', [REPO('approved')]: '1.0.0',
};

function submission(appId: string, status: Submission['status'], serverId?: string): Submission {
  return {
    id: `local-${appId}`, status, createdAt: '2026-12-01T00:00:00Z', ...(serverId ? { serverId } : {}),
    path: 'link', name: appId, appId, category: 'tools', icon: '🧩', description: '', repoUrl: '',
  } as Submission;
}

const SUBMISSIONS: Submission[] = [
  submission('@dev/approved', 'approved', 'srv-approved'),
  submission('@dev/review', 'submitted'),
];

interface Scenario {
  name: string;
  founder: boolean;
  publish?: boolean;
  details?: boolean;
  view?: 'cards' | 'rows';
}

const SCENARIOS: Scenario[] = [
  { name: 'a founder, every prop, cards', founder: true, publish: true, details: true },
  { name: 'not a founder, every prop, cards', founder: false, publish: true, details: true },
  { name: 'a founder, no publish and no details', founder: true },
  { name: 'not a founder, every prop, rows', founder: false, publish: true, details: true, view: 'rows' },
];

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); });
}

function wire(calls: unknown[]): void {
  const log = (name: string, answer: unknown) => async (...args: unknown[]) => { calls.push([name, ...args]); return answer; };
  mockMnemo.plugins.getLinkedDev.mockImplementation(async () => ({ success: true, data: LINKED }));
  mockMnemo.plugins.devGitActivity.mockImplementation(async () => ({ success: true, data: {} }));
  mockMnemo.catalog.get.mockImplementation(async () => ({ success: true, data: { apps: CATALOG, version: '1', verified: true, source: 'mock' } }));
  mockMnemo.submissions.myList.mockImplementation(async () => ({ success: false, error: 'OFFLINE' }));
  mockMnemo.plugins.checkRepo.mockImplementation(async (url: string) => {
    calls.push(['checkRepo', url]);
    const id = `@dev/${url.split('/').pop()}`;
    return { success: true, data: { id, version: REPO_VERSION[url] ?? '0.0.0' } };
  });
  mockMnemo.plugins.launchWindow.mockImplementation(log('launchWindow', { success: true }));
  mockMnemo.plugins.getInstalled.mockImplementation(log('getInstalled', { success: true, plugins: [] }));
  mockMnemo.plugins.unlinkDev.mockImplementation(log('unlinkDev', { success: true }));
  mockMnemo.submissions.publish.mockImplementation(log('submissions.publish', { success: true }));
  mockMnemo.submissions.syncCatalogVersions.mockImplementation(
    log('syncCatalogVersions', { success: true, data: { changed: [{ id: '@dev/updated', from: '1.0.0', to: '2.0.0' }] } }));
  mockMnemo.vault.appSandboxInfo.mockImplementation(log('appSandboxInfo', { success: true, exists: false }));
  mockMnemo.openExternal.mockImplementation(log('openExternal', undefined));
}

async function play(s: Scenario): Promise<unknown> {
  const calls: unknown[] = [];
  who.isFounder = s.founder;
  who.submissions = SUBMISSIONS;
  localStorage.setItem('mnemohub.devlink.view', s.view ?? 'cards');
  wire(calls);
  const groups = [[SUBMISSIONS[1] as Submission]];
  const { container } = render(
    <DevCartridgesSection
      groups={groups}
      {...(s.publish ? { onPublish: (seed) => { calls.push(['onPublish', seed]); } } : {})}
      {...(s.details ? { onOpenDetail: (g) => { calls.push(['onOpenDetail', g.map(x => x.appId)]); } } : {})}
    />,
  );
  await settle();
  const before = container.innerHTML;
  calls.push(['--- clicks']);
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button.hub-action-btn'));
  for (const b of buttons) {
    if (b.disabled) { calls.push(['disabled', b.getAttribute('aria-label') ?? b.textContent]); continue; }
    calls.push(['click', b.getAttribute('aria-label') ?? b.textContent]);
    fireEvent.click(b);
    await settle();
  }
  const after = container.innerHTML;
  cleanup();
  return { before, calls, after };
}

const GOLDEN = join(__dirname, 'DevCartridgesSection.renderActions.golden.json');

describe('DevCartridgesSection.renderActions, pinned (golden)', () => {
  it('every row draws and answers exactly as it did before the move', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
