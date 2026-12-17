// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SetupTodoPage.links.test.tsx — « Finish the setup » (2026-11-14).
 *
 * setup-todo-configure-dead-ends: documents, vision and gestures had no
 * « Configure » at all, git led to a page where nothing sets a repository, and
 * the embedding engine led to Vaults although it is chosen in Intelligence ›
 * Memory. The label was the one frozen at install, in the install's language.
 *
 * setup-todo-stale-never-clears: the rail and the page each read their own
 * copy once; the last step removed on the page left the rail entry standing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, renderHook } from '@testing-library/react';
import SetupTodoPage from './SetupTodoPage';
import { useSetupTodo } from '../../../hooks/useSetupTodo';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';

const step = (id: string, label = `stored label of ${id}`) => ({ step: id, label, createdAt: '2026-11-01T00:00:00.000Z' });

function profileWith(steps: Array<ReturnType<typeof step>>): void {
  window.mnemo.profile.get = vi.fn().mockResolvedValue({ _setupTodo: { pending: steps } });
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.profile.clearSetupTodoStep = vi.fn().mockResolvedValue(true);
});
afterEach(() => { consumeSettingsDeepLink(); });

describe('every deferred step leads where it is set', () => {
  it('documents, vision and gestures open their own pages; git offers no door to nowhere', async () => {
    profileWith([step('documents'), step('vision'), step('gestures'), step('git')]);
    const onNavigate = vi.fn();
    render(<SetupTodoPage onNavigate={onNavigate} />);

    const docs = await screen.findByTestId('setup-todo-documents');
    fireEvent.click(within(docs).getByRole('button', { name: /Configure/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('ocr');
    // Images reads no tab from a link: the page alone.
    fireEvent.click(within(screen.getByTestId('setup-todo-vision')).getByRole('button', { name: /Configure/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('theia');
    // Gestures on Camera, where they are turned on: without a tab it opened on
    // the tab remembered last, Board as well (review, 2026-11-14).
    fireEvent.click(within(screen.getByTestId('setup-todo-gestures')).getByRole('button', { name: /Configure/ }));
    expect(peekSettingsDeepLink()).toEqual({ page: 'gestures', tab: 'camera' });
    expect(onNavigate).not.toHaveBeenCalledWith('gestures');

    // Nothing in Settings sets the repositories: no « Configure » that opens on nothing.
    const git = screen.getByTestId('setup-todo-git');
    expect(within(git).queryByRole('button', { name: /Configure/ })).toBeNull();
    expect(within(git).getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('the embedding engine opens Intelligence on its Memory tab', async () => {
    profileWith([step('embedding')]);
    const onNavigate = vi.fn();
    render(<SetupTodoPage onNavigate={onNavigate} />);

    const row = await screen.findByTestId('setup-todo-embedding');
    fireEvent.click(within(row).getByRole('button', { name: /Configure/ }));
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'memory' });
    expect(onNavigate).not.toHaveBeenCalledWith('vaults');
  });

  it('the cognitive vocabulary opens Vaults on its vault list, never on the tab remembered last (review, 2026-11-14)', async () => {
    profileWith([step('spines')]);
    const onNavigate = vi.fn();
    render(<SetupTodoPage onNavigate={onNavigate} />);

    const row = await screen.findByTestId('setup-todo-spines');
    fireEvent.click(within(row).getByRole('button', { name: /Configure/ }));
    expect(peekSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'vaults' });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('names each step in the language on screen, not the one of the install', async () => {
    profileWith([step('vision', 'La vision (images)')]);
    render(<SetupTodoPage onNavigate={vi.fn()} />);

    const row = await screen.findByTestId('setup-todo-vision');
    expect(row.textContent).toContain('Vision (images)');
    expect(row.textContent).not.toContain('La vision');
  });
});

describe('one list for the page and the rail', () => {
  it('removing the last step clears the rail at once, and the page goes back to Profile', async () => {
    profileWith([step('vision')]);
    const onNavigate = vi.fn();
    // The instance the rail holds (SettingsContent), next to the page's own.
    const rail = renderHook(() => useSetupTodo());
    render(<SetupTodoPage onNavigate={onNavigate} />);
    await waitFor(() => expect(rail.result.current.count).toBe(1));

    const row = await screen.findByTestId('setup-todo-vision');
    await act(async () => { fireEvent.click(within(row).getByRole('button', { name: 'Remove' })); });

    await waitFor(() => expect(rail.result.current.count).toBe(0));
    expect(window.mnemo.profile.clearSetupTodoStep).toHaveBeenCalledWith('vision');
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('profile'));
  });

  it('a removal main refuses keeps the page, puts the step back and says so (second pass)', async () => {
    // The profile does not write (an antivirus, OneDrive): main answers false.
    profileWith([step('vision')]);
    window.mnemo.profile.clearSetupTodoStep = vi.fn().mockResolvedValue(false);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onNavigate = vi.fn();
    const rail = renderHook(() => useSetupTodo());
    render(<SetupTodoPage onNavigate={onNavigate} />);

    const row = await screen.findByTestId('setup-todo-vision');
    await act(async () => { fireEvent.click(within(row).getByRole('button', { name: 'Remove' })); });

    // It used to leave for Profile at the click, and the step came back in the rail without a word.
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be removed/);
    expect(await screen.findByTestId('setup-todo-vision')).toBeTruthy();
    await waitFor(() => expect(rail.result.current.count).toBe(1));
    expect(onNavigate).not.toHaveBeenCalledWith('profile');
    err.mockRestore();
  });
});
