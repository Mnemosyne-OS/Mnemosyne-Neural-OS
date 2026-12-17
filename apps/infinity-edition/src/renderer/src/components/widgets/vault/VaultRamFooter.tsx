// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultRamFooter — the strip at the bottom of the vault pad: what DocWatch is
 * doing right now, and what the memory engine is holding.
 *
 * Appears only when there is something to say (an active scan, or the last
 * event of one) — a permanently visible bar of zeros reads as a broken gauge
 * rather than as an idle machine.
 */
import { motion, AnimatePresence } from 'framer-motion';
import type { DocWatchEvent } from '../../../hooks/useDocWatch';

export interface VaultRamFooterProps {
  /** True while DocWatch is scanning. */
  dwActive: boolean;
  /** The last DocWatch event, or null when none happened this session. */
  dwLast: DocWatchEvent | null;
  /** Live RAM readout — null until the first tick, never a zeroed placeholder. */
  ram: { usedGB: number; totalGB: number; pct: number } | null;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function VaultRamFooter({ dwActive, dwLast, ram, t }: VaultRamFooterProps) {
  return (
    <>
    <AnimatePresence>
      {(dwActive || dwLast) && (
        <motion.div
          key="consolidation"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.22 }}
          onPointerDown={e => e.stopPropagation()}
          style={{
            flexShrink: 0,
            padding: '5px 14px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-void)',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <div style={{
              width: '5px', height: '5px', borderRadius: '50%', flexShrink: 0,
              background: dwActive ? 'hsla(160,60%,55%,1)' : 'hsla(160,40%,45%,0.5)',
              boxShadow: dwActive ? '0 0 5px hsla(160,60%,55%,0.7)' : 'none',
              animation: dwActive ? 'pulse 1.2s ease-in-out infinite' : 'none',
              transition: 'background 400ms, box-shadow 400ms',
            }} />
            <span style={{
              fontSize: '10px',
              color: dwActive ? 'hsla(160,60%,62%,1)' : 'var(--text-muted)',
              letterSpacing: '0.03em',
              flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              transition: 'color 400ms',
            }}>
              {dwActive
                ? dwLast?.type === 'embedding'
                  ? t('vaultWidget.vectorEncoding').replace('{file}', dwLast.fileName)
                  // [LEXICAL-ONLY] A words-only vault computes no vector; saying
                  // "vector encoding" here would be the screen claiming one.
                  : dwLast?.type === 'indexing'
                  ? t('vaultWidget.wordIndexing').replace('{file}', dwLast.fileName)
                  : t('vaultWidget.mnemonicConsolidation').replace('{file}', dwLast?.fileName ?? '…')
                : dwLast?.type === 'ingested'
                ? t('vaultWidget.encoded').replace('{file}', dwLast.fileName)
                : t('vaultWidget.pipelineInactive')}
            </span>
            {dwLast?.vectorDim && (
              <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                {dwLast.vectorDim}D
              </span>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>

    {ram && (
      <div onPointerDown={e => e.stopPropagation()} style={{
        flexShrink: 0,
        padding: '6px 14px 7px',
        borderTop: '1px solid var(--border-subtle)',
        display: 'flex', flexDirection: 'column', gap: '4px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '9px', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            {t('vaultWidget.systemRam')}
          </span>
          <span style={{
            fontSize: '10px', fontVariantNumeric: 'tabular-nums',
            color: ram.pct > 90 ? 'rgba(255,69,58,1)'
                 : ram.pct > 75 ? 'rgba(255,159,10,1)'
                 : 'var(--text-secondary)',
            transition: 'color 400ms',
          }}>
            {ram.usedGB} / {ram.totalGB} GB
          </span>
        </div>
        {/* Progress bar */}
        <div style={{ height: '2px', borderRadius: '1px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
          <div style={{
            height: '100%',
            width: `${Math.min(100, ram.pct)}%`,
            borderRadius: '1px',
            background: ram.pct > 90 ? 'rgba(255,69,58,0.85)'
                       : ram.pct > 75 ? 'rgba(255,159,10,0.85)'
                       : 'rgba(52,199,89,0.85)',
            transition: 'width 800ms ease, background 400ms ease',
          }} />
        </div>
      </div>
    )}
    </>
  );
}
