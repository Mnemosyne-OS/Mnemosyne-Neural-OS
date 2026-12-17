// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ComposePreview — the prompt Mnemosyne wrote, before it costs anything.
 *
 * 🚨 An image is billed and is built from this text. A person who never read it
 * cannot be said to have asked for what came back, so the paragraph is shown,
 * editable, and nothing leaves until it is confirmed.
 *
 * 🚨 It also says how many memory excerpts actually fed the writing. Zero and
 * five produce the same confident paragraph, and only one of the two is
 * grounded in anything: a count of zero is stated rather than hidden, because
 * "written from your memory" would then be a claim about nothing.
 *
 * 🪤 The WAIT lives here too, in the same box, and that is the point. Pressing
 * send used to spin a 13px icon and change nothing else for several seconds:
 * the person typed, nothing happened, and they went looking for the picture
 * (field 2026-08-29, Tony: "je cherchais la photo"). A step that takes time has
 * to announce itself where its answer will appear, not somewhere else.
 */
import { Loader2, Send, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

export interface ComposeDraft {
  /** What the human typed. Kept: it is what the plane will be labelled with. */
  words: string;
  /** What Mnemosyne wrote, as edited on screen. */
  text: string;
  /** How many memory excerpts reached the writing. */
  sourceCount: number;
  /** The vault they came from, named. */
  vaultName: string;
  /**
   * `improve`: written from the words alone, no memory read (doc 92 §24).
   * Absent = from the charter vault.
   */
  mode?: 'charter' | 'improve';
}

export default function ComposePreview({
  draft, pending, busy, onText, onSend, onCancel, pendingLabel,
}: {
  /** What the wait says; the charter's wording when absent. */
  pendingLabel?: string;
  /** What was written, or null while it is being written. */
  draft: ComposeDraft | null;
  /** True while Mnemosyne is still reading and rewriting. */
  pending: boolean;
  /** True while the image itself is being drawn. */
  busy: boolean;
  onText: (next: string) => void;
  onSend: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();

  // The wait, in the box the answer will fill. Accented on purpose: this is
  // the one moment where nothing else on screen changes.
  if (pending) {
    return (
      <div data-testid="compose-waiting" style={{ ...wrapStyle, border: '1px solid var(--accent-violet, #7c4dff)' }}>
        <div style={headStyle}>
          <span style={titleStyle}>{t('imageStudio.compose.title')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '10px 2px' }}>
          <Loader2 size={14} className="mnemo-spin" />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {pendingLabel ?? t('imageStudio.compose.writing')}
          </span>
        </div>
      </div>
    );
  }
  if (!draft) return null;

  return (
    <div data-testid="compose-preview" style={wrapStyle}>
      <div style={headStyle}>
        <span style={titleStyle}>{t('imageStudio.compose.title')}</span>
        <span style={sourceStyle}>
          {draft.mode === 'improve'
            ? t('imageStudio.compose.improved')
            : draft.sourceCount > 0
            ? t('imageStudio.compose.fromMemory')
              .replace('{n}', String(draft.sourceCount))
              .replace('{v}', draft.vaultName)
            // 🚨 Not silence: "written from your memory" with nothing behind it
            // is a claim about a corpus nobody read.
            : t('imageStudio.compose.noMemory').replace('{v}', draft.vaultName)}
        </span>
      </div>

      <textarea
        value={draft.text}
        onChange={e => onText(e.target.value)}
        aria-label={t('imageStudio.compose.title')}
        rows={5}
        style={textStyle}
      />

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <span style={askedStyle} title={draft.words}>{draft.words}</span>
        <button onClick={onCancel} style={btnStyle} aria-label={t('common.cancel')}>
          <X size={12} /> {t('common.cancel')}
        </button>
        <button
          onClick={onSend}
          disabled={busy || draft.text.trim().length === 0}
          aria-label={t('imageStudio.compose.send')}
          style={{ ...btnStyle, opacity: busy || !draft.text.trim() ? 0.45 : 1 }}
        >
          {busy ? <Loader2 size={12} className="mnemo-spin" /> : <Send size={12} />}
          {t('imageStudio.compose.send')}
        </button>
      </div>
    </div>
  );
}

const wrapStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0,
  padding: '7px 8px', borderRadius: 8,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

const headStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'baseline', gap: 8,
};

const titleStyle: React.CSSProperties = {
  fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
  color: 'var(--text-secondary)',
};

const sourceStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, fontSize: 10, color: 'var(--text-muted)',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

const textStyle: React.CSSProperties = {
  resize: 'vertical', padding: '7px 9px', borderRadius: 7, fontSize: 12,
  fontFamily: 'inherit', lineHeight: 1.45,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', outline: 'none',
};

/** What was actually asked, kept in sight: the paragraph above is long, and it
 *  is easy to lose track of the one sentence it came from. */
const askedStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, fontSize: 10.5, color: 'var(--text-muted)',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11, flexShrink: 0,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
