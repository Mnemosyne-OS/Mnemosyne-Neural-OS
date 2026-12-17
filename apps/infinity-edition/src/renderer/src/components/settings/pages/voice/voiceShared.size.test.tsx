// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceShared.size.test.tsx — the shared Voice styles are read at Settings size.
 *
 * 2026-11-14 (settings-toggle-10px): the line under every Toggle row, the one
 * that says what the switch does, was 10 px muted, the smallest text of the
 * screen, on every page that reuses the row (Images, Video, Voice, Canvas…).
 * 2026-11-14 (voix-texte-10px): the Voice section captions were 10 px grey
 * capitals; they take the vault page's title values (13 px, weight 600,
 * normal case). Harness reads the same `sectionLabel`.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Toggle } from './voiceShared';
import { sectionLabel } from './voiceSharedValues';
import { settingsSub } from '../../settingsLayout';

describe('the Toggle row', () => {
  it('says what the switch does in 12 px, under its label', () => {
    const onToggle = vi.fn();
    render(<Toggle label="Barge-in" sub="Speaking during an answer stops it." on={false} onToggle={onToggle} />);
    expect(screen.getByText('Speaking during an answer stops it.').style.fontSize).toBe('12px');
    // The whole row stays the switch.
    fireEvent.click(screen.getByRole('switch'));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  // Review of the pass, 2026-11-14: a switch whose call was running showed
  // nothing on itself; the spinner was on the button next to it.
  it('busy: says so on the row, and a click waits', () => {
    const onToggle = vi.fn();
    render(<Toggle label="Reread" sub="Turn on to list missed commands." on={false} onToggle={onToggle} busy />);
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-busy')).toBe('true');
    expect(sw.querySelector('.mnemo-spin')).not.toBeNull();
    fireEvent.click(sw);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('at rest: no busy mark, no spinner', () => {
    render(<Toggle label="Reread" sub="Turn on to list missed commands." on onToggle={vi.fn()} />);
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-busy')).toBeNull();
    expect(sw.querySelector('.mnemo-spin')).toBeNull();
  });
});

// 2026-11-14 (settings-toggle-10px): the sub-lines of other pages (Video, 3D
// objects…) were 10.5 px muted, each page with its own numbers. One shared
// style now, the Toggle's own.
describe('the shared Settings sub-line', () => {
  it('is 12 px in the secondary colour, the size of the Toggle line', () => {
    expect(settingsSub.fontSize).toBe(12);
    expect(settingsSub.color).toBe('var(--text-secondary)');
  });
});

describe('the Voice section caption', () => {
  it('is a 13 px title in normal case, no longer 10 px capitals', () => {
    expect(sectionLabel.fontSize).toBe('13px');
    expect(sectionLabel.fontWeight).toBe(600);
    expect(sectionLabel.textTransform).toBeUndefined();
  });
});
