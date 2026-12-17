// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A source of the organisation server names its file but never offers to open
 * it here: the file is on the server, and a bare name opened on this machine is
 * whatever file of that name the OS finds (doc 271 §5; cold review M31).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import RagSourcesPanel from './RagSourcesPanel';

describe('RagSourcesPanel and the organisation server', () => {
  it('server source: the file is named, there is no button to open it; a local source keeps its button', () => {
    const openInOS = vi.fn();
    (window.mnemo as unknown as { dialog: Record<string, unknown> }).dialog = { ...(window.mnemo as unknown as { dialog?: Record<string, unknown> }).dialog, openInOS };
    render(<RagSourcesPanel defaultOpen sources={[
      { vault: 'ORG:RH', text: 'Seize semaines.', filePath: 'conges.md', origin: 'org-server' },
      { vault: 'NOTES', text: 'local', filePath: 'C:/notes/a.md' },
    ]} />);
    expect(screen.getByText(/conges\.md/).closest('button')).toBeNull();
    expect(screen.getByText(/C:\/notes\/a\.md/).closest('button')).not.toBeNull();
  });
});
