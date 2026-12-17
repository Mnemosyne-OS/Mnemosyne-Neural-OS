// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteEditorToolbar.test — the save status is DRAWN, not only set.
 *
 * The lifecycle wrote 'Save error' into the status on a failed write, and a
 * test pinned that it did. Nobody pinned that the toolbar showed it: the
 * toolbar compared the status to 'Saving...', which nothing ever set, so a
 * failed save was logged, stored, and shown to no one.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import NoteEditorToolbar from './NoteEditorToolbar';
import en from '../../../i18n/locales/en.json';

afterEach(cleanup);

function mount(saveStatus: string | null) {
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  return render(
    <NoteEditorToolbar
      path="C:/ws/notes/a.md"
      saveStatus={saveStatus}
      isEditing={false}
      setIsEditing={() => {}}
      isSplitActive={false}
      showInspector={false}
      setShowInspector={() => {}}
    />,
  );
}

describe('the save status line', () => {
  it('shows a failed save, and keeps showing it', () => {
    const { container } = mount('error');
    const line = container.querySelector('[data-save-status="error"]');
    expect(line?.textContent).toBe(en.notes.saveErrorShort);
  });

  it('shows a successful save', () => {
    const { container } = mount('saved');
    expect(container.querySelector('[data-save-status="saved"]')?.textContent).toBe(en.notes.savedShort);
  });

  it('shows a save in flight', () => {
    const { container } = mount('saving');
    expect(container.querySelector('[data-save-status="saving"]')?.textContent).toBe(en.notes.saving);
  });

  it('shows nothing between saves', () => {
    const { container } = mount(null);
    expect(container.querySelector('[data-save-status]')).toBeNull();
  });
});
