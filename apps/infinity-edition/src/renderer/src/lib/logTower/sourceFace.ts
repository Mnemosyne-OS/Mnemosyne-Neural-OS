// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sourceFace — the name and the icon a journal source is shown under.
 *
 * A window wears what the dock gives it (its catalogue label, its icon under
 * the person's icon pack), a cartridge what its manifest declared, an engine a
 * name of ours and a line icon. A raw tag is printed as the tag it is: making
 * up a friendlier name for `[SITH]` would be a name nobody can search for.
 *
 * Returns DATA, never a node: the icon is drawn by SourceIcon. Kept apart so
 * the naming rules are testable, and so the component file exports only a
 * component (Fast Refresh refuses a file that exports both).
 *
 * @module lib/logTower/sourceFace
 */
import { ALL_BUILTIN_ITEMS, type DockItem } from '../dockConfig';
import type { EngineFamily, LogSource } from './logSource';

/** What is known about an installed cartridge, for drawing it. */
export interface CartridgeFace {
  name: string;
  /** The icon main resolved from the manifest, a `data:image/…` URI. */
  iconUrl?: string;
}

export type SourceIconSpec =
  /** Drawn as the dock draws it: pack-aware, hue and all. */
  | { type: 'dock'; item: DockItem }
  /** A system key of the icon packs (`sys-settings`), with its glyph fallback. */
  | { type: 'system'; key: string; glyph: string }
  | { type: 'engine'; family: EngineFamily }
  | { type: 'window' }
  | { type: 'tag' }
  | { type: 'unknown' };

export interface SourceFace {
  /** A name ready to print. Absent when `labelKey` is the name. */
  label?: string;
  /** A locale key for the name. */
  labelKey?: string;
  icon: SourceIconSpec;
}

/**
 * Windows that exist on the board and are not in the dock catalogue, each
 * under the title its own window wears. `logSource.drift.test.ts` holds every
 * window id the attribution can produce to the catalogue or to this table.
 */
const EXTRA_WINDOWS: Readonly<Record<string, SourceFace>> = {
  settings: { labelKey: 'nav.settings', icon: { type: 'system', key: 'sys-settings', glyph: '⚙' } },
  'founder-messages': { labelKey: 'founderMessages.title', icon: { type: 'system', key: 'sys-messages', glyph: '✉' } },
  skills: { labelKey: 'skills.title', icon: { type: 'window' } },
  'dev-station': { labelKey: 'devStation.title', icon: { type: 'window' } },
  'night-translate': { labelKey: 'nightTranslate.title', icon: { type: 'window' } },
  'data-widget': { labelKey: 'dataWidget.untitled', icon: { type: 'window' } },
};

/**
 * `some-window` → `Some window`: an id made readable. The last resort, for a
 * window id nobody named: that drift test keeps every known id away from it.
 */
function humanise(id: string): string {
  const spaced = id.replace(/[-_]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : id;
}

/** The last segment of `@scope/name`: what a person calls a cartridge anyway. */
function shortCartridgeName(id: string): string {
  return id.split('/').pop() || id;
}

export function faceOf(source: LogSource, cartridges: ReadonlyMap<string, CartridgeFace>): SourceFace {
  switch (source.kind) {
    case 'window': {
      const item = ALL_BUILTIN_ITEMS.find(i => i.id === source.ref);
      if (item) return { label: item.label, icon: { type: 'dock', item } };
      return EXTRA_WINDOWS[source.ref] ?? { label: humanise(source.ref), icon: { type: 'window' } };
    }
    case 'cartridge': {
      const known = cartridges.get(source.ref);
      const label = known?.name || shortCartridgeName(source.ref);
      return {
        label,
        icon: {
          type: 'dock',
          // `plugin-<appId>` is the id usePinToDock gives the same cartridge:
          // the hue a coloured pack derives here is the one its dock icon has.
          item: {
            id: `plugin-${source.ref}`, icon: '🧩', label, type: 'plugin', pluginId: source.ref,
            ...(known?.iconUrl ? { iconUrl: known.iconUrl } : {}),
          },
        },
      };
    }
    case 'engine':
      return { labelKey: `devLogs.source.${source.ref}`, icon: { type: 'engine', family: source.ref as EngineFamily } };
    case 'tag':
      return { label: `[${source.ref}]`, icon: { type: 'tag' } };
    default:
      return { labelKey: 'devLogs.source.unknown', icon: { type: 'unknown' } };
  }
}

/** The face's name, through the caller's `t`. */
export function faceName(face: SourceFace, t: (key: string) => string): string {
  return face.label ?? (face.labelKey ? t(face.labelKey) : '');
}

/** `21 823` → `21.8k`: a count that has to fit a tile. Exact below a thousand. */
export function compactCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1)}k`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`;
  return `${(Math.floor(n / 100_000) / 10).toFixed(1)}M`;
}

/** `components/widgets/review/FilmPage.tsx` → `review/FilmPage.tsx`. */
export function shortFile(file: string): string {
  return file.split('/').slice(-2).join('/');
}
