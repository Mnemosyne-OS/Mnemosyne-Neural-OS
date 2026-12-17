// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreationReview — the enlarged view of a finished app, the first piece of « click, say, go on »
 * (doc 283 §12). The app is live and full size. In « point » mode its clicks are held by the page
 * (creationEnvelope.PICK_JS), the section under the pointer is outlined, and a click names that
 * section and what was touched. The person writes what to change; the sentence goes out as a phase
 * of the creation, with its own models, without a confirmation (Tony's choice, doc 283 §12).
 *
 * The queue, the merging, the microphone and the undo are the next pieces.
 *
 * @module components/creation/CreationReview
 */
import { useEffect, useRef, useState } from 'react';
import { getTargetOrigin } from '../../hooks/usePluginBridge';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { collectDesignTokens } from '../../theme/designTokens';
import { paintedThemeBase } from '../../theme/useTheme';
import { previewUrl } from './creationLiveModel';
import { elementOf, PICK_MESSAGE, readPicked, type Picked } from './creationReviewModel';

export interface CreationReviewProps {
  /** The creation's id (its folder's name). */
  slug: string;
  name: string;
  /** Sends the sentence as a phase of this creation; true once it started. */
  onSend(sentence: string): Promise<boolean>;
  /** Why the last send was refused, as the screen says it. */
  error: string | null;
  busy: boolean;
  onClose(): void;
}

type Frame = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ready'; url: string };

const pointIcon = (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 2l9.5 5.2-4.1 1.1 2.4 4.4-1.7.9-2.4-4.4L3.6 12z" fill="currentColor" /></svg>
);
const closeIcon = (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
);

export default function CreationReview({ slug, name, onSend, error, busy, onClose }: CreationReviewProps) {
  const { t, lang } = useI18n();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frame, setFrame] = useState<Frame>({ kind: 'loading' });
  const [loads, setLoads] = useState(0);
  const [pointing, setPointing] = useState(true);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [wish, setWish] = useState('');

  // The preview is written again first: an app finished before the « point » script has none.
  useEffect(() => {
    let alive = true;
    setFrame({ kind: 'loading' });
    withIpcTimeout(window.mnemo.creation.preview({ id: slug }), 'creation.preview', 30_000)
      .then((res) => {
        if (!alive) return;
        if (!res.success || !res.data) { setFrame({ kind: 'error', error: res.error ?? 'unknown' }); return; }
        setFrame({ kind: 'ready', url: previewUrl(res.data.slug, Date.now()) });
      })
      .catch((err: unknown) => {
        console.error('[CREATION] enlarged view: preview not written:', err);
        if (alive) setFrame({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, [slug]);

  // The app's theme, as the preview pane sends it (a new document forgets the last one), and the mode.
  useEffect(() => {
    const el = frameRef.current;
    if (loads === 0 || !el?.contentWindow) return;
    const origin = getTargetOrigin(el);
    const send = () => {
      el.contentWindow?.postMessage({ type: 'MNEMO_CONFIG_UPDATE', theme: paintedThemeBase(), lang, tokens: collectDesignTokens() }, origin);
    };
    send();
    el.contentWindow.postMessage({ type: PICK_MESSAGE, on: pointing }, origin);
    const observer = new MutationObserver(send);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => observer.disconnect();
  }, [loads, lang, pointing]);

  // Only this frame's page is heard.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const p = readPicked(event.data);
      if (p) setPicked(p);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Escape is the screen's own (CreationStudio): it closes this view first, then the screen.
  const send = async () => {
    const text = wish.trim();
    if (!picked || !text || busy) return;
    const ok = await onSend(t('creation.review.targeted', { section: picked.section, element: elementOf(picked), wish: text }));
    if (ok) { setWish(''); setPicked(null); }
  };

  return (
    <div className="cs-review" role="dialog" aria-modal="true" aria-label={t('creation.review.title', { name })} data-testid="creation-review">
      <header className="cs-review-top">
        <span className="cs-review-name">{name}</span>
        <button
          type="button" className={`cs-btn${pointing ? ' is-on' : ''}`} aria-pressed={pointing}
          title={t('creation.review.pickTitle')} onClick={() => setPointing((on) => !on)}
        >
          {pointIcon}<span>{t('creation.review.pick')}</span>
        </button>
        <span className="cs-top-gap" />
        <button type="button" className="cs-icon-btn" onClick={onClose} title={t('creation.review.close')} aria-label={t('creation.review.close')}>{closeIcon}</button>
      </header>
      <div className={`cs-review-body${picked ? ' has-side' : ''}`}>
        <div className="cs-review-app">
          {frame.kind === 'loading' && <p className="cs-muted cs-empty" role="status">{t('creation.review.loading')}</p>}
          {frame.kind === 'error' && <p className="cs-error" role="alert">{t('creation.review.error', { error: frame.error })}</p>}
          {frame.kind === 'ready' && (
            <iframe
              ref={frameRef} src={frame.url} title={name}
              sandbox="allow-scripts allow-same-origin" onLoad={() => setLoads((n) => n + 1)}
            />
          )}
        </div>
        {picked && (
          <aside className="cs-review-side" aria-label={t('creation.review.section', { section: picked.section })}>
            <span className="cs-chip">{t('creation.review.section', { section: picked.section })}</span>
            {picked.text && <span className="cs-muted cs-review-el" title={picked.text}>{picked.tag} · {picked.text}</span>}
            <textarea
              className="cs-prompt" value={wish} rows={4} maxLength={1000} autoFocus
              placeholder={t('creation.review.wishLabel')} aria-label={t('creation.review.wishLabel')}
              onChange={(e) => setWish(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
            />
            <div className="cs-composer-row">
              <button type="button" className="cs-btn" onClick={() => { setPicked(null); setWish(''); }}>{t('creation.review.cancel')}</button>
              <span className="cs-top-gap" />
              <button type="button" className="cs-btn is-primary" disabled={!wish.trim() || busy} onClick={() => { void send(); }}>{t('creation.review.send')}</button>
            </div>
            {error && <p className="cs-error" role="alert">{error}</p>}
          </aside>
        )}
      </div>
    </div>
  );
}
