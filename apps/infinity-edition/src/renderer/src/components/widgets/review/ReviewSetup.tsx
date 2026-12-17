// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewSetup — the review panel's second view (doc 196 §3, §7): the review
 * bot (BotFather token, pairing code), the Cloudinary keys and the Buffer key.
 *
 * 🚨 A key typed here goes to main and never comes back: the screen only says
 * that it is there (and the cloud name, which is in every Cloudinary URL).
 *
 * @module widgets/review/ReviewSetup
 */
import { useEffect, useState } from 'react';
import { withDeadline } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;
type Bot = { present: boolean; botName: string | null; paired: boolean; chatName: string | null; pairCode: string | null };
type Keys = { cloudinary: { present: boolean; cloudName: string | null }; buffer: { present: boolean } };
/** Refusals that have their own sentence; anything else is shown with its code. */
const SAY = new Set(['BAD_TOKEN', 'TOKEN_REFUSED', 'NETWORK', 'SEAL_REFUSED', 'BAD_KEYS', 'BAD_CLOUD_NAME', 'KEYS_REFUSED']);

/** The Setup view: review bot, Cloudinary, Buffer. */
export function ReviewSetup({ t }: { t: T }) {
  const [bot, setBot] = useState<Bot | null>(null);
  const [keys, setKeys] = useState<Keys | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The service's own reason for a refusal (Cloudinary's "Invalid cloud_name …"). */
  const [detail, setDetail] = useState('');
  const [token, setToken] = useState('');
  const [cloud, setCloud] = useState({ cloudName: '', apiKey: '', apiSecret: '' });
  const [buffer, setBuffer] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const [b, k] = await withDeadline(Promise.all([window.mnemo.review.botState(), window.mnemo.review.publishKeys()]));
        if (!live) return;
        if (b.success && b.data) setBot(b.data); else setError(b.error ?? 'FAILED');
        if (k.success && k.data) setKeys(k.data); else setError(k.error ?? 'FAILED');
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
    };
    void read();
    // A pairing happens on the phone: the code disappears once it is sent.
    const timer = setInterval(() => {
      withDeadline(window.mnemo.review.botState())
        .then((b) => { if (live && b.success && b.data) setBot(b.data); })
        .catch((err: unknown) => console.warn('[review] bot state not read:', err));
    }, 5_000);
    return () => { live = false; clearInterval(timer); };
  }, []);

  const run = async <D,>(fn: () => Promise<{ success: boolean; error?: string; detail?: string; data?: D }>, done: (d: D) => void) => {
    setBusy(true);
    setError(null);
    setDetail('');
    try {
      const res = await withDeadline(fn());
      if (res.success && res.data) done(res.data);
      else { setError(res.error ?? 'FAILED'); setDetail(res.detail ?? ''); }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!bot || !keys) {
    return error
      ? <p className="rv-pad rv-error" role="alert">{t('review.error', { error })}</p>
      : <p className="lab rv-pad">{t('review.loading')}</p>;
  }

  return (
    <div className="rv-setup">
      <section className="hud rv-card">
        <span className="lab">01 · {t('review.setup.bot')}</span>
        {!bot.present && (
          <>
            <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">{t('review.setup.botFather')} ↗</a>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t('review.setup.token')} aria-label={t('review.setup.token')} autoComplete="off" />
            <button className="primary" disabled={busy || !token.trim()} onClick={() => void run(() => window.mnemo.review.botSave({ token }), (d) => { setBot(d); setToken(''); })}>
              {t('review.setup.save')}
            </button>
          </>
        )}
        {bot.present && !bot.paired && bot.pairCode && (
          <p className="rv-code">{t('review.setup.pairWith', { bot: bot.botName ? `@${bot.botName}` : '' })} <strong>{bot.pairCode}</strong></p>
        )}
        {bot.present && bot.paired && <p className="lab rv-ok">{t('review.setup.paired', { chat: bot.chatName ?? '' })}</p>}
        {bot.present && <button disabled={busy} onClick={() => void run(() => window.mnemo.review.botForget(), setBot)}>{t('review.setup.forget')}</button>}
      </section>

      <section className="hud rv-card">
        <span className="lab">02 · Cloudinary</span>
        {keys.cloudinary.present
          ? <p className="lab rv-ok">{keys.cloudinary.cloudName}</p>
          : (
            <>
              <a href="https://console.cloudinary.com/settings/api-keys" target="_blank" rel="noreferrer">{t('review.setup.cloudinaryKeys')} ↗</a>
              <input value={cloud.cloudName} onChange={(e) => setCloud({ ...cloud, cloudName: e.target.value })} placeholder={t('review.setup.cloudName')} aria-label={t('review.setup.cloudName')} />
              <input value={cloud.apiKey} onChange={(e) => setCloud({ ...cloud, apiKey: e.target.value })} placeholder={t('review.setup.apiKey')} aria-label={t('review.setup.apiKey')} autoComplete="off" />
              <input type="password" value={cloud.apiSecret} onChange={(e) => setCloud({ ...cloud, apiSecret: e.target.value })} placeholder={t('review.setup.apiSecret')} aria-label={t('review.setup.apiSecret')} autoComplete="off" />
              <button className="primary" disabled={busy} onClick={() => void run(() => window.mnemo.review.cloudinarySave(cloud), (d) => { setKeys(d); setCloud({ cloudName: '', apiKey: '', apiSecret: '' }); })}>
                {t('review.setup.save')}
              </button>
            </>
          )}
        {keys.cloudinary.present && <button disabled={busy} onClick={() => void run(() => window.mnemo.review.cloudinaryForget(), setKeys)}>{t('review.setup.forget')}</button>}
      </section>

      <section className="hud rv-card">
        <span className="lab">03 · Buffer</span>
        {keys.buffer.present
          ? <p className="lab rv-ok">{t('review.setup.saved')}</p>
          : (
            <>
              <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noreferrer">{t('review.setup.bufferKey')} ↗</a>
              <input type="password" value={buffer} onChange={(e) => setBuffer(e.target.value)} placeholder={t('review.setup.apiKey')} aria-label={t('review.setup.apiKey')} autoComplete="off" />
              <button className="primary" disabled={busy || !buffer.trim()} onClick={() => void run(() => window.mnemo.review.bufferSave({ apiKey: buffer }), (d) => { setKeys(d); setBuffer(''); })}>
                {t('review.setup.save')}
              </button>
            </>
          )}
        {keys.buffer.present && <button disabled={busy} onClick={() => void run(() => window.mnemo.review.bufferForget(), setKeys)}>{t('review.setup.forget')}</button>}
      </section>

      {error && <p className="rv-error" role="alert">{SAY.has(error) ? t(`review.setup.err.${error}`, { detail }) : t('review.error', { error })}</p>}
    </div>
  );
}
