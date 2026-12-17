// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageChoicePicker — which door draws, and which model on it.
 *
 * One row of chips (on this machine, credits, each cloud key), then the
 * models of the chosen door when it has more than one. Shared by the chat's
 * image card and Settings › Images, so the two always offer the same doors.
 */
import { ROUTE_LABEL } from '../../widgets/studio/studioErrors';
import type { ImageDefault, ImageRouteId } from '../../../lib/imageDefault';
import { isImageRoute } from '../../../lib/imageDefault';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** One door as `theia.imageRoutes()` returns it. */
export type PickerRow = Awaited<ReturnType<Window['mnemo']['theia']['imageRoutes']>> extends { data?: { routes: Array<infer R> } } ? R : never;

export interface ImageChoicePickerProps {
  rows: readonly PickerRow[];
  value: ImageDefault | null;
  onChange: (v: ImageDefault) => void;
  t: Translate;
  disabled?: boolean;
}

/** Where the bill goes, said under the chips: the person picks a door knowing what it costs. */
function costKey(route: ImageRouteId): string {
  if (route === 'local') return 'assistant.image.costLocal';
  if (route === 'mnemo') return 'assistant.image.costMnemo';
  return 'assistant.image.costCloud';
}

/** The door chips and the model list of the chosen door; only doors that can draw are offered. */
export function ImageChoicePicker({ rows, value, onChange, t, disabled = false }: ImageChoicePickerProps) {
  const usable = rows.filter(r => r.available && isImageRoute(r.route));
  const current = usable.find(r => r.route === value?.route);
  const chip = (on: boolean): React.CSSProperties => ({
    padding: '4px 10px', borderRadius: 999, fontSize: 12, cursor: disabled ? 'default' : 'pointer',
    border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
    background: on ? 'var(--accent-subtle, transparent)' : 'transparent',
    color: on ? 'var(--accent)' : 'var(--text-secondary)',
  });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div role="radiogroup" aria-label={t('assistant.image.how')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {usable.map(r => {
          const on = r.route === value?.route;
          return (
            <button
              key={r.route}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              style={chip(on)}
              onClick={() => {
                if (!isImageRoute(r.route)) return;
                const first = r.models[0];
                onChange(first ? { route: r.route, modelId: first.id } : { route: r.route });
              }}
            >
              {t(ROUTE_LABEL[r.route])}
            </button>
          );
        })}
      </div>
      {current && current.models.length > 1 && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
          <span>{t('assistant.image.model')}</span>
          <select
            value={value?.modelId ?? ''}
            disabled={disabled}
            onChange={e => { if (value) onChange({ route: value.route, modelId: e.target.value }); }}
            style={{
              flex: 1, minWidth: 0, padding: '4px 6px', borderRadius: 6, fontSize: 12,
              background: 'var(--bg-input, var(--bg-panel))', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
            }}
          >
            {current.models.map(m => <option key={m.id} value={m.id}>{m.label ?? m.id}</option>)}
          </select>
        </label>
      )}
      {value && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t(costKey(value.route))}</div>}
    </div>
  );
}
