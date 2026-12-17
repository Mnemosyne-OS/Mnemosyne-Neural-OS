// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TemplateLibrary — folder first: the folders with their line counts, then the
 * dashboards that FIT, columns guessed, « Place » through main.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TemplateLibrary from './TemplateLibrary';
import { OPEN_DATA_WIDGET_EVENT } from '../../../lib/dataWidgetDeepLink';
import { TEMPLATES } from '../../../../../shared/widgets/dataWidget/dataWidgetTemplates';
import en from '../../../i18n/locales/en.json';
import { addWindow, saveUserTemplate, __resetUserTemplates } from '../../../lib/userTemplates';

const api = () => window.mnemo.dataWidget as unknown as { inspect: ReturnType<typeof vi.fn>; placeSpecs: ReturnType<typeof vi.fn> };
const ROOT = 'C:\\Users\\deb\\Ventes';
const fields = [
  { name: 'Date', count: 20, kinds: { date: 20, number: 0, text: 0 } },
  { name: 'Article', count: 20, kinds: { date: 0, number: 0, text: 20 } },
  { name: 'Prix unitaire', count: 20, kinds: { date: 0, number: 20, text: 0 } },
  { name: 'Total', count: 20, kinds: { date: 0, number: 20, text: 0 } },
];
const lib = en.dataWidget.lib;

beforeEach(() => {
  localStorage.clear();
  __resetUserTemplates();
  localStorage.setItem('mnemo_lang', 'en');
  api().inspect.mockReset();
  api().placeSpecs.mockReset();
  // The watched root holds only sub-folders; « caisse » has lines, « vide » none.
  api().inspect.mockImplementation(async (req: { root?: string; sub?: string }) => {
    if (!req.root) return { success: true, data: { roots: [ROOT] } };
    if (!req.sub) return { success: true, data: { dir: ROOT, subfolders: ['caisse', 'vide', 'notes'], fields: [], rows: 0, skipped: 0 } };
    if (req.sub === 'notes') return { success: true, data: { dir: `${ROOT}\\notes`, subfolders: [], fields: [{ name: 'body', count: 9, kinds: { date: 0, number: 0, text: 9 } }], rows: 9, skipped: 0 } };
    if (req.sub === 'caisse') return { success: true, data: { dir: `${ROOT}\\caisse`, subfolders: [], fields, rows: 20, skipped: 0 } };
    return { success: true, data: { dir: `${ROOT}\\vide`, subfolders: [], fields: [], rows: 0, skipped: 0 } };
  });
});

const folderCard = (name: string) => screen.getAllByTestId('lib-folder').find((b) => b.textContent?.includes(name)) as HTMLButtonElement;

async function openCaisse() {
  render(<TemplateLibrary onClose={vi.fn()} />);
  await waitFor(() => expect(folderCard('caisse')?.textContent).toContain('20 lines'));
  fireEvent.click(folderCard('caisse'));
}

describe('TemplateLibrary', () => {
  it('🚨 only folders a dashboard fits are listed; readable others are folded, empty ones only COUNTED', async () => {
    render(<TemplateLibrary onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText(/Reading/)).toBeNull());
    expect(screen.getAllByTestId('lib-folder').map((b) => b.textContent)).toEqual([expect.stringContaining('caisse')]);
    expect(screen.getByText('2 empty or unreadable folders')).toBeTruthy();
    fireEvent.click(screen.getByText('Other readable folders (1)', { exact: false }));
    expect(folderCard('notes')).toBeTruthy();
  });

  it('lists the dashboards that FIT the folder with their guess, and places through main', async () => {
    const opened: unknown[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(OPEN_DATA_WIDGET_EVENT, onOpen);
    api().placeSpecs.mockImplementation(async (specs: unknown[]) => ({ success: true, data: { specs } }));
    try {
      await openCaisse();
      const maker = screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '🏺 Maker who sells');
      fireEvent.click(maker);
      // Total, not Prix unitaire, is the amount.
      expect(maker.closest('button')!.textContent).toContain('Amount = Total');
      expect(screen.getByText(/5 widgets ready to place/)).toBeTruthy();
      fireEvent.click(screen.getByText('Place 5 widgets'));
      await waitFor(() => expect(api().placeSpecs).toHaveBeenCalledTimes(1));
      const sent = api().placeSpecs.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
      expect(sent[0]).toMatchObject({ version: 1, title: 'Revenue this month', source: { root: ROOT, sub: 'caisse' }, measure: { op: 'sum', field: 'Total' } });
      await waitFor(() => expect(opened).toHaveLength(1));
    } finally {
      window.removeEventListener(OPEN_DATA_WIDGET_EVENT, onOpen);
    }
  });

  it('a dashboard that lacks a required column is listed APART with what it lacks', async () => {
    await openCaisse();
    fireEvent.click(screen.getByText(lib.unfit.replace('{{count}}', '2'), { exact: false }));
    expect(screen.getByText(/Customer orders/)).toBeTruthy();
    expect(screen.getByText(/missing: Customer/)).toBeTruthy();
  });

  it('adjusting a column to none blocks « Place » and names it; main refusing opens nothing', async () => {
    await openCaisse();
    fireEvent.click(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '🏺 Maker who sells'));
    fireEvent.click(screen.getByText(lib.adjust, { exact: false }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Amount' }), { target: { value: '' } });
    expect(screen.getByText('Choose a column for: Amount')).toBeTruthy();
    expect((screen.getByText('Place 0 widgets') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Amount' }), { target: { value: 'Total' } });
    api().placeSpecs.mockResolvedValueOnce({ success: false, error: 'LICENSE_REQUIRED: x' });
    const opened: unknown[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(OPEN_DATA_WIDGET_EVENT, onOpen);
    try {
      fireEvent.click(screen.getByText('Place 5 widgets'));
      expect(await screen.findByText('LICENSE_REQUIRED: x')).toBeTruthy();
      // M20: what main refused is never opened by the renderer on its own.
      expect(opened).toEqual([]);
    } finally {
      window.removeEventListener(OPEN_DATA_WIDGET_EVENT, onOpen);
    }
  });

  it('🎭 a folder that could not be read is counted with its code, never shown as empty of dashboards', async () => {
    api().inspect.mockImplementation(async (req: { root?: string }) => (req.root
      ? { success: false, error: 'FOLDER_MISSING: x' }
      : { success: true, data: { roots: [ROOT] } }));
    render(<TemplateLibrary onClose={vi.fn()} />);
    const line = await screen.findByText('1 empty or unreadable folders');
    expect(line.getAttribute('title')).toContain('FOLDER_MISSING');
  });
});

describe('a template the human saved (doc 131 lot 2)', () => {
  it('🚨 comes FIRST under ITS name, labels ITS roles, and places with ITS titles', async () => {
    const built = addWindow(null, { name: 'Mon atelier', icon: '🧶', title: 'CA par article', spec: {
      version: 1, title: 'CA par article', source: { root: 'D:/old' }, view: 'bars', groupBy: 'Article', measure: { op: 'sum', field: 'Total' },
    }, columns: [
      { column: 'Total', roleId: null, label: 'Montant encaissé', kind: 'number', required: true },
      { column: 'Article', roleId: null, label: 'Pièce vendue', kind: 'text', required: true },
    ] });
    if (!built.ok) throw new Error(built.error);
    saveUserTemplate(built.template);
    api().placeSpecs.mockImplementation(async (specs: unknown[]) => ({ success: true, data: { specs } }));
    await openCaisse();
    const cards = screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent ?? '');
    expect(cards[0]).toContain('🧶 Mon atelier');
    fireEvent.click(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '🧶 Mon atelier'));
    expect(screen.getByText(/Montant encaissé = Total · Pièce vendue = Article/)).toBeTruthy();
    fireEvent.click(screen.getByText('Place 1 widgets'));
    await waitFor(() => expect(api().placeSpecs).toHaveBeenCalledTimes(1));
    expect(api().placeSpecs.mock.calls[0]?.[0]).toEqual([{ version: 1, title: 'CA par article', source: { root: ROOT, sub: 'caisse' }, view: 'bars', groupBy: 'Article', measure: { op: 'sum', field: 'Total' } }]);
  });

  it('is deleted in two presses, the second one named', async () => {
    const built = addWindow(null, { name: 'Jetable', icon: '🗑', title: 't', spec: { version: 1, title: 't', source: { root: 'x' }, view: 'kpi', measure: { op: 'sum', field: 'Total' } },
      columns: [{ column: 'Total', roleId: null, label: 'Montant', kind: 'number', required: true }] });
    if (!built.ok) throw new Error(built.error);
    saveUserTemplate(built.template);
    await openCaisse();
    fireEvent.click(screen.getByLabelText('Delete « Jetable »'));
    fireEvent.click(screen.getByText('Delete?'));
    expect(screen.queryByText(/Jetable/)).toBeNull();
  });
});

describe('every template is named, described and titled', () => {
  const tpl = (en as { dataWidget: { tpl: Record<string, { name?: string; desc?: string; w?: Record<string, string> }>; role: Record<string, string> } }).dataWidget;
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    expect(tpl.tpl[t.id]?.name).toBeTruthy();
    expect(tpl.tpl[t.id]?.desc).toBeTruthy();
    for (const w of t.widgets) expect(tpl.tpl[t.id]?.w?.[w.key], `${t.id}.${w.key}`).toBeTruthy();
    for (const r of t.roles) expect(tpl.role[r.id], `role ${r.id}`).toBeTruthy();
  });
});
