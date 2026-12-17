// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import PlaneTextPanel from './PlaneTextPanel';
import { makeText, systemFontStack, TEXT_FONTS, type PlaneText } from './planeText';
import { forgetSystemFontsCache } from './systemFontsCache';
import { mockMnemo } from '../../../../../test/setup';

const text = (over: Partial<PlaneText> = {}): PlaneText => ({ ...makeText(), value: 'Hello', ...over });

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  forgetSystemFontsCache();
  mockMnemo.theia.systemFonts.mockResolvedValue({ success: true, data: { families: ['Arial', 'Built Titling Rg', 'Georgia'] } });
});
afterEach(cleanup);

describe('PlaneTextPanel — styles and the fonts of this machine (doc 92 §22)', () => {
  it('bold, italic, underline and strike each flip their own style', () => {
    const onChange = vi.fn();
    render(<PlaneTextPanel text={text({ italic: true })} onChange={onChange} />);
    expect(screen.getByTestId('text-style-italic')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('text-style-italic'));
    expect(onChange).toHaveBeenLastCalledWith({ italic: false });
    fireEvent.click(screen.getByTestId('text-style-underline'));
    expect(onChange).toHaveBeenLastCalledWith({ underline: true });
    fireEvent.click(screen.getByTestId('text-style-strike'));
    expect(onChange).toHaveBeenLastCalledWith({ strike: true });
    fireEvent.click(screen.getByTestId('text-style-bold'));
    expect(onChange).toHaveBeenLastCalledWith({ weight: 400 });
  });

  it('offers the studio faces and every family of this machine, as clean stacks', async () => {
    const onChange = vi.fn();
    render(<PlaneTextPanel text={text()} onChange={onChange} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Built Titling Rg' })).toBeInTheDocument());
    expect(screen.getAllByRole('option').length).toBe(TEXT_FONTS.length + 3);
    fireEvent.change(screen.getByLabelText('Typeface'), { target: { value: systemFontStack('Georgia') } });
    expect(onChange).toHaveBeenCalledWith({ font: systemFontStack('Georgia') });
  });

  it('says it is reading the fonts, then says when it could not', async () => {
    let answer: (v: unknown) => void = () => {};
    mockMnemo.theia.systemFonts.mockReturnValue(new Promise(r => { answer = r; }));
    render(<PlaneTextPanel text={text()} onChange={vi.fn()} />);
    expect(screen.getByText('Reading the fonts of this computer…')).toBeInTheDocument();
    answer({ success: false, error: 'FONTS_UNAVAILABLE' });
    await waitFor(() => expect(screen.getByText(/could not be read/)).toBeInTheDocument());
    // The studio faces are still there to pick.
    expect(screen.getAllByRole('option')).toHaveLength(TEXT_FONTS.length);
  });

  it('a font in use that the list does not have stays selectable, not silently swapped', async () => {
    mockMnemo.theia.systemFonts.mockResolvedValue({ success: true, data: { families: ['Arial'] } });
    render(<PlaneTextPanel text={text({ font: systemFontStack('Gone Font') })} onChange={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Gone Font' })).toBeInTheDocument());
    expect((screen.getByLabelText('Typeface') as HTMLSelectElement).value).toBe(systemFontStack('Gone Font'));
  });
});
