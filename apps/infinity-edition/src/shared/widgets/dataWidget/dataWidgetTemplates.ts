// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dataWidgetTemplates — the library of ready-made dashboards (doc 130 lot 5).
 * Pure and WITHOUT IMPORTS: the renderer bundles it to show the library, main
 * re-checks every spec it produces before anything is placed.
 *
 * 🚨 A template never names a COLUMN. One artisan's till writes « Total », the
 * next one « Montant TTC », a café's « Amount ». A template declares ROLES (the
 * date, the amount, the item…), the folder the human picks is read, each role
 * is GUESSED from the column names (synonyms in the three product languages,
 * and the kind of values the column holds), and the human corrects the guess
 * before anything is placed — the CRM import's rule (doc 124 §14).
 *
 * 🎭 A role nobody could match is ABSENT, never « the first column »: an
 * optional role left empty drops the widgets that need it (and the dialog says
 * how many), a required one blocks the whole template until the human picks.
 *
 * Titles are i18n KEYS (`dataWidget.tpl.<template>.w.<widget>`): the library is
 * shown in seven languages and the widgets are titled in the language of the
 * person who placed them.
 *
 * @module widgets/dataWidget/dataWidgetTemplates
 */

export type RoleKind = 'date' | 'number' | 'text';

export interface TemplateRole {
  id: string;
  kind: RoleKind;
  required: boolean;
  /** Folded (lowercase, no accents) words a column name may contain, FR / EN / ES. */
  synonyms: readonly string[];
}

/** A spec with `$role` placeholders where a field name goes. */
export interface TemplateWidget {
  key: string;
  spec: Record<string, unknown>;
}

export interface DataTemplate {
  id: string;
  /** Lucide-free emoji: the library is a grid of cards, the icon is a hint, not a brand. */
  icon: string;
  roles: readonly TemplateRole[];
  widgets: readonly TemplateWidget[];
}

const DATE = ['date', 'jour', 'day', 'fecha', 'dia', 'datetime', 'horodatage', 'timestamp', 'echeance', 'due', 'vencimiento'];
const AMOUNT = ['total', 'montant', 'amount', 'importe', 'prix', 'price', 'precio', 'ttc', 'ca', 'recette', 'ventes', 'revenue', 'valeur', 'somme', 'monto'];

export const TEMPLATES: readonly DataTemplate[] = [
  {
    id: 'maker-sales',
    icon: '🏺',
    roles: [
      { id: 'date', kind: 'date', required: true, synonyms: DATE },
      { id: 'amount', kind: 'number', required: true, synonyms: AMOUNT },
      { id: 'item', kind: 'text', required: false, synonyms: ['article', 'produit', 'item', 'product', 'articulo', 'producto', 'designation', 'libelle', 'piece', 'nom'] },
      { id: 'place', kind: 'text', required: false, synonyms: ['lieu', 'place', 'lugar', 'canal', 'channel', 'marche', 'market', 'mercado', 'boutique', 'shop', 'tienda', 'point de vente'] },
    ],
    widgets: [
      { key: 'revenue', spec: { view: 'kpi', measure: { op: 'sum', field: '$amount' }, dateField: '$date', unit: '€' } },
      { key: 'sales', spec: { view: 'kpi', measure: { op: 'count' }, dateField: '$date' } },
      { key: 'basket', spec: { view: 'kpi', measure: { op: 'avg', field: '$amount' }, dateField: '$date', unit: '€' } },
      { key: 'weekly', spec: { view: 'timeseries', measure: { op: 'sum', field: '$amount' }, dateField: '$date', bucket: 'week', periods: 13, unit: '€' } },
      { key: 'byPlace', spec: { view: 'bars', groupBy: '$place', measure: { op: 'sum', field: '$amount' }, unit: '€' } },
      { key: 'byItem', spec: { view: 'bars', groupBy: '$item', measure: { op: 'sum', field: '$amount' }, unit: '€' } },
    ],
  },
  {
    id: 'cafe',
    icon: '☕',
    roles: [
      { id: 'date', kind: 'date', required: true, synonyms: DATE },
      { id: 'amount', kind: 'number', required: true, synonyms: AMOUNT },
      { id: 'item', kind: 'text', required: false, synonyms: ['article', 'produit', 'item', 'product', 'articulo', 'producto', 'plat', 'boisson', 'dish', 'drink', 'bebida'] },
      { id: 'payment', kind: 'text', required: false, synonyms: ['paiement', 'payment', 'pago', 'moyen', 'method', 'metodo', 'reglement', 'tender'] },
    ],
    widgets: [
      { key: 'revenueWeek', spec: { view: 'kpi', measure: { op: 'sum', field: '$amount' }, dateField: '$date', period: 'week', unit: '€' } },
      { key: 'ticketsWeek', spec: { view: 'kpi', measure: { op: 'count' }, dateField: '$date', period: 'week' } },
      { key: 'ticketAvg', spec: { view: 'kpi', measure: { op: 'avg', field: '$amount' }, dateField: '$date', period: 'week', unit: '€' } },
      { key: 'daily', spec: { view: 'timeseries', measure: { op: 'sum', field: '$amount' }, dateField: '$date', bucket: 'day', periods: 14, unit: '€' } },
      { key: 'topItems', spec: { view: 'bars', groupBy: '$item', measure: { op: 'count' } } },
      { key: 'payments', spec: { view: 'bars', groupBy: '$payment', measure: { op: 'sum', field: '$amount' }, unit: '€' } },
    ],
  },
  {
    id: 'expenses',
    icon: '🧾',
    roles: [
      { id: 'date', kind: 'date', required: true, synonyms: DATE },
      { id: 'amount', kind: 'number', required: true, synonyms: ['montant', 'amount', 'importe', 'total', 'prix', 'price', 'cout', 'cost', 'coste', 'depense', 'expense', 'gasto', 'monto', 'ttc', 'ht'] },
      { id: 'category', kind: 'text', required: false, synonyms: ['categorie', 'category', 'categoria', 'poste', 'type', 'nature', 'compte', 'account'] },
    ],
    widgets: [
      { key: 'month', spec: { view: 'kpi', measure: { op: 'sum', field: '$amount' }, dateField: '$date', unit: '€' } },
      { key: 'monthly', spec: { view: 'timeseries', measure: { op: 'sum', field: '$amount' }, dateField: '$date', bucket: 'month', periods: 12, unit: '€' } },
      { key: 'byCategory', spec: { view: 'bars', groupBy: '$category', measure: { op: 'sum', field: '$amount' }, unit: '€' } },
    ],
  },
  {
    id: 'orders',
    icon: '📦',
    roles: [
      { id: 'customer', kind: 'text', required: true, synonyms: ['client', 'customer', 'cliente', 'nom', 'name', 'nombre', 'destinataire'] },
      { id: 'due', kind: 'date', required: false, synonyms: ['echeance', 'due', 'livraison', 'delivery', 'entrega', 'vencimiento', 'date', 'fecha', 'pour le'] },
      { id: 'amount', kind: 'number', required: false, synonyms: ['montant', 'amount', 'importe', 'total', 'prix', 'price', 'precio', 'monto'] },
      { id: 'status', kind: 'text', required: false, synonyms: ['statut', 'status', 'estado', 'etat', 'etape', 'stage'] },
    ],
    widgets: [
      { key: 'list', spec: { view: 'table', fields: ['$customer', '$amount', '$due', '$status'], sortBy: { field: '$due', dir: 'asc' } } },
      { key: 'byStatus', spec: { view: 'bars', groupBy: '$status', measure: { op: 'count' } } },
      { key: 'value', spec: { view: 'kpi', measure: { op: 'sum', field: '$amount' }, unit: '€' } },
    ],
  },
  {
    id: 'stock',
    icon: '🗃️',
    roles: [
      { id: 'item', kind: 'text', required: true, synonyms: ['produit', 'product', 'producto', 'article', 'item', 'articulo', 'nom', 'name', 'reference', 'ref'] },
      { id: 'quantity', kind: 'number', required: true, synonyms: ['stock', 'quantite', 'quantity', 'qty', 'cantidad', 'qte', 'restant', 'dispo', 'available', 'existencias'] },
      { id: 'price', kind: 'number', required: false, synonyms: ['prix', 'price', 'precio', 'tarif', 'pvp'] },
    ],
    widgets: [
      { key: 'lowest', spec: { view: 'table', fields: ['$item', '$quantity', '$price'], sortBy: { field: '$quantity', dir: 'asc' }, limit: 15 } },
      { key: 'units', spec: { view: 'kpi', measure: { op: 'sum', field: '$quantity' } } },
      { key: 'products', spec: { view: 'kpi', measure: { op: 'count' } } },
    ],
  },
];

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** What the inspection of a folder tells about one column. */
export interface FieldInfo {
  name: string;
  /** Rows that carry the field. */
  count: number;
  /** How many of those values read as each kind. */
  kinds: { date: number; number: number; text: number };
}

export type RoleMapping = Record<string, string | null>;

/**
 * The column each role most likely is: a synonym in the column's name decides
 * (whole word beats substring), the kind of its values breaks ties and vetoes
 * nonsense (a « date » column that holds no date is not the date). A column is
 * given to at most ONE role. Unmatched roles are null — never a default column.
 */
export function guessMapping(template: DataTemplate, fields: readonly FieldInfo[]): RoleMapping {
  const taken = new Set<string>();
  const mapping: RoleMapping = {};
  // Required roles choose first: they are what the template cannot do without.
  const order = [...template.roles].sort((a, b) => Number(b.required) - Number(a.required));
  for (const role of order) {
    let best: { name: string; score: number } | null = null;
    for (const f of fields) {
      if (taken.has(f.name) || f.count === 0) continue;
      const share = f.kinds[role.kind] / f.count;
      // Veto: a date or number role needs most of the column to be that kind.
      if (role.kind !== 'text' && share < 0.6) continue;
      if (role.kind === 'text' && f.kinds.text / f.count < 0.5) continue;
      const words = fold(f.name).split(/[^a-z0-9]+/).filter(Boolean);
      const folded = fold(f.name);
      let score = 0;
      role.synonyms.forEach((syn, i) => {
        // Earlier synonyms are likelier: « Total » is the amount before « Prix unitaire » is.
        const rank = 1 - i / role.synonyms.length;
        if (words.includes(syn)) score = Math.max(score, 3 + rank);
        else if (syn.length >= 4 && folded.includes(syn)) score = Math.max(score, 2 + rank);
      });
      if (score === 0) continue;
      score += share * 0.1; // the kind of the values breaks what is left of a tie
      if (!best || score > best.score) best = { name: f.name, score };
    }
    mapping[role.id] = best ? best.name : null;
    if (best) taken.add(best.name);
  }
  return mapping;
}

export interface Instantiated {
  /** Ready specs, titled, pointing at the chosen source. main re-checks each one. */
  specs: Array<Record<string, unknown>>;
  /** Widgets left out because an optional role is unmapped. */
  skipped: string[];
  /** Required roles still unmapped: nothing can be placed until they are. */
  missing: string[];
}

function substitute(v: unknown, mapping: RoleMapping, used: Set<string>): unknown {
  if (typeof v === 'string' && v.startsWith('$')) {
    const role = v.slice(1);
    used.add(role);
    return mapping[role] ?? null;
  }
  if (Array.isArray(v)) return v.map((x) => substitute(x, mapping, used)).filter((x) => x !== null);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = substitute(x, mapping, used);
    return out;
  }
  return v;
}

/** Contains a null where a role was needed — i.e. the widget cannot be built. */
function hasHole(v: unknown): boolean {
  if (v === null) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (v && typeof v === 'object') return Object.values(v).some(hasHole);
  return false;
}

export function instantiate(
  template: DataTemplate,
  source: { root: string; sub?: string },
  mapping: RoleMapping,
  title: (key: string) => string,
): Instantiated {
  const missing = template.roles.filter((r) => r.required && !mapping[r.id]).map((r) => r.id);
  if (missing.length) return { specs: [], skipped: [], missing };
  const specs: Array<Record<string, unknown>> = [];
  const skipped: string[] = [];
  for (const w of template.widgets) {
    const built = substitute(w.spec, mapping, new Set()) as Record<string, unknown>;
    // An unmapped sort key means « not sorted », not « no table ».
    const sort = built['sortBy'] as { field?: unknown } | undefined;
    if (sort && sort.field === null) delete built['sortBy'];
    // A table keeps the columns it has; any other hole means the widget cannot be drawn.
    const holes = Object.entries(built).some(([k, v]) => k !== 'fields' && hasHole(v));
    if (holes) { skipped.push(w.key); continue; }
    specs.push({ version: 1, title: title(`dataWidget.tpl.${template.id}.w.${w.key}`).slice(0, 80), source: { ...source }, ...built });
  }
  return { specs, skipped, missing };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

/**
 * What each column of a set of rows holds — the input of `guessMapping` and of
 * the dialog's drop-downs. Most frequent columns first.
 */
export function fieldInfos(rows: ReadonlyArray<{ values: Readonly<Record<string, string | number | boolean>> }>): FieldInfo[] {
  const by = new Map<string, FieldInfo>();
  for (const r of rows) {
    for (const [name, v] of Object.entries(r.values)) {
      let f = by.get(name);
      if (!f) { f = { name, count: 0, kinds: { date: 0, number: 0, text: 0 } }; by.set(name, f); }
      f.count++;
      if (typeof v === 'number') f.kinds.number++;
      else if (typeof v === 'string' && ISO_DAY.test(v)) f.kinds.date++;
      else f.kinds.text++;
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
