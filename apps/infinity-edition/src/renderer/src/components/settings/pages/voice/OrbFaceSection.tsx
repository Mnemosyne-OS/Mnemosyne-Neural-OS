// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbFaceSection — the compact orb-face entry in Voice settings: a live thumbnail
 * of the current face + its model name, and a "Customize" button that opens the
 * OrbFaceStudio popup (kept separate so the model gallery can grow / gain MnemoHub
 * imports without bloating this tab).
 */
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useOrbFace, matchPreset } from '../../../shell/voice/orbFaceConfig';
import { OrbFace } from '../../../shell/voice/OrbFace';
import { OrbSkin } from '../../../shell/voice/OrbSkin';
import { OrbFaceStudio } from './OrbFaceStudio';

export function OrbFaceSection({ t }: { t: (key: string) => string }) {
  const { face } = useOrbFace();
  const [studioOpen, setStudioOpen] = useState(false);
  const preset = matchPreset(face);
  const presetName = t(`voice.facePreset.${preset}`) || preset;

  return (
    <div>
      <button
        onClick={() => setStudioOpen(true)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px',
          borderRadius: 10, cursor: 'pointer', textAlign: 'left',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}
      >
        <span style={{ flexShrink: 0, width: 46, height: 46, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 18px color-mix(in srgb, var(--accent-violet, #7c4dff) 28%, transparent)' }}>
          {face.skin !== 'face'
            ? <OrbSkin skin={face.skin} size={44} phase="idle" color="#8b7bff" still />
            : <OrbFace size={44} phase="idle" color="#8b7bff" listening={false} error={false} mood="neutral" config={face} />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13, color: 'var(--text-primary)' }}>{t('voice.faceCustomize')}</span>
          <span style={{ display: 'block', fontSize: 10, color: 'var(--text-muted)', marginTop: 2, textTransform: 'capitalize' }}>{presetName}</span>
        </span>
        <span style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, fontSize: 12, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}>
          <Sparkles size={13} /> {t('voice.faceCustomizeBtn')}
        </span>
      </button>

      <OrbFaceStudio open={studioOpen} onClose={() => setStudioOpen(false)} t={t} />
    </div>
  );
}
