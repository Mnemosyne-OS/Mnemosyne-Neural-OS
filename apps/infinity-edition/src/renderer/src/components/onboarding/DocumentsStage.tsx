// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DocumentsStage — on the stage of « Les documents », in the brain's place
 * (Tony, 30/10: « faire comprendre la différence entre les différents
 * moteurs »). The three ways a document becomes text, side by side:
 * - the reading built into the app (a PDF with text, Word, PowerPoint,
 *   OpenDocument, Markdown): always on, nothing to download;
 * - RapidOCR, for the pages without text, on any processor;
 * - MinerU, the same pages with their layout, tables and formulas kept, on an
 *   NVIDIA card with a licence.
 * The engine picked is lit. Above, the reading in motion: a scanned page, a
 * line reading it, the text coming out.
 *
 * Facts from main's engine registry (models/ocrLocal.ts: RapidOCR is ONNX on
 * the CPU, MinerU installs a CUDA PyTorch then downloads its models on the
 * first extract; a PDF with a text layer never goes through OCR).
 *
 * @module components/onboarding/DocumentsStage
 */
import { useEffect, useState } from 'react';
import { FileText, Lock } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

const LOOP_MS = 6000;

const CSS = `
@keyframes do-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes do-scan { 0% { top: 4%; } 70%, 100% { top: 92%; } }
@keyframes do-line { from { width: 0; } }
@media (prefers-reduced-motion: reduce) { .do-anim { animation: none !important; } }
`;

/** Restarts its children every loop, so their timed animations play again. */
function useLoop(): number {
  const [loop, setLoop] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLoop(n => n + 1), LOOP_MS);
    return () => clearInterval(timer);
  }, []);
  return loop;
}

const panel = { position: 'relative', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-void)', overflow: 'hidden' } as const;

/** A scanned page read by a moving line, its text written out beside it. */
function OcrMotion() {
  const loop = useLoop();
  const widths = [88, 72, 94, 60, 82, 50];
  return (
    <div key={loop} data-testid="documents-motion" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'stretch' }}>
      <div style={{ ...panel, height: 130, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 9, transform: 'rotate(-1.5deg)' }}>
        {widths.map((w, i) => (
          <span key={i} style={{ height: 6, width: `${w}%`, borderRadius: 3, background: 'color-mix(in srgb, var(--text-muted) 55%, transparent)', filter: 'blur(0.6px)' }} />
        ))}
        <span className="do-anim" style={{ position: 'absolute', left: 0, right: 0, height: 2, background: 'var(--accent)', boxShadow: '0 0 12px var(--accent)', animation: `do-scan ${LOOP_MS / 1000}s linear infinite` }} />
      </div>
      <div style={{ ...panel, height: 130, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
        {widths.map((w, i) => (
          <span key={i} className="do-anim" style={{ height: 6, width: `${w}%`, borderRadius: 3, background: 'var(--accent)', opacity: 0.85, animation: `do-line 0.5s ease-out ${0.4 + i * 0.6}s both` }} />
        ))}
      </div>
    </div>
  );
}

/** The three readers, the rows they are compared on. */
const COLUMNS = ['builtin', 'rapidocr', 'mineru'] as const;
const ROWS = ['reads', 'runs', 'size', 'keeps'] as const;

export default function DocumentsStage({ picked }: { picked: string | null }) {
  const { t } = useI18n();
  const tk = (k: string) => t(`onboarding.documentsStage.${k}` as Parameters<typeof t>[0]);

  return (
    <section data-testid="onboarding-documents-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 44px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <style>{CSS}</style>

      <header className="do-anim" style={{ animation: 'do-in 0.45s ease-out both', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent)' }}>{t('onboarding.visionStage.eyebrow')}</div>
        <h2 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <FileText size={26} style={{ color: 'var(--accent)' }} />{tk('title')}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 600 }}>{tk('tagline')}</p>
      </header>

      <div style={{ padding: '18px 20px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--border-subtle))' }}>
        <OcrMotion />
      </div>

      {/* The three side by side: what each reads, where it runs, what it costs, what it keeps. */}
      <div data-testid="documents-compare" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {COLUMNS.map(c => {
          const on = c === picked || (c === 'builtin' && picked === null);
          return (
            <div key={c} data-testid={`documents-compare-${c}`} style={{ padding: '12px 14px', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 8, background: on ? 'color-mix(in srgb, var(--accent) 12%, var(--bg-void))' : 'var(--bg-void)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`, transition: 'all 250ms ease-out' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                {tk(`${c}Name`)}
                {c === 'mineru' && <Lock size={12} style={{ color: 'var(--accent-warning-text)' }} />}
              </div>
              <span style={{ alignSelf: 'flex-start', fontSize: 10.5, fontWeight: 600, padding: '2px 9px', borderRadius: 999, color: c === 'builtin' ? 'var(--accent-success-text)' : c === 'rapidocr' ? 'var(--accent-info-text)' : 'var(--accent-warning-text)', border: '1px solid currentColor' }}>
                {tk(`${c}Badge`)}
              </span>
              {ROWS.map(r => (
                <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{tk(`row_${r}`)}</span>
                  <span style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{tk(`${c}_${r}`)}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <div style={{ padding: '12px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', fontSize: 12, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
        {tk('rule')}
      </div>

      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)' }}>
        {t('onboarding.visionStage.where', { page: t('nav.ocr') })}
      </p>
    </section>
  );
}
