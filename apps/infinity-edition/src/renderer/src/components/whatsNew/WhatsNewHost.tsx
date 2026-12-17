// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WhatsNewHost — raises the notes of the running version once per version.
 *
 * Mounted by App on the primary window, once the profile exists and the boot
 * splash is gone (a modal under a splash is a modal nobody saw). It asks main
 * once, in the UI language, and shows the modal when main says so; a close
 * records the version as seen, and the next update raises it again (there is
 * no standing opt-out since 2026-10-23). On a fresh
 * install App marks the version seen when onboarding completes, so the first
 * modal a newcomer meets is the one after their first UPDATE, not a second
 * welcome on top of the onboarding.
 *
 * Dev preview (`DEV_FLAG_WHATS_NEW`): the surface retires itself the moment
 * it is closed and never comes back for that version, so no dev machine can
 * look at it. Forced, it ignores what the disk remembers, writes nothing on
 * close, and comes back when the flag is flipped off and on.
 *
 * The modal itself is lazy: this host is in the boot graph, the notes are not.
 */
import { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
import { useDevMode, useDevFlag, DEV_FLAG_WHATS_NEW } from '../../lib/devMode';
import { decideWhatsNew, WHATS_NEW_CLOSED_EVENT, type WhatsNewCloseVia, type WhatsNewClosedDetail } from './whatsNewModel';

const WhatsNewModal = lazyWithRetry(() => import('./WhatsNewModal'), { name: 'WhatsNewModal' });

export default function WhatsNewHost() {
  const { lang } = useI18n();
  const devMode = useDevMode();
  const flag = useDevFlag(DEV_FLAG_WHATS_NEW);
  const forced = devMode && flag;

  const [status, setStatus] = useState<WhatsNewStatus | null>(null);
  const [dismissedNow, setDismissedNow] = useState(false);

  useEffect(() => {
    let alive = true;
    // A failure goes to the JOURNAL, not only to DevTools: a renderer
    // console.warn reaches no file (doc 31), and "the modal never showed"
    // would then be indistinguishable from "it was never asked".
    const fail = (why: unknown): void => {
      const text = `[whats-new] status failed: ${why instanceof Error ? why.message : String(why)}`;
      console.warn(text);
      try { window.mnemo.logs?.error?.(text); } catch (err) { console.warn('[whats-new] journal unreachable:', err); }
    };
    let call: Promise<WhatsNewResult<WhatsNewStatus>>;
    try {
      // The preview shows the newest notes in the bundle: the release being
      // prepared, while the app still runs the previous version.
      call = forced ? window.mnemo.whatsNew.status(lang, { newest: true }) : window.mnemo.whatsNew.status(lang);
    } catch (err) {
      fail(err); // a preload without the bridge throws synchronously
      return () => { alive = false; };
    }
    call
      .then(r => {
        if (!alive) return;
        if (r.success) setStatus(r.data);
        else fail(r.error);
      })
      .catch(fail);
    return () => { alive = false; };
  }, [lang, forced]);

  // Flipping the preview on brings the modal back after a close in this session.
  useEffect(() => { if (forced) setDismissedNow(false); }, [forced]);

  if (!decideWhatsNew({ status, forced, dismissedNow }) || !status?.page) return null;

  const onClose = (via: WhatsNewCloseVia = 'close'): void => {
    setDismissedNow(true);
    window.dispatchEvent(new CustomEvent<WhatsNewClosedDetail>(WHATS_NEW_CLOSED_EVENT, { detail: { via } }));
    if (forced) return; // display only — nothing is written
    window.mnemo.whatsNew.update({ markSeen: true })
      .then(r => { if (!r.success) console.warn('[whats-new] update failed:', r.error); })
      .catch(err => console.warn('[whats-new] update failed:', err));
  };

  return (
    <Suspense fallback={null}>
      {/* Release notes that cannot load must not cost the window they would
          have been shown in. */}
      <ErrorBoundary fallbackLabel="WhatsNewModal" surface="shell:whats-new" wrapFallback={() => null}>
      <WhatsNewModal
        page={status.page}
        pageLocale={status.pageLocale ?? lang}
        askedLocale={lang}
        folder={status.folder}
        forced={forced}
        onClose={onClose}
      />
    </ErrorBoundary>
    </Suspense>
  );
}
