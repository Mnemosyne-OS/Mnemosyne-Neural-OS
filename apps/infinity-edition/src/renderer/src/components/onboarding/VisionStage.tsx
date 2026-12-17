// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VisionStage — on the stage of « La vision », in the brain's place (Tony,
 * 30/10): what image understanding does, shown while the person chooses. A
 * search typed in words, the picture that matches lit; its facts as chips, a
 * few lines, and where it lives in Settings afterwards. On a loop; still
 * under prefers-reduced-motion. (Documents and gestures have their own
 * stages: DocumentsStage, GesturesStage.)
 *
 * Facts from the engine's own settings page (Images), never more than it does.
 *
 * @module components/onboarding/VisionStage
 */
import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

const LOOP_MS = 6000;

const CSS = `
@keyframes vi-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes vi-type { from { width: 0; } to { width: 100%; } }
@keyframes vi-hit { 0%, 60% { box-shadow: none; transform: none; } 75%, 100% { box-shadow: 0 0 0 2px var(--accent), 0 0 18px color-mix(in srgb, var(--accent) 45%, transparent); transform: scale(1.04); } }
@keyframes vi-fade { 0%, 60% { opacity: 1; } 75%, 100% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .vi-anim { animation: none !important; } }
`;

type Tone = 'neutral' | 'green' | 'blue' | 'amber';
const TONES: Record<Tone, string> = {
  neutral: 'var(--text-secondary)',
  green: 'var(--accent-success-text)',
  blue: 'var(--accent-info-text)',
  amber: 'var(--accent-warning-text)',
};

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

/** A search in words, the picture it describes lit among the others. */
function ImagesMotion() {
  const { t } = useI18n();
  const loop = useLoop();
  const tiles = ['--accent-info-text', '--accent-warning-text', '--accent-success-text', '--accent-violet', '--accent', '--text-muted'];
  return (
    <div key={loop} data-testid="vision-motion-images" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...panel, height: 32, display: 'flex', alignItems: 'center', padding: '0 12px', fontSize: 12, color: 'var(--text-primary)' }}>
        <span className="vi-anim" style={{ display: 'inline-block', overflow: 'hidden', whiteSpace: 'nowrap', animation: 'vi-type 1.6s steps(26) 0.3s both' }}>{t('onboarding.visionStage.imagesQuery')}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {tiles.map((c, i) => (
          <span
            key={c}
            className="vi-anim"
            style={{
              height: 54, borderRadius: 8,
              background: `linear-gradient(150deg, color-mix(in srgb, var(${c}) 55%, var(--bg-void)), color-mix(in srgb, var(${c}) 15%, var(--bg-void)))`,
              animation: i === 1 ? `vi-hit ${LOOP_MS / 1000}s ease-out both` : `vi-fade ${LOOP_MS / 1000}s ease-out both`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

const PILLS: { key: string; tone: Tone }[] = [{ key: 'pillLocal', tone: 'green' }, { key: 'pillImagesSize', tone: 'neutral' }, { key: 'pillAuto', tone: 'blue' }];
const CAPS = ['imagesCap1', 'imagesCap2', 'imagesCap3'];

export default function VisionStage({ picked }: { picked: boolean }) {
  const { t } = useI18n();
  const tk = (k: string) => t(`onboarding.visionStage.${k}` as Parameters<typeof t>[0]);

  return (
    <section data-testid="onboarding-vision-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 44px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <style>{CSS}</style>

      <header className="vi-anim" style={{ animation: 'vi-in 0.45s ease-out both', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent)' }}>{tk('eyebrow')}</div>
        <h2 data-testid="vision-stage-name" style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <ImageIcon size={26} style={{ color: 'var(--accent)' }} />{tk('imagesName')}
          {picked && <Check size={20} style={{ color: 'var(--accent-success-text)' }} />}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 560 }}>{tk('imagesTagline')}</p>
        <div data-testid="vision-stage-pills" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {PILLS.map(p => (
            <span key={p.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 999, color: TONES[p.tone], border: `1px solid color-mix(in srgb, ${TONES[p.tone]} 40%, transparent)`, background: `color-mix(in srgb, ${TONES[p.tone]} 10%, transparent)` }}>
              <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: TONES[p.tone] }} />{tk(p.key)}
            </span>
          ))}
        </div>
      </header>

      {/* What it does, in motion. */}
      <div className="vi-anim" style={{ animation: 'vi-in 0.45s ease-out 0.1s both', padding: '20px 22px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--border-subtle))' }}>
        <ImagesMotion />
      </div>

      {/* What it does, in words. */}
      <div data-testid="vision-stage-caps" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {CAPS.map(k => (
          <div key={k} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <Check size={14} style={{ color: 'var(--accent-success-text)', flexShrink: 0, marginTop: 3 }} />{tk(k)}
          </div>
        ))}
      </div>

      <p data-testid="vision-stage-where" style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)' }}>
        {t('onboarding.visionStage.where', { page: t('nav.theia') })}
      </p>
    </section>
  );
}
