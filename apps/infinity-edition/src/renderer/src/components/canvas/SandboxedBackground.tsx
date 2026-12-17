// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SandboxedBackground — runs a user-provided animated background (.html / .js)
 * with ZERO access to the app.
 *
 * Security model (defense in depth):
 *  - <iframe sandbox="allow-scripts"> WITHOUT allow-same-origin → the frame runs
 *    in an opaque origin: no access to window.parent, window.mnemo (IPC), the
 *    DOM, cookies or localStorage. No allow-popups / allow-forms / allow-modals.
 *  - A strict internal CSP (default-src 'none', connect-src 'none') blocks all
 *    network: a shared background cannot phone home or load remote code.
 *  - pointer-events: none → it never intercepts interaction with the widgets.
 *
 * The file content is read via dialog:readFile (returns the source text) and
 * injected as srcdoc; the sandbox boundary holds regardless of the content.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';

const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";

function buildSrcDoc(source: string, isJs: boolean): string {
  // For .js we own the harness (a full-bleed canvas + the script). For .html we
  // drop the author's markup into the body — the sandbox attribute is what
  // actually isolates it, the wrapper only adds the CSP + reset styles.
  const body = isJs
    ? `<canvas id="bg" style="position:fixed;inset:0;width:100vw;height:100vh"></canvas><script>${source}<\/script>`
    : source;
  return (
    '<!doctype html><html><head>' +
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    '<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}</style>' +
    `</head><body>${body}</body></html>`
  );
}

export default function SandboxedBackground({ path, onError }: { path: string; onError?: () => void }) {
  const { t } = useI18n();
  const [srcDoc, setSrcDoc] = useState<string | null>(null);

  useEffect(() => {
    if (!path) { setSrcDoc(null); return; }
    let cancelled = false;
    window.mnemo?.dialog?.readFile?.(path)
      .then((r: { success: boolean; content?: string }) => {
        if (cancelled) return;
        if (r?.success && r.content != null) {
          setSrcDoc(buildSrcDoc(r.content, path.toLowerCase().endsWith('.js')));
        } else { onError?.(); }
      })
      .catch(() => { if (!cancelled) onError?.(); });
    return () => { cancelled = true; };
  }, [path, onError]);

  if (!srcDoc) return null;

  return (
    <iframe
      title={t('appearance.animatedBackground')}
      aria-hidden="true"
      srcDoc={srcDoc}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%',
        border: 'none', background: 'transparent', pointerEvents: 'none',
      }}
    />
  );
}
