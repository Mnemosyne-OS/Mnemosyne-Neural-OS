// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneInfo — everything about one plane, out of the way of the picture.
 *
 * The prompt used to sit on the plane and cover it. It belongs here, in full,
 * next to what the machine reported (which model, where it drew, when) and to
 * what the human thinks (a rating, a remark, the vault it was promoted to).
 *
 * The two kinds of fact never blur: the model, the device and the route are
 * measured and read-only; the stars and the remark are the human's and nothing
 * writes them but a person.
 */
import { useEffect, useState } from 'react';
import {
  X, Star, Copy, Check, Save, RotateCcw, RotateCw, FlipHorizontal, FlipVertical, Undo2, Stamp,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { copyToClipboard } from '../../../utils/clipboard';
import { hasLayout } from './studioImageOps';
import { normaliseAngle, type Artboard } from './studioBoardStore';

export interface PlaneInfoProps {
  board: Artboard;
  vaults: Array<{ workspaceId: string; name: string }>;
  onStars: (stars: number) => void;
  /** Turns or mirrors the PLANE. The file on disk is never touched. */
  onTransform: (next: Partial<Pick<Artboard, 'rot' | 'flipX' | 'flipY'>>) => void;
  onRemark: (remark: string) => void;
  onSave: (workspaceId: string) => void;
  /**
   * Ends the layout promise for this one picture: writes a NEW file with the
   * turn, the mirrors and the adjustments in its pixels.
   *
   * Optional, and the row is absent without it: a button that cannot bake is
   * worse than no button, because it reads as a feature that broke.
   */
  onBake?: () => void;
  /** A bake in flight. The board is busy for everything else too. */
  baking?: boolean;
  onClose: () => void;
  /** Rendered inside the palette: no frame and no title of its own. */
  embedded?: boolean;
}

export default function PlaneInfo({
  board, vaults, onStars, onTransform, onRemark, onSave, onBake, baking = false,
  onClose, embedded = false,
}: PlaneInfoProps) {
  const { t } = useI18n();
  const [remark, setRemark] = useState(board.remark);
  const [copied, setCopied] = useState(false);

  // Following the plane the panel is open on: picking another one must not
  // leave the previous plane's words in the box.
  useEffect(() => { setRemark(board.remark); }, [board.id, board.remark]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  /**
   * 🪤 NOT `navigator.clipboard` on its own: it rejects whenever this window
   * lacks focus, so the button did nothing and said nothing (field
   * 2026-08-28). The house helper tries the host's own clipboard first, and
   * only claims "Copied" when something really landed there.
   */
  const copyPrompt = (): void => {
    void copyToClipboard(board.prompt).then(ok => {
      if (ok) setCopied(true);
      else console.warn('[STUDIO] the prompt did not reach the clipboard');
    });
  };

  return (
    <div style={embedded ? sectionBodyStyle : panelStyle} data-testid="plane-info">
      {/* Inside the palette the header belongs to the palette: two titles and
          two close buttons for one thing is a panel arguing with its frame. */}
      {!embedded && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={titleStyle}>{t('imageStudio.info')}</span>
          <button onClick={onClose} aria-label={t('imageStudio.close')} style={iconBtnStyle}>
            <X size={13} />
          </button>
        </div>
      )}

      {/* The words that produced it, in full and copiable — the reason this
          panel exists is that they did not fit on the plane. */}
      <div style={sectionStyle}>{t('imageStudio.thePrompt')}</div>
      <div style={promptStyle}>{board.prompt}</div>
      <button onClick={copyPrompt} style={btnStyle}>
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {t(copied ? 'imageStudio.copied' : 'imageStudio.copyPrompt')}
      </button>

      {/* How the plane sits. Said plainly: this turns the PLANE, and the file
          that gets saved is the picture that was made. */}
      <div style={sectionStyle}>{t('imageStudio.transform')}</div>
      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
        <button onClick={() => onTransform({ rot: normaliseAngle(board.rot - 90) })} title={t('imageStudio.rotateLeft')} aria-label={t('imageStudio.rotateLeft')} style={iconBtnStyle}>
          <RotateCcw size={14} />
        </button>
        <button onClick={() => onTransform({ rot: normaliseAngle(board.rot + 90) })} title={t('imageStudio.rotateRight')} aria-label={t('imageStudio.rotateRight')} style={iconBtnStyle}>
          <RotateCw size={14} />
        </button>
        <button
          onClick={() => onTransform({ flipX: !board.flipX })}
          title={t('imageStudio.flipH')} aria-label={t('imageStudio.flipH')}
          style={{ ...iconBtnStyle, color: board.flipX ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)' }}
        >
          <FlipHorizontal size={14} />
        </button>
        <button
          onClick={() => onTransform({ flipY: !board.flipY })}
          title={t('imageStudio.flipV')} aria-label={t('imageStudio.flipV')}
          style={{ ...iconBtnStyle, color: board.flipY ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)' }}
        >
          <FlipVertical size={14} />
        </button>
        {(board.rot !== 0 || board.flipX || board.flipY) && (
          <button
            onClick={() => onTransform({ rot: 0, flipX: false, flipY: false })}
            title={t('imageStudio.straighten')} aria-label={t('imageStudio.straighten')}
            style={iconBtnStyle}
          >
            <Undo2 size={14} />
          </button>
        )}
        {board.rot !== 0 && (
          <span style={{ alignSelf: 'center', fontSize: 10.5, color: 'var(--text-muted)' }}>{board.rot}°</span>
        )}
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
        {t('imageStudio.transformIsLayout')}
      </div>
      {/* The way out of that promise, offered only when there is something to
          bake — and it makes a NEW picture, which is why it says so. */}
      {onBake && hasLayout(board) && board.path && (
        <button
          onClick={onBake}
          disabled={baking}
          title={t('imageStudio.bakeHint')}
          style={{ ...btnStyle, opacity: baking ? 0.5 : 1 }}
        >
          <Stamp size={12} /> {t('imageStudio.bakeToFile')}
        </button>
      )}

      {/* The human's judgement. Nothing writes these but a person. */}
      <div style={sectionStyle}>{t('imageStudio.yourRating')}</div>
      <div style={{ display: 'flex', gap: 2 }} role="radiogroup" aria-label={t('imageStudio.yourRating')}>
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            onClick={() => onStars(board.stars === n ? 0 : n)}
            role="radio"
            aria-checked={board.stars === n}
            aria-label={`${n}`}
            title={`${n}`}
            style={{ ...iconBtnStyle, color: n <= board.stars ? 'var(--accent-warning-text, #e0a030)' : 'var(--text-muted)' }}
          >
            <Star size={15} fill={n <= board.stars ? 'currentColor' : 'none'} strokeWidth={1.6} />
          </button>
        ))}
      </div>

      <div style={sectionStyle}>{t('imageStudio.yourRemark')}</div>
      <textarea
        value={remark}
        onChange={e => setRemark(e.target.value)}
        // Committed on blur rather than on every keystroke: the board is
        // written to storage whenever it changes, and a save per letter would
        // rewrite the whole board forty times a sentence.
        onBlur={() => { if (remark !== board.remark) onRemark(remark); }}
        placeholder={t('imageStudio.remarkPlaceholder')}
        rows={3}
        style={textareaStyle}
      />

      {/* What the machine reported. Measured, never editable. */}
      <div style={sectionStyle}>{t('imageStudio.whatItTook')}</div>
      <dl style={factsStyle}>
        <Fact label={t('imageStudio.route')} value={board.route} />
        <Fact label={t('imageStudio.model')} value={board.model || '—'} />
        {board.device && <Fact label={t('imageStudio.device')} value={board.device} />}
        {/* The provider's own bill, where one exists. OpenRouter is the only
            route that reports it, so there a missing bill is a dash; on every
            other route the question is not asked at all. */}
        {(board.costUsd != null || (board.route === 'openrouter' && board.status === 'ready')) && (
          <Fact label={t('imageStudio.cost')} value={board.costUsd != null ? usd(board.costUsd) : '—'} />
        )}
        <Fact label={t('imageStudio.aspect')} value={board.aspect || t('imageStudio.aspectAuto')} />
        {/* Only when there was one: a permanent "Brand kit: —" would make its
            absence look like a setting nobody filled in. */}
        {board.kit && <Fact label={t('imageStudio.kit.title')} value={board.kit} />}
        {/* Only when there is one: on an ordinary plane the prompt above IS
            what was sent, and a second identical block would read as a
            distinction that exists. */}
        {board.sentPrompt && <Fact label={t('imageStudio.compose.sent')} value={board.sentPrompt} />}
        <Fact label={t('imageStudio.madeAt')} value={new Date(board.at).toLocaleString()} />
      </dl>

      {/* Where it was promoted, or the choice to promote it now. */}
      <div style={sectionStyle}>{t('imageStudio.saveTo')}</div>
      {board.savedTo ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--accent-success-text)' }}>
          <Save size={11} /> {t('imageStudio.kept')}
        </div>
      ) : (
        <select
          value=""
          onChange={e => { if (e.target.value) onSave(e.target.value); }}
          disabled={vaults.length === 0 || !board.path}
          aria-label={t('imageStudio.saveTo')}
          style={selectStyle}
        >
          <option value="">{vaults.length === 0 ? t('imageStudio.noVault') : t('imageStudio.saveTo')}</option>
          {vaults.map(v => <option key={v.workspaceId} value={v.workspaceId}>{v.name}</option>)}
        </select>
      )}
    </div>
  );
}

/** A reported bill, to the tenth of a cent: image prices live around 0.04 $. */
function usd(amount: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4,
  }).format(amount);
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt style={{ color: 'var(--text-muted)' }}>{label}</dt>
      <dd style={{ margin: 0, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{value}</dd>
    </>
  );
}

/** As a section: the body only, sized by whatever holds it. */
const sectionBodyStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 5,
};

const panelStyle: React.CSSProperties = {
  position: 'absolute', top: 0, right: 0, bottom: 0, width: 250, zIndex: 40,
  display: 'flex', flexDirection: 'column', gap: 5, overflowY: 'auto',
  padding: 12, boxSizing: 'border-box',
  background: 'var(--bg-panel)', borderLeft: '1px solid var(--border-subtle)',
};

const titleStyle: React.CSSProperties = {
  flex: 1, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--text-secondary)',
};

const sectionStyle: React.CSSProperties = {
  marginTop: 8, fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase',
  color: 'var(--text-muted)',
};

const promptStyle: React.CSSProperties = {
  fontSize: 11.5, lineHeight: 1.45, color: 'var(--text-primary)',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  borderRadius: 8, padding: '8px 10px', maxHeight: 160, overflowY: 'auto',
  overflowWrap: 'anywhere',
};

const textareaStyle: React.CSSProperties = {
  resize: 'vertical', padding: '7px 9px', borderRadius: 8, fontSize: 11.5,
  fontFamily: 'inherit', lineHeight: 1.4,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', outline: 'none',
};

const factsStyle: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 8px',
  margin: 0, fontSize: 10.5,
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11, alignSelf: 'flex-start',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const iconBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', padding: 3, borderRadius: 6,
  cursor: 'pointer', background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

const selectStyle: React.CSSProperties = {
  padding: '5px 8px', borderRadius: 7, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', cursor: 'pointer',
};
