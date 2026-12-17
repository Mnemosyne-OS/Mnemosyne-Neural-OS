// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * userTemplates — a window's spec becomes a template of NAMED roles, with no
 * folder and no data, and places back through the library's own machinery.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  addWindow, columnsOf, templatize, toDataTemplate, kindFromValues, parseUserTemplates,
  saveUserTemplate, getUserTemplates, deleteUserTemplate, __resetUserTemplates, USER_TEMPLATES_KEY,
  type ColumnChoice,
} from './userTemplates';
import { guessMapping, instantiate } from '../../../shared/widgets/dataWidget/dataWidgetTemplates';

const SPEC = {
  version: 1, title: 'Ventes par pièce', source: { root: 'C:\\V', sub: 'caisse' }, view: 'bars',
  groupBy: 'Pièce', measure: { op: 'sum', field: 'Total TTC' }, where: [{ field: 'Lieu', op: 'eq', value: 'Marché' }],
};
const choice = (column: string, label: string, kind: ColumnChoice['kind'], roleId: string | null = null): ColumnChoice =>
  ({ column, roleId, label, kind, required: true });

beforeEach(() => { localStorage.clear(); __resetUserTemplates(); });

describe('userTemplates', () => {
  it('finds every column a spec names, once, in reading order', () => {
    expect(columnsOf(SPEC)).toEqual(['Total TTC', 'Pièce', 'Lieu']);
    expect(columnsOf({ view: 'table', fields: ['a', 'b'], sortBy: { field: 'a', dir: 'asc' }, dateField: 'd' })).toEqual(['a', 'b', 'd']);
  });

  it('🚨 a template keeps NO folder and no title, and names roles instead of columns', () => {
    const out = templatize(SPEC, { 'Pièce': 'r1', 'Total TTC': 'r2', 'Lieu': 'r3' });
    expect(out).not.toHaveProperty('source');
    expect(out).not.toHaveProperty('title');
    expect(out['groupBy']).toBe('$r1');
    expect(out['measure']).toEqual({ op: 'sum', field: '$r2' });
    expect(out['where']).toEqual([{ field: '$r3', op: 'eq', value: 'Marché' }]);
  });

  it('🚨 a saved template places on ANOTHER folder through the library, its columns guessed from the names it was made of', () => {
    const built = addWindow(null, { name: 'Mon atelier', icon: '🏺', title: 'Ventes par pièce', spec: SPEC, columns: [
      choice('Total TTC', 'Montant', 'number'), choice('Pièce', 'Pièce', 'text'), choice('Lieu', 'Lieu', 'text'),
    ] });
    if (!built.ok) throw new Error(built.error);
    const { template, title } = toDataTemplate(built.template);
    const fields = [
      { name: 'Pièce', count: 5, kinds: { date: 0, number: 0, text: 5 } },
      { name: 'Total TTC', count: 5, kinds: { date: 0, number: 5, text: 0 } },
      { name: 'Lieu', count: 5, kinds: { date: 0, number: 0, text: 5 } },
    ];
    const mapping = guessMapping(template, fields);
    const plan = instantiate(template, { root: 'D:\\Autre' }, mapping, title);
    expect(plan.missing).toEqual([]);
    expect(plan.specs).toEqual([{
      version: 1, title: 'Ventes par pièce', source: { root: 'D:\\Autre' }, view: 'bars',
      groupBy: 'Pièce', measure: { op: 'sum', field: 'Total TTC' }, where: [{ field: 'Lieu', op: 'eq', value: 'Marché' }],
    }]);
  });

  it('a second window joins a template and REUSES the role it picks', () => {
    const first = addWindow(null, { name: 'A', icon: '', title: 'w1', spec: SPEC, columns: [
      choice('Total TTC', 'Montant', 'number'), choice('Pièce', 'Pièce', 'text'), choice('Lieu', 'Lieu', 'text'),
    ] });
    if (!first.ok) throw new Error(first.error);
    const amount = first.template.roles.find((r) => r.label === 'Montant')!;
    const second = addWindow(first.template, { name: '', icon: '', title: 'w2', spec: { version: 1, title: 'x', source: { root: 'C:\\V' }, view: 'kpi', measure: { op: 'sum', field: 'Montant HT' } },
      columns: [choice('Montant HT', '', 'number', amount.id)] });
    if (!second.ok) throw new Error(second.error);
    expect(second.template.roles).toHaveLength(3);
    expect(second.template.widgets).toHaveLength(2);
    expect(amount.synonyms).toEqual(['total ttc']);
    expect(second.template.roles.find((r) => r.id === amount.id)!.synonyms).toEqual(['total ttc', 'montant ht']);
  });

  it('refuses a half template: no name, an unnamed role, a column left out, a « $ » filter value', () => {
    const cols = [choice('Total TTC', 'M', 'number'), choice('Pièce', 'P', 'text'), choice('Lieu', 'L', 'text')];
    expect(addWindow(null, { name: ' ', icon: '', title: '', spec: SPEC, columns: cols })).toEqual({ ok: false, error: 'NO_NAME' });
    expect(addWindow(null, { name: 'x', icon: '', title: '', spec: SPEC, columns: [cols[0]!, cols[1]!, { ...cols[2]!, label: ' ' }] })).toEqual({ ok: false, error: 'NO_ROLE_LABEL' });
    expect(addWindow(null, { name: 'x', icon: '', title: '', spec: SPEC, columns: cols.slice(0, 2) })).toEqual({ ok: false, error: 'UNMAPPED_COLUMN: Lieu' });
    const dollar = { ...SPEC, where: [{ field: 'Lieu', op: 'eq', value: '$5' }] };
    expect(addWindow(null, { name: 'x', icon: '', title: '', spec: dollar, columns: cols })).toEqual({ ok: false, error: 'DOLLAR_VALUE' });
  });

  it('a role kind is what most values ARE; an unseen column has no measured kind', () => {
    expect(kindFromValues({ date: 0, number: 9, text: 1 })).toBe('number');
    expect(kindFromValues({ date: 7, number: 0, text: 3 })).toBe('date');
    expect(kindFromValues({ date: 2, number: 2, text: 2 })).toBe('text');
    expect(kindFromValues(undefined)).toBeNull();
  });

  it('stores, survives a reload, deletes; a malformed stored entry is dropped, never half-read', () => {
    const built = addWindow(null, { name: 'A', icon: '', title: 'w', spec: SPEC, columns: [
      choice('Total TTC', 'M', 'number'), choice('Pièce', 'P', 'text'), choice('Lieu', 'L', 'text'),
    ] });
    if (!built.ok) throw new Error(built.error);
    expect(saveUserTemplate(built.template)).toEqual({ ok: true });
    __resetUserTemplates();
    expect(getUserTemplates().map((t) => t.name)).toEqual(['A']);
    expect(parseUserTemplates([{ ...built.template, roles: [{ id: 'r1', label: 'x', kind: 'color', required: true, synonyms: [] }] }])).toEqual([]);
    expect(parseUserTemplates([{ ...built.template, id: 'maker-sales' }])).toEqual([]);
    expect(deleteUserTemplate(built.template.id)).toBe(true);
    expect(JSON.parse(localStorage.getItem(USER_TEMPLATES_KEY)!)).toEqual([]);
  });
});
