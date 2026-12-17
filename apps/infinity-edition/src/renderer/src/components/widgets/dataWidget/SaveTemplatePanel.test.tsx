// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SaveTemplatePanel — the Atelier's « Save as template » (doc 131 lot 2).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SaveTemplatePanel } from './SaveTemplatePanel';
import { getUserTemplates, __resetUserTemplates } from '../../../lib/userTemplates';
import en from '../../../i18n/locales/en.json';

const inspect = () => window.mnemo.dataWidget.inspect as unknown as ReturnType<typeof vi.fn>;
const SPEC = { version: 1, title: 'Ventes', source: { root: 'C:/V' }, view: 'table', fields: ['Date', 'Total'] };
const tpl = en.dataWidget.atelier.tpl;

beforeEach(() => {
  localStorage.clear();
  __resetUserTemplates();
  inspect().mockReset();
});

describe('SaveTemplatePanel', () => {
  it('🚨 a role kind is what the folder measured, not how the name sounds; the save lands in the library, once', async () => {
    inspect().mockResolvedValue({ success: true, data: { dir: 'C:/V', subfolders: [], rows: 3, skipped: 0, fields: [
      { name: 'Date', count: 3, kinds: { date: 3, number: 0, text: 0 } },
      { name: 'Total', count: 3, kinds: { date: 0, number: 3, text: 0 } },
    ] } });
    render(<SaveTemplatePanel spec={SPEC} />);
    await screen.findByLabelText(tpl.roleName.replace('{{column}}', 'Total'));
    fireEvent.change(screen.getByLabelText(tpl.roleName.replace('{{column}}', 'Total')), { target: { value: 'Montant' } });
    fireEvent.click(screen.getByText(tpl.save));
    await waitFor(() => expect(getUserTemplates()).toHaveLength(1));
    const saved = getUserTemplates()[0]!;
    expect(saved.name).toBe('Ventes');
    expect(saved.roles.map((r) => [r.label, r.kind])).toEqual([['Date', 'date'], ['Montant', 'number']]);
    expect(JSON.stringify(saved)).not.toContain('C:/V');
    expect((screen.getByText(tpl.save) as HTMLButtonElement).disabled).toBe(true);
  });

  it('an unreadable folder SAYS the kinds come from use, and still saves', async () => {
    inspect().mockResolvedValue({ success: false, error: 'FOLDER_MISSING: x' });
    render(<SaveTemplatePanel spec={{ ...SPEC, view: 'kpi', fields: undefined, measure: { op: 'sum', field: 'Total' } }} />);
    expect(await screen.findByText(tpl.kindsUnread)).toBeTruthy();
    fireEvent.click(screen.getByText(tpl.save));
    await waitFor(() => expect(getUserTemplates()).toHaveLength(1));
    expect(getUserTemplates()[0]!.roles[0]!.kind).toBe('number');
  });
});
