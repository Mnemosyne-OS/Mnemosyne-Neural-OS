// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Atelier (doc 131 lot 1): an edited spec replaces the window's only once
 * main accepted it; the Data side shows what main measured.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SpecEditor, DataPanel } from './DataWidgetAtelier';
import { DATA_WIDGET_SPEC_EVENT } from '../../../lib/dataWidgetDeepLink';
import en from '../../../i18n/locales/en.json';

const SPEC = { version: 1, title: 'Ventes', source: { root: 'C:\\V' }, view: 'table' };
const read = () => window.mnemo.dataWidget.read as unknown as ReturnType<typeof vi.fn>;
const inspect = () => window.mnemo.dataWidget.inspect as unknown as ReturnType<typeof vi.fn>;

let applied: Array<{ id: string; spec: unknown }> = [];
const onSpec = (e: Event) => { applied.push((e as CustomEvent).detail); };

beforeEach(() => {
  read().mockReset();
  inspect().mockReset();
  applied = [];
  window.addEventListener(DATA_WIDGET_SPEC_EVENT, onSpec);
});
afterEach(() => window.removeEventListener(DATA_WIDGET_SPEC_EVENT, onSpec));

function edit(text: string) {
  fireEvent.change(screen.getByLabelText(en.dataWidget.atelier.specLabel), { target: { value: text } });
  fireEvent.click(screen.getByText(en.dataWidget.atelier.apply));
}

describe('SpecEditor', () => {
  it('🚨 a spec main REFUSES is never written on the window, and the refusal shows its code', async () => {
    read().mockResolvedValue({ success: false, error: 'BAD_VIEW: "view" must be one of …' });
    const onApplied = vi.fn();
    render(<SpecEditor id="dataw-1" spec={SPEC} onApplied={onApplied} />);
    edit(JSON.stringify({ ...SPEC, view: 'pie' }));
    expect(await screen.findByText(/BAD_VIEW/)).toBeTruthy();
    expect(screen.getByText(en.dataWidget.atelier.refused)).toBeTruthy();
    expect(applied).toEqual([]);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('broken JSON is refused before anything is asked of main', () => {
    render(<SpecEditor id="dataw-1" spec={SPEC} onApplied={vi.fn()} />);
    edit('{ nope');
    expect(screen.getByText(/BAD_JSON/)).toBeTruthy();
    expect(read()).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
  });

  it('an accepted spec is checked through the READ door, then written on THIS window', async () => {
    read().mockResolvedValue({ success: true, data: {} });
    const onApplied = vi.fn();
    const next = { ...SPEC, view: 'list' };
    render(<SpecEditor id="dataw-1" spec={SPEC} onApplied={onApplied} />);
    edit(JSON.stringify(next));
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(read()).toHaveBeenCalledWith(next);
    expect(applied).toEqual([{ id: 'dataw-1', spec: next }]);
  });
});

describe('DataPanel', () => {
  it('shows the columns main measured, the lines read and the files set aside', async () => {
    inspect().mockResolvedValue({ success: true, data: {
      dir: 'C:\\V', subfolders: [], rows: 12, skipped: 2,
      fields: [{ name: 'prix', count: 10, kinds: { date: 0, number: 10, text: 0 } }],
    } });
    render(<DataPanel spec={SPEC} />);
    expect(await screen.findByText('prix')).toBeTruthy();
    expect(inspect()).toHaveBeenCalledWith({ root: 'C:\\V' });
    expect(screen.getByText('10 / 12')).toBeTruthy();
    expect(screen.getByText(/2 files set aside/)).toBeTruthy();
  });

  it('a spec with no readable source says so and asks nothing', () => {
    render(<DataPanel spec={{ version: 1 }} />);
    expect(screen.getByText(en.dataWidget.atelier.noSource)).toBeTruthy();
    expect(inspect()).not.toHaveBeenCalled();
  });
});
