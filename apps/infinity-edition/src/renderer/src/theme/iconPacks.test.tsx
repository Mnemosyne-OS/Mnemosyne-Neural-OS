// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * seedFirstRunIconPack — the coloured set on a new install, and NOT a silent
 * repaint on someone else's.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, render } from '@testing-library/react';
import {
  seedFirstRunIconPack, derivedIconColor, iconPackCoverage, renderIcon, renderItemIcon, renderFolderIcon,
  useIconPack, ICON_PACKS, type IconPackId,
} from './iconPacks';
import { ALL_BUILTIN_ITEMS } from '../lib/dockConfig';

const KEY = 'mnemo_icon_pack';

describe('seedFirstRunIconPack', () => {
  beforeEach(() => localStorage.clear());

  it('gives a fresh install the coloured pack', () => {
    seedFirstRunIconPack();
    expect(localStorage.getItem(KEY)).toBe('lucide-color');
  });

  it('never overwrites a choice already made', () => {
    // Someone who deliberately picked the monochrome set and later resets their
    // profile must not have that decision quietly undone.
    localStorage.setItem(KEY, 'geometric');
    seedFirstRunIconPack();
    expect(localStorage.getItem(KEY)).toBe('geometric');
  });

  it('is idempotent — a second first-run does nothing new', () => {
    seedFirstRunIconPack();
    localStorage.setItem(KEY, 'emoji');
    seedFirstRunIconPack();
    expect(localStorage.getItem(KEY)).toBe('emoji');
  });

  it('announces the change so a mounted dock repaints without a reload', () => {
    let fired = 0;
    const handler = () => { fired += 1; };
    window.addEventListener('mnemo:icon-pack-changed', handler);
    seedFirstRunIconPack();
    // …and stays silent when it decides not to write.
    seedFirstRunIconPack();
    window.removeEventListener('mnemo:icon-pack-changed', handler);
    expect(fired).toBe(1);
  });
});

/**
 * derivedIconColor — cartridges get a hue in the coloured pack, and it is the
 * SAME hue forever.
 */
describe('derivedIconColor', () => {
  it('is stable for an id — the whole point', () => {
    // A cartridge that changed colour when reinstalled, or differed between two
    // machines, would be worse than no colour at all.
    const a = derivedIconColor('@mnemosyne-plugins/translator');
    const b = derivedIconColor('@mnemosyne-plugins/translator');
    expect(a).toBe(b);
    expect(a).toMatch(/^hsl\(\d{1,3}, 85%, 65%\)$/);
  });

  it('separates different cartridges', () => {
    const ids = [
      '@mnemosyne-plugins/translator', '@mnemosyne-plugins/muse',
      '@mnemosyne-plugins/mnemo-resto', '@mnemosyne-plugins/bmad-2',
      '@mnemosyne-plugins/pheme', '@dev/local-thing',
    ];
    const hues = ids.map(derivedIconColor);
    expect(new Set(hues).size).toBe(ids.length);
  });

  it('varies only the hue, so it stays in the hand-picked palette band', () => {
    // Saturation and lightness are pinned: the built-ins measured S 64–100 and
    // L 52–76, and a random lightness would produce icons invisible on one theme.
    for (const id of ['a', 'zzz', '@scope/name', '', 'é🍕']) {
      expect(derivedIconColor(id)).toMatch(/, 85%, 65%\)$/);
    }
  });

  it('spreads hues rather than clustering', () => {
    const hues = Array.from({ length: 60 }, (_, i) => {
      const m = /^hsl\((\d+)/.exec(derivedIconColor(`@x/cartridge-${i}`));
      return Number(m?.[1]);
    });
    // At least half the 12 thirty-degree sectors should be occupied; a hash that
    // collapsed onto a few hues would make every cartridge look alike.
    const sectors = new Set(hues.map(h => Math.floor(h / 30)));
    expect(sectors.size).toBeGreaterThanOrEqual(6);
  });
});

/**
 * Coverage — every builtin the dock can show has a drawing in every drawn pack.
 * The 2026-11-16 review found 15 builtins (Explorer, Captures, Films, Slides,
 * Dubbing, Energy…) with no lucide or emoji entry: they fell back to the stored glyph, so one dock
 * mixed three styles and no pack looked finished.
 */
describe('icon pack coverage', () => {
  it('maps every builtin dock id in the lucide, colour and emoji tables', () => {
    const missing = ALL_BUILTIN_ITEMS
      .map(item => ({ id: item.id, ...iconPackCoverage(item.id) }))
      .filter(c => !c.lucide || !c.color || !c.emoji);
    expect(missing).toEqual([]);
  });

  it('maps the system buttons the rail renders', () => {
    for (const key of ['logo', 'sys-grid', 'sys-solo', 'sys-governance', 'sys-messages', 'sys-settings', 'sys-preset', 'sys-display']) {
      expect(iconPackCoverage(key).lucide, key).toBe(true);
    }
  });
});

/** Persistence — a pack the picker offers must survive a reload. */
describe('icon pack persistence', () => {
  beforeEach(() => localStorage.clear());

  it('reads back every pack the registry offers', () => {
    // isPackId used to be a hand-written list: a new pack id missing from it was
    // set by the picker, then read as invalid and replaced by geometric.
    for (const id of Object.keys(ICON_PACKS) as IconPackId[]) {
      localStorage.setItem(KEY, id);
      const { result, unmount } = renderHook(() => useIconPack());
      expect(result.current.pack).toBe(id);
      unmount();
    }
  });

  it('still refuses an unknown value', () => {
    localStorage.setItem(KEY, 'toString');
    const { result } = renderHook(() => useIconPack());
    expect(result.current.pack).toBe('geometric');
  });
});

/** The wallet — the reason for the review: ⟠ is the Ethereum mark, not a wallet. */
describe('the geometric wallet', () => {
  it('is drawn, not the stored ⟠ glyph', () => {
    const { container } = render(<>{renderIcon('wallet', '⟠', 'geometric')}</>);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).not.toContain('⟠');
  });

  it('leaves every other geometric key on its stored glyph', () => {
    const { container } = render(<>{renderIcon('chat', '◎', 'geometric')}</>);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('◎');
  });
});

describe('the treated packs', () => {
  it('gives each aurora icon its own gradient id', () => {
    // A shared id would paint every icon with the first gradient in the document.
    const { container } = render(<>{renderIcon('chat', '◎', 'aurora')}{renderIcon('mail', '✉', 'aurora')}</>);
    const ids = [...container.querySelectorAll('linearGradient')].map(g => g.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const svg of container.querySelectorAll('svg')) {
      expect(svg.getAttribute('stroke')).toMatch(/^url\(#aurora-/);
    }
  });

  it('puts a cartridge glyph the pack cannot draw on a tile like its neighbours', () => {
    const { container } = render(<>{renderItemIcon({ id: '@x/some-cartridge', icon: '🍕' }, 'tiles')}</>);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.textContent).toBe('🍕');
    expect(tile.style.borderRadius).not.toBe('');
  });

  it('gives a folder icon with no colour the app accent in a treated pack', () => {
    const { container } = render(<>{renderFolderIcon('star', 'neon')}</>);
    const wrap = container.firstElementChild as HTMLElement;
    expect(wrap.querySelector('svg')).not.toBeNull();
    expect(wrap.style.filter).toContain('var(--accent)');
  });
});

describe('tile size', () => {
  it('fits the slots sized for the raw icon below 15 px', () => {
    // The dock menu has 14 px slots at size 13; a 1.3× tile there was 17 px.
    const { container } = render(<>{renderIcon('chat', '◎', 'tiles', 13)}</>);
    expect((container.firstElementChild as HTMLElement).style.width).toBe('13px');
  });

  it('grows to 1.3× in the dock, where the button has room', () => {
    const { container } = render(<>{renderIcon('chat', '◎', 'tiles', 17)}</>);
    expect((container.firstElementChild as HTMLElement).style.width).toBe('22px');
  });
});

describe('rail chrome under a treated pack', () => {
  it('keeps the fold chevron a plain line, not a tile', () => {
    const { container } = render(<>{renderIcon('sys-collapse', '«', 'tiles')}</>);
    expect(container.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });
});

/**
 * The geometric bar is monochrome. A builtin stored with a colour emoji
 * (an astral pictograph: 📋 📅 🎙️ 🎯…) is drawn as a thin line instead; the BMP
 * symbols the pack was built from (◎ ⬡ ✉ ⚒ ▶) keep their glyph.
 */
describe('the geometric pack has no colour emoji', () => {
  const ASTRAL_PICTOGRAPH = /[\u{1F000}-\u{1FAFF}]/u;

  it('draws every builtin whose stored glyph is a colour emoji', () => {
    const emojiItems = ALL_BUILTIN_ITEMS.filter(i => ASTRAL_PICTOGRAPH.test(i.icon));
    // The check is only worth something if it covers the emoji the dock ships.
    expect(emojiItems.map(i => i.id)).toEqual(expect.arrayContaining(['todo', 'agenda', 'captures']));
    const stillEmoji = emojiItems.filter(item => {
      const { container } = render(<>{renderItemIcon(item, 'geometric')}</>);
      return container.querySelector('svg') === null || ASTRAL_PICTOGRAPH.test(container.textContent ?? '');
    }).map(i => i.id);
    expect(stillEmoji).toEqual([]);
  });

  it('keeps a symbol glyph that is already monochrome', () => {
    const mail = ALL_BUILTIN_ITEMS.find(i => i.id === 'mail');
    if (!mail) throw new Error('mail builtin missing');
    const { container } = render(<>{renderItemIcon(mail, 'geometric')}</>);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe(mail.icon);
  });
});
