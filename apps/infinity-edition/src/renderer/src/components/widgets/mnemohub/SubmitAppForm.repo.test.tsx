// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The publish form fills the repository URL from the manifest of a local
 * cartridge once its id is typed, and never overwrites a URL the creator wrote.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SubmitAppForm } from './SubmitAppForm';

const ID = '@mnemosyne-plugins/mnemo-health';
const REPO = 'https://github.com/Mnemosyne-OS/MnemoHealth';

type PluginsApi = { getInstalled: () => Promise<unknown> };
const w = window as unknown as { mnemo: { plugins: PluginsApi } };
const original = w.mnemo.plugins.getInstalled;
afterEach(() => { w.mnemo.plugins.getInstalled = original; });

function withManifest(manifest: Record<string, unknown>): void {
  w.mnemo.plugins.getInstalled = vi.fn().mockResolvedValue({ success: true, plugins: [{ id: ID, manifest }] });
}

const repoInput = (): HTMLInputElement => screen.getByPlaceholderText('github.com/yaka/dream-weaver') as HTMLInputElement;

describe('SubmitAppForm repository URL', () => {
  it('fills it from the manifest when the id is typed', async () => {
    withManifest({ repository: REPO });
    render(<SubmitAppForm onCancel={() => {}} onSubmit={() => {}} onSubmitAsync={async () => ({ ok: true })} initialPath="publish" />);
    fireEvent.change(screen.getByPlaceholderText('@mnemosyne-plugins/dream-weaver'), { target: { value: ID } });
    await waitFor(() => expect(repoInput().value).toBe(REPO), { timeout: 3000 });
  });

  it('keeps a URL the creator already wrote', async () => {
    withManifest({ repository: REPO });
    render(<SubmitAppForm onCancel={() => {}} onSubmit={() => {}} onSubmitAsync={async () => ({ ok: true })} initialPath="publish" />);
    fireEvent.change(repoInput(), { target: { value: 'https://github.com/someone/fork' } });
    fireEvent.change(screen.getByPlaceholderText('@mnemosyne-plugins/dream-weaver'), { target: { value: ID } });
    await new Promise((r) => setTimeout(r, 700));
    expect(repoInput().value).toBe('https://github.com/someone/fork');
  });
});
