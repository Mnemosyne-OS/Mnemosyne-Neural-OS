// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * studioTools — what the left rail can do, and which variant it remembers.
 *
 * A rail with one button per operation would be a wall of icons. A rail with
 * one button per INTENTION is five: frame it, cut it out, blur behind it, redo
 * a zone, make another one. Each button holds the variants of that intention,
 * a press runs the one you used last, and a long press opens the rest.
 *
 * The remembered variant is the whole point: the second time you crop, the
 * press that worked yesterday works today without opening anything.
 */

/** Everything the rail can ask the studio to do. */
export type StudioOp =
  | 'crop-manual'
  | 'crop-subject'
  | 'rmbg'
  | 'outline'
  | 'layers'
  | 'blur'
  | 'zone-replace'
  | 'zone-erase'
  | 'duplicate'
  | 'variation'
  | 'text-scan'
  | 'text-add';

export interface ToolVariant {
  op: StudioOp;
  /** Locale key for the name. Every tool says its own name (doc 86 §17). */
  labelKey: string;
  /** lucide icon name, resolved by the component. */
  icon: string;
  /** True when the op needs a zone drawn on the picture first. */
  needsZone?: boolean;
  /** True when the op costs a provider call rather than local pixels. */
  costs?: boolean;
}

export interface ToolGroup {
  id: string;
  labelKey: string;
  /** Never empty: a group with no variant is a button that presses into nothing. */
  variants: readonly [ToolVariant, ...ToolVariant[]];
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    id: 'frame',
    labelKey: 'imageStudio.toolFrame',
    variants: [
      // Framing is the hand's alone (doc 92 §18): "a real crop, not something
      // that needs a model" (field 2026-09-29). The subject crop runs the
      // matting model, so it lives with the other model cuts below.
      { op: 'crop-manual', labelKey: 'imageStudio.cropManual', icon: 'Crop' },
    ],
  },
  {
    id: 'cut',
    labelKey: 'imageStudio.toolCut',
    variants: [
      // One entry, not two: the matting QUALITY (lite/hq) is a Settings choice
      // the host reads for itself, and a rail button claiming to pick it here
      // would be naming an option this call cannot carry.
      { op: 'rmbg', labelKey: 'appearance.ornamentRemoveBg', icon: 'Scissors' },
      { op: 'outline', labelKey: 'appearance.ornamentOutline', icon: 'Sticker' },
      { op: 'crop-subject', labelKey: 'appearance.ornamentCropSubject', icon: 'Focus' },
    ],
  },
  {
    // Its own button, not a variant behind a long press: tucked under the
    // scissors it was a feature nobody could find (field report 2026-09-29,
    // "je vois pas séparer en calques"). On OpenRouter whatever route draws:
    // it is the only door with a model for it (doc 92 §16).
    id: 'layers',
    labelKey: 'imageStudio.layersSplit',
    variants: [
      { op: 'layers', labelKey: 'imageStudio.layersSplit', icon: 'Layers', costs: true },
    ],
  },
  {
    // Writing on the board: a text plane where the eye is, styled in the
    // palette (bold, italic, underline, strike, any font of this machine).
    // Needs no picture picked, unlike every other tool (doc 92 §22).
    id: 'write',
    labelKey: 'imageStudio.textAdd',
    variants: [
      { op: 'text-add', labelKey: 'imageStudio.textAdd', icon: 'Type' },
    ],
  },
  {
    // Local OCR, free: reads the lines and where they are, then each can be
    // copied, redrawn by a model, or erased and retyped (doc 92 §20).
    id: 'text',
    labelKey: 'imageStudio.toolText',
    variants: [
      { op: 'text-scan', labelKey: 'imageStudio.textScan', icon: 'ScanText' },
    ],
  },
  {
    id: 'focus',
    labelKey: 'imageStudio.toolFocus',
    variants: [
      { op: 'blur', labelKey: 'appearance.ornamentBlurBg', icon: 'Aperture' },
    ],
  },
  {
    id: 'zone',
    labelKey: 'imageStudio.toolZone',
    variants: [
      { op: 'zone-replace', labelKey: 'imageStudio.zoneReplace', icon: 'SquarePen', needsZone: true, costs: true },
      { op: 'zone-erase', labelKey: 'imageStudio.zoneErase', icon: 'Eraser', needsZone: true, costs: true },
    ],
  },
  {
    id: 'more',
    labelKey: 'imageStudio.toolMore',
    variants: [
      { op: 'duplicate', labelKey: 'imageStudio.duplicate', icon: 'Copy' },
      { op: 'variation', labelKey: 'imageStudio.variation', icon: 'Shuffle', costs: true },
    ],
  },
];

export const QUICK_KEY = 'mnemo_studio_quick_tools';

export function findVariant(op: StudioOp): ToolVariant | null {
  for (const g of TOOL_GROUPS) {
    const v = g.variants.find(x => x.op === op);
    if (v) return v;
  }
  return null;
}

/**
 * The remembered variant per group, read back defensively.
 *
 * A stored op that no longer exists (a tool removed between versions) falls
 * back to the group's first variant rather than leaving a button that presses
 * into nothing.
 */
export function loadQuickTools(raw: string | null): Record<string, StudioOp> {
  const out: Record<string, StudioOp> = {};
  for (const g of TOOL_GROUPS) out[g.id] = g.variants[0].op;
  if (!raw) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.warn('[studioTools] stored quick tools are not JSON — using defaults:', err);
    return out;
  }
  if (!parsed || typeof parsed !== 'object') return out;
  for (const g of TOOL_GROUPS) {
    const stored = (parsed as Record<string, unknown>)[g.id];
    if (typeof stored === 'string' && g.variants.some(v => v.op === stored)) {
      out[g.id] = stored as StudioOp;
    }
  }
  return out;
}

export function serializeQuickTools(quick: Record<string, StudioOp>): string {
  return JSON.stringify(quick);
}
