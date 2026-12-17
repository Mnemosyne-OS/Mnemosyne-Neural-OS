// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * runtimeKindIcon — which glyph stands for which engine held in memory.
 *
 * In its own module because two screens draw the engines (the Diagnostics
 * window's distant view and the Log viewer's map), and a `.tsx` that exports a
 * value beside its component is the pair React Fast Refresh refuses.
 *
 * @module components/widgets/dev/runtimeKindIcon
 */
import {
  AudioLines, Brain, Cpu, Eye, Mic, ScanText, Scissors, ShieldCheck, Sparkles, Waypoints, Zap, type LucideIcon,
} from 'lucide-react';
import type { LoadedRuntime } from './devDiagnosticsTypes';

/** Which glyph stands for which engine. Theia gets the eye — it IS the sight. */
export const RUNTIME_KIND_ICON: Record<LoadedRuntime['kind'], LucideIcon> = {
  'llm': Brain,
  'embed': Waypoints,
  'embed-gpu': Zap,
  'rerank': Waypoints,
  // The wake word's engine (doc 165): the microphone it listens through.
  'wake': Mic,
  'stt-local': Mic,
  'stt-gpu': Mic,
  'tts-neural': AudioLines,
  'ocr': ScanText,
  'img': Eye,
  'img-rmbg': Scissors,
  // The phrase matte (doc 189): a cut-out too.
  'phrase-matte': Scissors,
  // The image generator (doc 92): it makes pictures, Theia reads them.
  'img-forge': Sparkles,
  // The orb router's cross-check (doc 207): a second reading of a sentence.
  'crosscheck': ShieldCheck,
};

/** True for a kind this build knows: it has a glyph and its names in the locales. */
export function isKnownRuntimeKind(kind: string): kind is LoadedRuntime['kind'] {
  return Object.prototype.hasOwnProperty.call(RUNTIME_KIND_ICON, kind);
}

/**
 * The glyph of an engine's FAMILY: the graphics-card twin of an engine wears
 * that engine's glyph (`embed-gpu` the one of `embed`). Where a screen says
 * « on the card » by another mark, the bolt is then said once.
 */
export function runtimeFamilyIcon(kind: string): LucideIcon {
  const family = kind.replace(/-gpu$/, '');
  return runtimeKindIcon(isKnownRuntimeKind(family) ? family : kind);
}

/** A kind main sends before this map learns it draws the generic chip, never a crash. */
export function runtimeKindIcon(kind: string): LucideIcon {
  return isKnownRuntimeKind(kind) ? RUNTIME_KIND_ICON[kind] : Cpu;
}
