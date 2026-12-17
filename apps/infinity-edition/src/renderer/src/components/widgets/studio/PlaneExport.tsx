// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneExport — the palette module that turns the board into a file.
 *
 * Three formats, no new dependency: PNG and JPEG are drawn in this window,
 * PDF is printed by the host from HTML. What leaves is what the board SHOWS —
 * rotation, mirrors and adjustments included — because a picture of a board is
 * a picture of the arrangement.
 *
 * The whole board or the selected plane: a contact sheet and a single frame are
 * the same gesture at two scales.
 */
import { useCallback, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { ExportFormat, ExportScope } from './exportReport';

export type { ExportFormat, ExportScope } from './exportReport';

export interface PlaneExportProps {
  hasBoard: boolean;
  hasSelection: boolean;
  /**
   * Does the work. It reports through the export DIALOG, not back to here:
   * a written file is an event with a place on disk, and a line of grey text
   * under a button was not enough to tell a success from a silent failure.
   */
  onExport: (input: { format: ExportFormat; scope: ExportScope; quality: number }) => Promise<void>;
}

export default function PlaneExport({ hasBoard, hasSelection, onExport }: PlaneExportProps) {
  const { t } = useI18n();
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scope, setScope] = useState<ExportScope>('board');
  const [quality, setQuality] = useState(85);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onExport({ format, scope, quality });
    } finally {
      // 🪤 In a `finally`. The button is the only thing that stops a second
      // export being started on top of the first, and a throw that left it
      // disabled would end the feature for the rest of the session.
      setBusy(false);
    }
  }, [busy, onExport, format, scope, quality]);

  const nothingToDo = scope === 'board' ? !hasBoard : !hasSelection;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="plane-export">
      <label style={rowStyle}>
        <span style={labelStyle}>{t('imageStudio.exportWhat')}</span>
        <select value={scope} onChange={e => setScope(e.target.value as ExportScope)} style={selectStyle}>
          <option value="board">{t('imageStudio.exportBoard')}</option>
          <option value="selected">{t('imageStudio.exportSelected')}</option>
        </select>
      </label>

      <label style={rowStyle}>
        <span style={labelStyle}>{t('imageStudio.exportFormat')}</span>
        <select value={format} onChange={e => setFormat(e.target.value as ExportFormat)} style={selectStyle}>
          <option value="png">PNG</option>
          <option value="jpeg">JPEG</option>
          <option value="pdf">PDF</option>
        </select>
      </label>

      {/* Only JPEG has a quality dial; offering one for PNG would be a control
          that changes nothing. */}
      {format === 'jpeg' && (
        <label style={rowStyle}>
          <span style={labelStyle}>{t('imageStudio.exportQuality')} <span style={{ color: 'var(--text-muted)' }}>{quality}%</span></span>
          <input
            type="range"
            min={40}
            max={100}
            value={quality}
            aria-label={t('imageStudio.exportQuality')}
            onChange={e => setQuality(Number(e.target.value))}
            style={{ width: '100%' }}
          />
        </label>
      )}

      <button onClick={() => void run()} disabled={busy || nothingToDo} style={{ ...btnStyle, opacity: busy || nothingToDo ? 0.45 : 1 }}>
        {busy ? <Loader2 size={12} className="mnemo-spin" /> : <Download size={12} />}
        {t('imageStudio.exportGo')}
      </button>

      {nothingToDo && (
        <span style={noteStyle}>
          {t(scope === 'board' ? 'imageStudio.exportEmptyBoard' : 'imageStudio.pickAPlane')}
        </span>
      )}
      {format === 'pdf' && <span style={noteStyle}>{t('imageStudio.exportPdfNote')}</span>}
    </div>
  );
}

const rowStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2 };

const labelStyle: React.CSSProperties = { fontSize: 10.5, color: 'var(--text-secondary)' };

const selectStyle: React.CSSProperties = {
  padding: '4px 7px', borderRadius: 7, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', cursor: 'pointer',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, alignSelf: 'flex-start',
  padding: '5px 10px', borderRadius: 7, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const noteStyle: React.CSSProperties = {
  fontSize: 9.5, color: 'var(--text-muted)', lineHeight: 1.4,
};
