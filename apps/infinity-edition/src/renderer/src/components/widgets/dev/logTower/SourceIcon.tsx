// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SourceIcon — the icon of whoever wrote a journal line.
 *
 * A window or a cartridge is drawn by the dock's own function, under the icon
 * pack the person chose: the tile in the Log viewer is the icon they click in
 * the rail, not a second drawing of it. An engine has no dock icon, so it gets
 * a line icon; a raw tag gets `#`.
 *
 * @module components/widgets/dev/logTower/SourceIcon
 */
import type { ReactNode } from 'react';
import {
  AppWindow, AudioLines, Bot, CircleHelp, Cpu, Database, Eye, FolderSearch, Globe, Hash,
  LayoutDashboard, PanelLeft, Puzzle, Search, ServerCog, type LucideIcon,
} from 'lucide-react';
import { renderIcon, renderItemIcon, type IconPackId } from '../../../../theme/iconPacks';
import type { EngineFamily } from '../../../../lib/logTower/logSource';
import type { SourceFace } from '../../../../lib/logTower/sourceFace';

const ENGINE_ICON: Record<EngineFamily, LucideIcon> = {
  vault: Database,
  docwatch: FolderSearch,
  theia: Eye,
  voice: AudioLines,
  models: Cpu,
  retrieval: Search,
  cartridges: Puzzle,
  agents: Bot,
  system: ServerCog,
  network: Globe,
  board: LayoutDashboard,
  shell: PanelLeft,
};

interface SourceIconProps {
  face: SourceFace;
  pack: IconPackId;
  /** Icon size in px; the tile around it is drawn by CSS from `--lt-icon`. */
  size?: number;
}

export default function SourceIcon({ face, pack, size = 18 }: SourceIconProps) {
  const spec = face.icon;
  let node: ReactNode;
  if (spec.type === 'dock') {
    node = renderItemIcon(spec.item, pack, size);
  } else if (spec.type === 'system') {
    node = renderIcon(spec.key, spec.glyph, pack, size);
  } else {
    const Icon = spec.type === 'engine' ? ENGINE_ICON[spec.family]
      : spec.type === 'window' ? AppWindow
        : spec.type === 'tag' ? Hash
          : CircleHelp;
    node = <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
  }
  return (
    <span className="lt-face" data-face={spec.type} style={{ '--lt-icon': `${size}px` } as React.CSSProperties}>
      {node}
    </span>
  );
}
