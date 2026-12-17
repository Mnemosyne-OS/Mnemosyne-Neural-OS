// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayerOptions — contextual controls for an active background layer
 * (grid / neural / neural map / infinity / brain). Renders only the knobs
 * relevant to that layer.
 */
import { useSyncExternalStore } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { backgroundNames } from './appearance/appearanceLabels';
import { BRAIN_SHAPE_IDS, type BackgroundConfig, type InfinityVariant, type NeuralSource } from '../../../theme/useBackground';
import type { BrainQuality } from '@mnemosyne_os/avatar/brainBackdropModel';
import { describeStatus, getBrainBackdropStatus, subscribeBrainBackdropStatus } from '../../canvas/brain/brainBackdropStatus';

/** The layer ids that have options. */
export type ConfigurableLayer = 'grid' | 'neural' | 'neuralmap' | 'infinity' | 'brain';

const labelStyle: React.CSSProperties = { fontSize: '11px', color: 'var(--text-secondary)', width: '64px', flexShrink: 0 };
const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px' };

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input type="color" className="mnemo-color" value={value} onChange={e => onChange(e.target.value)} />;
}

function Slider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const pct = Math.round(((value - min) / (max - min)) * 100);
  return (
    <input
      type="range" className="mnemo-range" min={min} max={max} step={step} value={value}
      onChange={e => onChange(Number(e.target.value))}
      style={{ flex: 1, background: `linear-gradient(90deg, var(--text-secondary) ${pct}%, var(--border-subtle) ${pct}%)` }}
    />
  );
}

/**
 * What the brain backdrop is actually running: the quality control above it
 * says what was asked, this line says what the machine does with it.
 */
function BrainStatus() {
  const { t } = useI18n();
  const status = useSyncExternalStore(subscribeBrainBackdropStatus, getBrainBackdropStatus);
  const line = describeStatus(status);
  return (
    <p role="status" style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
      {t(line.key, {
        tier: line.tierKey ? t(line.tierKey) : '',
        reason: line.reasonKey ? t(line.reasonKey) : '',
        fps: line.fps ?? '',
      })}
    </p>
  );
}

interface Props {
  id: ConfigurableLayer;
  config: BackgroundConfig;
  onChange: <K extends keyof BackgroundConfig>(layer: K, partial: Partial<BackgroundConfig[K]>) => void;
  /** Brain layer only: leave the shape row out. The Avatar Studio sets the
   *  figure from the avatar's own face, so a second shape control there would
   *  fight the first (2026-10-27). */
  hideShape?: boolean;
}

export function BackgroundLayerOptions({ id, config, onChange, hideShape = false }: Props) {
  const { t } = useI18n();

  return (
    <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '9px' }}>
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
        {backgroundNames(t)[id].name}
      </div>

      {/* The brain's colours are the engines' own (CSS tokens): no picker. */}
      {id !== 'brain' && (
        <div style={rowStyle}>
          <span style={labelStyle}>{t('appearance.opt_color')}</span>
          <ColorInput value={config[id].color} onChange={c => onChange(id, { color: c })} />
        </div>
      )}

      {id === 'grid' && (
        <div style={rowStyle}>
          <span style={labelStyle}>{t('appearance.opt_cell')}</span>
          <Slider value={config.grid.cell} min={24} max={80} step={2} onChange={v => onChange('grid', { cell: v })} />
        </div>
      )}

      {id === 'neural' && (
        <>
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_source')}</span>
            <div style={{ display: 'flex', gap: '5px' }}>
              {(['decorative', 'graph'] as NeuralSource[]).map(s => {
                const on = config.neural.source === s;
                return (
                  <button
                    key={s}
                    onClick={() => onChange('neural', { source: s })}
                    style={{
                      padding: '3px 9px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px',
                      background: on ? 'var(--nav-btn-active)' : 'transparent',
                      border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {t(`appearance.src_${s}` as Parameters<typeof t>[0])}
                  </button>
                );
              })}
            </div>
          </div>
          {/* Speed & density only shape the decorative constellation; the real
              data graph carries its own layout controls inside the widget. */}
          {config.neural.source === 'decorative' && (
            <>
              <div style={rowStyle}>
                <span style={labelStyle}>{t('appearance.opt_speed')}</span>
                <Slider value={config.neural.speed} min={0.2} max={3} step={0.1} onChange={v => onChange('neural', { speed: v })} />
              </div>
              <div style={rowStyle}>
                <span style={labelStyle}>{t('appearance.opt_density')}</span>
                <Slider value={config.neural.density} min={12} max={90} step={1} onChange={v => onChange('neural', { density: v })} />
              </div>
            </>
          )}
        </>
      )}

      {id === 'neuralmap' && (
        <>
          {/* Intensity dims the whole layer; 0 turns it off (no canvas runs). */}
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_opacity')}</span>
            <Slider value={config.neuralmap.opacity} min={0} max={100} step={1} onChange={v => onChange('neuralmap', { opacity: v })} />
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_speed')}</span>
            <Slider value={config.neuralmap.speed} min={0.2} max={3} step={0.1} onChange={v => onChange('neuralmap', { speed: v })} />
          </div>
        </>
      )}

      {id === 'infinity' && (
        <>
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_speed')}</span>
            <Slider value={config.infinity.speed} min={0.3} max={3} step={0.1} onChange={v => onChange('infinity', { speed: v })} />
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_variant')}</span>
            <div style={{ display: 'flex', gap: '5px' }}>
              {(['trail', 'pulse', 'solid'] as InfinityVariant[]).map(v => {
                const on = config.infinity.variant === v;
                return (
                  <button
                    key={v}
                    onClick={() => onChange('infinity', { variant: v })}
                    style={{
                      padding: '3px 9px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px',
                      background: on ? 'var(--nav-btn-active)' : 'transparent',
                      border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {t(`appearance.var_${v}` as Parameters<typeof t>[0])}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {id === 'brain' && (
        <>
          {/* Intensity is the effects' light (lit regions, flashes, comets); the points stay whole. */}
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_opacity')}</span>
            <Slider value={config.brain.opacity} min={0} max={100} step={1} onChange={v => onChange('brain', { opacity: v })} />
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.opt_speed')}</span>
            <Slider value={config.brain.speed} min={0.2} max={3} step={0.1} onChange={v => onChange('brain', { speed: v })} />
          </div>
          {!hideShape && <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.brain.shape')}</span>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {BRAIN_SHAPE_IDS.map(s => {
                const on = config.brain.shape === s;
                return (
                  <button
                    key={s}
                    onClick={() => onChange('brain', { shape: s })}
                    aria-pressed={on}
                    style={{
                      padding: '3px 9px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px',
                      background: on ? 'var(--nav-btn-active)' : 'transparent',
                      border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {t(`appearance.brain.shape_${s}`)}
                  </button>
                );
              })}
            </div>
          </div>}
          <div style={rowStyle}>
            <span style={labelStyle}>{t('appearance.brain.quality')}</span>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {(['auto', 'full', 'lite'] as BrainQuality[]).map(q => {
                const on = config.brain.quality === q;
                return (
                  <button
                    key={q}
                    onClick={() => onChange('brain', { quality: q })}
                    style={{
                      padding: '3px 9px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px',
                      background: on ? 'var(--nav-btn-active)' : 'transparent',
                      border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {t(`appearance.brain.quality_${q}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <BrainStatus />
        </>
      )}
    </div>
  );
}
