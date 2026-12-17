// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * embedSpaceWords — how the card encoder's numbers and failures are said, in
 * the one place every screen that shows them reads (doc 160 §10.4): the
 * section of Settings (Vaults and Video › GPU) and the shell's offer card.
 *
 * Plain functions only: the components that import them keep Fast Refresh.
 */

/**
 * A decimal gigabyte (10⁹ bytes), the unit « Go » / « GB » means, as
 * PhraseMatteCard says it. 🚨 The 2.1.0 screen divided by 1024³ and wrote
 * « Go »: 1 665 293 108 bytes read « 1.55 Go » for a 1.67 GB download.
 */
export const GB = 1_000_000_000;

/** Bytes as decimal gigabytes, two decimals at most, no trailing zero. */
export function fmtGb(bytes: number): string {
  return (bytes / GB).toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Codes the screens say in words; any other code is shown as it came. The
 * card's own failures (doc 160 §10.1) are among them: a Blackwell owner whose
 * install failed reads why, not « NO_CUDA ».
 */
export const SAID_CODES = new Set([
  'ALREADY_RUNNING', 'NO_ORCHESTRATOR', 'IPC_TIMEOUT',
  'ARCH_UNSUPPORTED', 'NO_CUDA', 'CUDA_LIBS_MISSING', 'UNPROVEN',
]);

type Translate = (key: never, vars?: Record<string, string | number>) => string;

/** A code in words when the screen knows it, as it came otherwise. */
export function sayCode(t: Translate, code: string): string {
  return SAID_CODES.has(code) ? t(`nvidia.embed.errCode.${code}` as never) : code;
}
