// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailHtmlView — one HTML mail, SHOWN as HTML (doc 157), inside the Mail
 * reader. Lazy: it carries DOMPurify, which the board's first paint must not.
 *
 * - The mail is sanitized and emptied of network addresses (mailHtml) and drawn
 *   in a frame with `sandbox=""`: no script, no same-origin, no navigation of
 *   the window; a CSP that allows `data:` images only. Opening a mail makes NO
 *   request to anybody but the person's own IMAP server (its `cid:` images).
 * - Remote images are BLOCKED. « Afficher les images » is a gesture on THIS
 *   mail: main fetches them (mail:images, 8 per call) and they come back as
 *   data URLs. « Toujours pour cet expéditeur » is a tick the person makes,
 *   stored in this browser, with « retirer » shown wherever it applies.
 * - Links are inert in the frame (their real address is their tooltip, and a
 *   number); the list under the frame shows each real address and opens it on
 *   a click (the reader's openHref → linkOpen → openExternal).
 *
 * 🚨 Nothing here passes the mail to a model, the orb or an agent.
 *
 * @module widgets/mail/MailHtmlView
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, ImageOff, Loader2, ShieldCheck, X } from 'lucide-react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { mailErrorText } from '../../mail/mailErrors';
import { glassBtn } from '../../ui/planDialogStyles';
import { MAIL_IPC_MS } from './useMailbox';
import { buildMailFrame } from './mailHtml';
import { isTrusted, setTrusted } from './mailImageTrust';
import type { MailInlineImage, MailRole } from './mailboxModel';

/** Remote images per call: main's own cap (mail/mailImages REMOTE_IMAGES_PER_CALL). */
export const REMOTE_CHUNK = 8;

interface Props {
  html: string;
  role: MailRole;
  uidValidity: string;
  uid: number;
  /** The images the structure lists with a Content-ID. */
  inline: MailInlineImage[];
  /** The sender's address: the key of « toujours pour cet expéditeur ». */
  sender: string | null;
  onOpenLink: (href: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

type Remote = { k: 'idle' } | { k: 'loading'; done: number; total: number } | { k: 'done'; failed: number };

/** The HTML view of one mail. */
export default function MailHtmlView({ html, role, uidValidity, uid, inline, sender, onOpenLink, t }: Props) {
  const [images, setImages] = useState<Record<string, string>>({});
  const [remote, setRemote] = useState<Remote>({ k: 'idle' });
  const [inlineNote, setInlineNote] = useState<string | null>(null);
  const [trusted, setTrustedState] = useState(() => isTrusted(sender));
  const [always, setAlways] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // What the HTML points at, read once from the bare build (no image).
  const bare = useMemo(() => buildMailFrame(html), [html]);
  const frame = useMemo(() => buildMailFrame(html, images), [html, images]);

  // The cid: images, from the person's own IMAP server: never the sender's.
  useEffect(function readInlineImages() {
    const listed = new Set(inline.map((i) => i.cid));
    const cids = bare.cids.filter((c) => listed.has(c));
    if (cids.length === 0) return;
    withDeadlineCode(window.mnemo.mail.images({ kind: 'inline', role, uidValidity, uid, cids }), 'TIMEOUT', MAIL_IPC_MS).then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { setInlineNote(t('mailbox.html.inlineFailed', { reason: mailErrorText(res?.error ?? 'MAIL_FAILED', t) })); return; }
      const got = res.data.images;
      setImages((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(got).map(([cid, url]) => [`cid:${cid}`, url])) }));
      if (res.data.failed > 0) setInlineNote(t('mailbox.html.inlineSkipped', { count: res.data.failed }));
    }).catch((err) => {
      if (alive.current) setInlineNote(t('mailbox.html.inlineFailed', { reason: mailErrorText(err instanceof Error ? err.message : 'MAIL_FAILED', t) }));
    });
  }, [bare, inline, role, uidValidity, uid, t]);

  /** « Afficher les images »: the remote images, through main, in chunks. */
  const loadRemote = async () => {
    const urls = bare.remote;
    if (urls.length === 0 || remote.k === 'loading') return;
    setRemote({ k: 'loading', done: 0, total: urls.length });
    let failed = 0;
    for (let i = 0; i < urls.length; i += REMOTE_CHUNK) {
      const chunk = urls.slice(i, i + REMOTE_CHUNK);
      try {
        const res = await withDeadlineCode(window.mnemo.mail.images({ kind: 'remote', urls: chunk }), 'TIMEOUT', MAIL_IPC_MS);
        if (!alive.current) return;
        if (!res?.success || !res.data) failed += chunk.length;
        else {
          failed += res.data.failed;
          const got = res.data.images;
          setImages((prev) => ({ ...prev, ...got }));
        }
      } catch (err) {
        console.warn('[Mail] remote images not served:', err instanceof Error ? err.message : err);
        if (!alive.current) return;
        failed += chunk.length;
      }
      setRemote({ k: 'loading', done: Math.min(urls.length, i + chunk.length), total: urls.length });
    }
    if (alive.current) setRemote({ k: 'done', failed });
  };

  // A sender the person chose to trust: their images come with the mail (that choice, never a default).
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (!trusted || autoLoaded.current || bare.remote.length === 0) return;
    autoLoaded.current = true;
    void loadRemote();
    // loadRemote reads the current state; this runs once per mail.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trusted, bare]);

  const showImages = () => {
    if (always && sender && setTrusted(sender, true)) setTrustedState(true);
    void loadRemote();
  };
  const untrust = () => {
    if (sender && setTrusted(sender, false)) setTrustedState(false);
  };

  const muted = { fontSize: 11, color: 'var(--text-muted)' } as const;
  const hasRemote = bare.remote.length > 0;

  return (
    <div data-testid="mail-html" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {hasRemote && remote.k === 'idle' && !trusted && (
        <div data-testid="mail-images-blocked" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
          <ImageOff size={13} style={{ color: 'var(--text-muted)' }} />
          <span style={{ flex: 1, minWidth: 120 }}>{t('mailbox.html.blocked', { count: bare.remote.length })}</span>
          {sender && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, ...muted }}>
              <input type="checkbox" data-testid="mail-images-always" checked={always} onChange={(e) => setAlways(e.target.checked)} />
              {t('mailbox.html.always')}
            </label>
          )}
          <button type="button" data-testid="mail-images-show" onClick={showImages} style={{ ...glassBtn, padding: '3px 9px', fontSize: 11 }}>
            <Image size={12} /> {t('mailbox.html.show')}
          </button>
        </div>
      )}
      {remote.k === 'loading' && (
        <span data-testid="mail-images-loading" style={muted}><Loader2 size={11} className="mnemo-spin" /> {t('mailbox.html.loading', { done: remote.done, total: remote.total })}</span>
      )}
      {remote.k === 'done' && remote.failed > 0 && (
        <span data-testid="mail-images-failed" role="status" style={muted}>{t('mailbox.html.someFailed', { count: remote.failed })}</span>
      )}
      {trusted && sender && hasRemote && (
        <span data-testid="mail-images-trusted" style={{ display: 'flex', alignItems: 'center', gap: 6, ...muted }}>
          <ShieldCheck size={12} /> {t('mailbox.html.trusted', { who: sender })}
          <button type="button" data-testid="mail-images-untrust" onClick={untrust} style={{ ...glassBtn, padding: '2px 7px', fontSize: 10.5 }}>
            <X size={10} /> {t('mailbox.html.untrust')}
          </button>
        </span>
      )}
      {inlineNote && <span data-testid="mail-inline-note" role="status" style={muted}>{inlineNote}</span>}

      {/* The frame: no script, no same-origin, nothing from the network. Its height is the
          wrapper's (an opaque frame cannot be measured from here), resizable by its corner. */}
      <div style={{ height: 440, minHeight: 200, resize: 'vertical', overflow: 'hidden', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
        <iframe
          data-testid="mail-html-frame"
          title={t('mailbox.html.frameTitle')}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={frame.srcDoc}
          style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
        />
      </div>

      {frame.links.length > 0 && (
        <div data-testid="mail-links" style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: 8, borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
          <span style={muted}>{t('mailbox.html.links', { count: frame.links.length })}</span>
          {frame.links.map((l) => (
            <button key={l.n} type="button" data-testid="mail-html-link" title={t('mailbox.openLink', { url: l.href })} onClick={() => onOpenLink(l.href)}
              style={{ all: 'unset', cursor: 'pointer', display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 6, fontSize: 11.5 }}>
              <span style={muted}>[{l.n}]</span>
              <span style={{ minWidth: 0 }}>
                {l.label && l.label !== l.href && <span style={{ color: 'var(--text-secondary)' }}>{l.label} · </span>}
                <span style={{ color: 'var(--accent)', textDecoration: 'underline', wordBreak: 'break-all' }}>{l.href}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
