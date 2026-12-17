// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChunkInjection — on the memory step (doc 192 §16), what the embedding engine
 * does, shown on the stage, in four beats: a document appears, a scan line
 * reads it top to bottom, it splits into passages (each framed), then the
 * passages fly into the brain one after the other and go out there. On a loop
 * while the step is open, a different kind of document each time: the ones the
 * memory reads (PDF, Word, PowerPoint, OpenDocument, Markdown, images). Someone
 * who said they come from a notes app (Obsidian, Logseq, AFFiNE, Notion) sees
 * that app's notes scanned first, each under its own mark. Drawn
 * in CSS over the brain; nothing under prefers-reduced-motion.
 *
 * @module components/onboarding/ChunkInjection
 */
import { useEffect, useState } from 'react';
import BrandMark, { type BrandName } from './BrandMark';

/** The page sits left of the brain; the brain's centre is the stage's (50 %, 48 %). */
const PAGE = { left: 9, top: 30, width: 15, height: 34 } as const;
const CHUNKS = 4;
const LINES_PER_CHUNK = 3;
/** The beats of one loop, in ms from its start. */
const LOOP_MS = 6200;
const APPEAR_MS = 600;
const SCAN_AT_MS = 650, SCAN_MS = 1200;
const SPLIT_AT_MS = 1950, SPLIT_MS = 550;
const FLY_AT_MS = 2650, FLY_MS = 1100, FLY_STAGGER_MS = 380;
/** How far apart the passages move when the page splits, in % of the stage's height per step from the middle. */
const SPLIT_GAP = 1.8;

/** The documents shown in turn: their extension and colour; an image is cut into tiles, not lines. */
interface Kind { ext: string; color: string; image?: boolean; brand?: BrandName }
const KINDS: ReadonlyArray<Kind> = [
  { ext: 'PDF', color: 'var(--accent-danger-text)' },
  { ext: 'DOCX', color: 'var(--accent-info-text)' },
  { ext: 'PPTX', color: 'var(--accent-orange)' },
  { ext: 'ODT', color: 'var(--accent-success-text)' },
  { ext: 'MD', color: 'var(--text-secondary)' },
  { ext: 'PNG', color: 'var(--accent-violet)', image: true },
];
/** The first scan for someone who comes from Obsidian: their vault's notes. */
const BRAND_KINDS: Record<BrandName, Kind> = {
  obsidian: { ext: 'Obsidian', color: 'var(--accent-violet)', brand: 'obsidian' },
  logseq: { ext: 'Logseq', color: 'var(--accent-success-text)', brand: 'logseq' },
  affine: { ext: 'AFFiNE', color: 'var(--accent-info-text)', brand: 'affine' },
  notion: { ext: 'Notion', color: 'var(--text-primary)', brand: 'notion' },
  // Required by the type; the onboarding never passes graphify here (it maps code, not notes).
  graphify: { ext: 'graphify', color: 'var(--accent-info-text)', brand: 'graphify' },
};
const FALLBACK: Kind = { ext: 'PDF', color: 'var(--accent-danger-text)' };

const CSS = `
@keyframes mnemo-doc-appear { from { opacity: 0; transform: translateY(10px) scale(0.96); } to { opacity: 1; transform: none; } }
@keyframes mnemo-doc-frame { 0%, 85% { opacity: 1; } 100% { opacity: 0; } }
@keyframes mnemo-doc-scan {
  0% { top: 0%; opacity: 0; } 8% { opacity: 1; } 92% { opacity: 1; } 100% { top: 100%; opacity: 0; }
}
@keyframes mnemo-chunk-split {
  from { top: var(--y0); border-color: transparent; }
  to { top: var(--y1); border-color: var(--accent); }
}
@keyframes mnemo-chunk-fly {
  0%   { left: var(--x0); top: var(--y1); transform: none; opacity: 1; border-color: var(--accent); }
  25%  { transform: scale(1.05); box-shadow: 0 0 16px color-mix(in srgb, var(--accent) 60%, transparent); }
  88%  { opacity: 1; }
  100% { left: 50%; top: 48%; transform: translate(-50%, -50%) scale(0.08); opacity: 0; }
}
.mnemo-doc { position: absolute; }
.mnemo-chunk { position: absolute; left: var(--x0); top: var(--y0); border: 1.5px dashed transparent; border-radius: 4px; padding: 3px 5px;
  background: color-mix(in srgb, var(--bg-surface) 85%, transparent); }
@media (prefers-reduced-motion: reduce) { .mnemo-doc, .mnemo-chunk { display: none; } }
`;

/** A line of text, as a bar: varied widths so it reads as a paragraph. */
const Line = ({ w }: { w: number }) => (
  <span aria-hidden style={{ display: 'block', height: 4, width: `${w}%`, margin: '4px 0', borderRadius: 2, background: 'var(--text-muted)', opacity: 0.55 }} />
);
const widthOf = (chunk: number, line: number) => 62 + ((chunk * 7 + line * 13) % 34);

export default function ChunkInjection({ sources = [] }: { sources?: readonly BrandName[] }) {
  // Each loop remounts the scene so its animations play again, with the next kind of document.
  const [loop, setLoop] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLoop(n => n + 1), LOOP_MS);
    return () => clearInterval(timer);
  }, []);
  const chunkH = PAGE.height / CHUNKS;
  // The notes apps ticked first, once each, then the kinds of documents in turn.
  const kind = loop < sources.length
    ? BRAND_KINDS[sources[loop] as BrandName]
    : (KINDS[(loop - sources.length) % KINDS.length] ?? FALLBACK);

  return (
    <div key={loop} aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}>
      <style>{CSS}</style>
      {/* The page: it appears, is scanned, and its frame goes when it splits. */}
      <div
        className="mnemo-doc"
        style={{
          left: `${PAGE.left}%`, top: `${PAGE.top}%`, width: `${PAGE.width}%`, height: `${PAGE.height}%`,
          borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'color-mix(in srgb, var(--bg-surface) 60%, transparent)',
          animation: `mnemo-doc-appear ${APPEAR_MS}ms ease-out both, mnemo-doc-frame ${SPLIT_MS}ms ease-in ${SPLIT_AT_MS}ms both`,
        }}
      >
        <span style={{
          position: 'absolute', top: -10, right: -8, padding: '2px 7px', borderRadius: 6, fontSize: 10, fontWeight: 800, letterSpacing: '0.06em',
          display: 'flex', alignItems: 'center', gap: 4,
          color: kind.brand ? 'var(--text-primary)' : 'var(--bg-void)',
          background: kind.brand ? 'var(--bg-surface)' : kind.color,
          border: kind.brand ? `1px solid ${kind.color}` : 'none',
        }}>{kind.brand && <span style={{ color: kind.color }}><BrandMark name={kind.brand} size={13} /></span>}{kind.ext}</span>
        {/* The scan line, reading the page top to bottom. */}
        <span style={{
          position: 'absolute', left: -6, right: -6, height: 2, borderRadius: 2, background: 'var(--accent)',
          boxShadow: '0 0 12px 3px color-mix(in srgb, var(--accent) 65%, transparent)',
          animation: `mnemo-doc-scan ${SCAN_MS}ms linear ${SCAN_AT_MS}ms both`,
        }} />
      </div>
      {Array.from({ length: CHUNKS }, (_, c) => {
        const y0 = PAGE.top + 1 + c * chunkH;
        const y1 = y0 + (c - (CHUNKS - 1) / 2) * SPLIT_GAP;
        return (
          <div
            key={c}
            className="mnemo-chunk"
            style={{
              ['--x0' as string]: `${PAGE.left + 1}%`,
              ['--y0' as string]: `${y0}%`,
              ['--y1' as string]: `${y1}%`,
              width: `${PAGE.width - 2}%`,
              // The split holds its end until the flight starts; the flight has no
              // backwards fill, or it would place the passage apart from the first frame.
              animation: `mnemo-doc-appear ${APPEAR_MS}ms ease-out both, mnemo-chunk-split ${SPLIT_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1) ${SPLIT_AT_MS}ms both, mnemo-chunk-fly ${FLY_MS}ms cubic-bezier(0.5, 0, 0.3, 1) ${FLY_AT_MS + c * FLY_STAGGER_MS}ms forwards`,
            }}
          >
            {kind.image
              // An image: a tile of the picture.
              ? <span aria-hidden style={{ display: 'block', height: 26, borderRadius: 3, background: `linear-gradient(160deg, color-mix(in srgb, ${kind.color} 70%, transparent), color-mix(in srgb, var(--accent-info-text) 40%, transparent))` }} />
              : Array.from({ length: LINES_PER_CHUNK }, (_, l) => <Line key={l} w={widthOf(c, l)} />)}
          </div>
        );
      })}
    </div>
  );
}
