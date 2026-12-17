// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FlagIcon — crisp inline-SVG flags (Windows renders flag *emoji* as letters,
 * so we draw them). Rounded with a hairline border for a polished chip look.
 */
import type { ReactNode } from 'react';

export function FlagIcon({ code, size = 16 }: { code: string; size?: number }) {
  const h = size;
  const w = Math.round(size * 1.5);

  const wrap = (children: ReactNode) => (
    <span style={{
      display: 'inline-flex', width: w, height: h, flexShrink: 0,
      borderRadius: 3, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(0,0,0,0.18)',
    }}>
      <svg width={w} height={h} viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {children}
      </svg>
    </span>
  );

  switch (code) {
    case 'fr':
      return wrap(<>
        <rect width="8" height="16" fill="#0055A4" />
        <rect x="8" width="8" height="16" fill="#FFFFFF" />
        <rect x="16" width="8" height="16" fill="#EF4135" />
      </>);
    case 'es':
      return wrap(<>
        <rect width="24" height="16" fill="#AA151B" />
        <rect y="4" width="24" height="8" fill="#F1BF00" />
      </>);
    case 'en':
      return wrap(<>
        <rect width="24" height="16" fill="#012169" />
        {/* white diagonals → red diagonals → white cross → red cross */}
        <path d="M0,0 L24,16 M24,0 L0,16" stroke="#FFFFFF" strokeWidth="3.2" />
        <path d="M0,0 L24,16 M24,0 L0,16" stroke="#C8102E" strokeWidth="1.5" />
        <path d="M12,0 V16 M0,8 H24" stroke="#FFFFFF" strokeWidth="5" />
        <path d="M12,0 V16 M0,8 H24" stroke="#C8102E" strokeWidth="3" />
      </>);
    case 'de':
      return wrap(<>
        <rect width="24" height="16" fill="#000000" />
        <rect y="5.33" width="24" height="5.34" fill="#DD0000" />
        <rect y="10.67" width="24" height="5.33" fill="#FFCE00" />
      </>);
    case 'pt': // Brazilian Portuguese — the pt-BR locale ships the Brazilian flag
      return wrap(<>
        <rect width="24" height="16" fill="#009C3B" />
        <path d="M12,2 L22,8 L12,14 L2,8 Z" fill="#FFDF00" />
        <circle cx="12" cy="8" r="3.4" fill="#002776" />
      </>);
    case 'ru':
      return wrap(<>
        <rect width="24" height="16" fill="#FFFFFF" />
        <rect y="5.33" width="24" height="5.34" fill="#0039A6" />
        <rect y="10.67" width="24" height="5.33" fill="#D52B1E" />
      </>);
    case 'zh':
      return wrap(<>
        <rect width="24" height="16" fill="#DE2910" />
        <path d="M4.5,2.2 L5.3,4.6 L7.8,4.6 L5.8,6.1 L6.5,8.5 L4.5,7 L2.5,8.5 L3.2,6.1 L1.2,4.6 L3.7,4.6 Z" fill="#FFDE00" />
        <circle cx="9.5" cy="2.4" r="0.7" fill="#FFDE00" />
        <circle cx="10.8" cy="4.4" r="0.7" fill="#FFDE00" />
        <circle cx="10.8" cy="6.9" r="0.7" fill="#FFDE00" />
        <circle cx="9.5" cy="8.9" r="0.7" fill="#FFDE00" />
      </>);
    default:
      return wrap(<rect width="24" height="16" fill="#8a8a8a" />);
  }
}
