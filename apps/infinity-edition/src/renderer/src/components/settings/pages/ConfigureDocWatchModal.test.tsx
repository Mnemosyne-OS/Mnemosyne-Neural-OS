// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ConfigureDocWatchModal.test.tsx — the refusal that was computed and never
 * shown.
 *
 * `handlePreview` has always set `error` on failure, localized `scanError`
 * included. But a failed scan LEAVES you on the config step, and `ConfigStep`
 * never received the prop: only `PreviewStep` did. So a folder that does not
 * exist, a path outside the vault or a permission refusal all ended the same
 * way — the spinner stopped, the dialog did not move, and nothing said why.
 *
 * This is the dead-promise family: a value carried through the component and
 * displayed nowhere.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfigureDocWatchModal from './ConfigureDocWatchModal';
import { translate } from '../../../i18n/useI18n';

// `vault:previewDocWatch` has no entry in the shared mock barrel. Added here
// rather than in `test/setup.ts`, which other sessions are editing in parallel.
const previewDocWatch = vi.fn();
(window.mnemo.vault as unknown as Record<string, unknown>).previewDocWatch = previewDocWatch;
const theiaStatus = vi.mocked(window.mnemo.theia.status);

const vault = {
  id: 'V1', displayName: 'Notes', absolutePath: 'C:/vaults/notes', type: 'NOTES',
  docWatchTargets: [],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); previewDocWatch.mockReset(); });

function open() {
  theiaStatus.mockResolvedValue({ success: false } as never);
  render(
    <ConfigureDocWatchModal
      vault={vault}
      initialPath="C:/does/not/exist"
      onClose={() => {}}
      onSuccess={() => {}}
    />,
  );
}

describe('ConfigureDocWatchModal — a scan that found nothing to scan', () => {
  it('shows the reason on the step it leaves you on', async () => {
    previewDocWatch.mockResolvedValue({ success: false, error: 'ENOENT: no such directory' } as never);
    open();

    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));

    await waitFor(() =>
      expect(screen.getByTestId('docwatch-config-error')).toHaveTextContent('ENOENT: no such directory'));
  });

  it('falls back to the localized sentence when the handler gives no reason', async () => {
    previewDocWatch.mockResolvedValue({ success: false } as never);
    open();

    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));

    await waitFor(() =>
      expect(screen.getByTestId('docwatch-config-error')).toHaveTextContent(/Scan failed/i));
  });

  it('moves on to the preview, and says nothing, when the scan worked', async () => {
    previewDocWatch.mockResolvedValue({
      success: true,
      items: [{ filePath: 'C:/a.md', relativePath: 'a.md', spineType: 'NOTES', reason: 'ext' }],
    } as never);
    open();

    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));

    await waitFor(() => expect(screen.getByRole('button', { name: /Save this watch/i })).toBeInTheDocument());
    expect(screen.queryByTestId('docwatch-config-error')).not.toBeInTheDocument();
  });
});

describe('ConfigureDocWatchModal — the preview speaks the app’s language', () => {
  it('shows each file’s reason translated, and an unknown one as the engine wrote it', async () => {
    previewDocWatch.mockResolvedValue({
      success: true,
      items: [
        { filePath: 'C:/a.md', relativePath: 'a.md', spineType: 'NOTE', reason: 'default engine classification' },
        { filePath: 'C:/b.md', relativePath: 'b.md', spineType: 'RESEARCH', reason: 'description keyword: "research"' },
        { filePath: 'C:/c.md', relativePath: 'c.md', spineType: 'NOTE', reason: 'a reason added later' },
      ],
    } as never);
    open();

    await userEvent.click(screen.getByRole('button', { name: /Scan and preview/i }));

    await waitFor(() => expect(screen.getByText(translate('vaultManager.docwatchModal.reason.auto'))).toBeInTheDocument());
    expect(screen.getByText(translate('vaultManager.docwatchModal.reason.description', { word: 'research' }))).toBeInTheDocument();
    expect(screen.getByText('a reason added later')).toBeInTheDocument();
    expect(screen.queryByText('default engine classification')).not.toBeInTheDocument();
  });

  it('is titled by what it does, with no engine name', () => {
    open();
    expect(screen.getByText(new RegExp(translate('vaultManager.docwatchModal.title')))).toBeInTheDocument();
    expect(screen.queryByText(/DocWatch/)).not.toBeInTheDocument();
  });
});
