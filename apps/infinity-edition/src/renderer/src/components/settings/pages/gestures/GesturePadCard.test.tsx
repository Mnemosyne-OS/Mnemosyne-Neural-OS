// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePadCard — the hold time saves once per drag, and a box takes an app
 * off the pad (stored as a hidden id, so a new dock app shows by default).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import GesturePadCard from './GesturePadCard';
import { loadDockConfig } from '../../../../lib/dockConfig';
import { padItems } from '../../../canvas/gesture/gesturePadStatus';
import { setLang } from '../../../../i18n/useI18n';

beforeEach(() => { cleanup(); setLang('en'); });

/** The first two dock ids; the default dock always has more than two. */
const twoIds = (): [string, string] => {
  const [a, b] = padItems(loadDockConfig()).map(it => it.id);
  if (!a || !b) throw new Error('the default dock has fewer than two apps');
  return [a, b];
};

const setup = (over: Partial<Parameters<typeof GesturePadCard>[0]> = {}) => {
  const props = { padHoldMs: 1400, padHidden: [] as string[], onHoldChange: vi.fn(), onHiddenChange: vi.fn(), ...over };
  render(<GesturePadCard {...props} />);
  return props;
};

const box = (id: string) => screen.getByTestId(`gesture-pad-app-${id}`).querySelector('input') as HTMLInputElement;

describe('GesturePadCard', () => {
  it('lists every dock app, ticked when it is on the pad', () => {
    const [a, b] = twoIds();
    setup({ padHidden: [b] });
    expect(box(a).checked).toBe(true);
    expect(box(b).checked).toBe(false);
  });

  it('unticking adds the id to the hidden list, ticking removes it', () => {
    const [a, b] = twoIds();
    const p = setup({ padHidden: [b] });
    fireEvent.click(box(a));
    expect(p.onHiddenChange).toHaveBeenLastCalledWith([b, a]);
    fireEvent.click(box(b));
    expect(p.onHiddenChange).toHaveBeenLastCalledWith([]);
  });

  it('"show all" clears the hidden list, and is absent when nothing is hidden', () => {
    expect(screen.queryByTestId('gesture-pad-show-all')).toBeNull();
    cleanup();
    const p = setup({ padHidden: [twoIds()[0]] });
    fireEvent.click(screen.getByTestId('gesture-pad-show-all'));
    expect(p.onHiddenChange).toHaveBeenCalledWith([]);
  });

  it('the hold slider saves once, on release, and only a real change', () => {
    const p = setup();
    const slider = screen.getByTestId('gesture-pad-hold');
    fireEvent.change(slider, { target: { value: '1800' } });
    fireEvent.change(slider, { target: { value: '2000' } });
    expect(p.onHoldChange).not.toHaveBeenCalled();
    expect(screen.getByText('2.0 s')).toBeTruthy();
    fireEvent.pointerUp(slider);
    expect(p.onHoldChange).toHaveBeenCalledTimes(1);
    expect(p.onHoldChange).toHaveBeenCalledWith(2000);
    fireEvent.blur(slider);
    expect(p.onHoldChange).toHaveBeenCalledTimes(1);
  });
});
