// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * epiphanyTypes — what a spark IS, and the two tile surfaces both views draw it
 * with. Shared so the analysis view can be typed without importing the widget
 * that owns the list.
 */
/** An epiphany link (dream bridge or resonance) as surfaced by the neural handlers. */
export interface EpiphanySpark {
  id?: string;
  kind?: string;
  dbs?: number;
  offerable?: boolean;
  similarity: number;
  sourceId: number;
  targetId: number;
  sourceVaultId?: string;
  targetVaultId?: string;
  sourceVault?: string;
  targetVault?: string;
  sourceLabel?: string;
  targetLabel?: string;
  sourceSpine?: string;
  targetSpine?: string;
  sourceContent?: string;
  targetContent?: string;
}

/** A small colored vault pill for a tile endpoint. */
export const vaultPill = (color: string): React.CSSProperties => ({
  flexShrink: 0, fontSize: '9px', fontFamily: 'monospace', fontWeight: 'bold',
  padding: '3px 8px', borderRadius: '999px', color,
  background: 'rgba(255,255,255,0.04)', border: `1px solid ${color}`,
  maxWidth: '130px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
});

/** Readable (wrapping) endpoint label for a tile. */
export const tileLabel: React.CSSProperties = {
  fontSize: '12px', color: 'var(--text-primary)', lineHeight: 1.4,
  fontFamily: 'sans-serif', wordBreak: 'break-word',
};

/** Unwraps a chronicle payload down to its readable text, however it is nested. */
export function recursiveExtract(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        return recursiveExtract(JSON.parse(trimmed));
      } catch {
        return val;
      }
    }
    return val;
  }
  if (typeof val === 'object') {
    const o = val as Record<string, unknown>;
    const raw = o['raw'] ?? o['content'] ?? o['text'] ?? o['message'] ?? o['rawText'];
    if (raw !== undefined) {
      return recursiveExtract(raw);
    }
    return JSON.stringify(val);
  }
  return String(val);
}

/** Format extract texts for visual presentation. */
export function getExcerpt(contentJson: string): string {
  try {
    let text = recursiveExtract(contentJson);
    text = text.replace(/\r\n/g, '\n');
    if (text.startsWith('/**')) {
      text = text.replace(/^\/\*\*+\s*/, '').replace(/\*+\/\s*$/, '');
    }
    return text.trim();
  } catch {
    return contentJson;
  }
}

