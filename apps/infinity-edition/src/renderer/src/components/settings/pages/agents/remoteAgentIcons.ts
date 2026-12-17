// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The icon and the long sentence of each right and driving level (doc 167
 * §11, §13): the same in the rights editor and in an agent card's summary.
 * Apart from the components so Fast Refresh keeps them whole.
 */
import type { LucideIcon } from 'lucide-react';
import { BookOpen, CircleOff, Code2, Eye, Inbox, MessageCircleQuestion, MousePointerClick, PenLine, ScanEye, Sparkles, Waypoints } from 'lucide-react';
import type { DriveLevel } from './remoteDriveLevel';

/** One icon per right: the same in the editor and in an agent card's summary. */
export const RIGHT_ICONS: Record<string, LucideIcon> = {
  read: BookOpen,
  write: PenLine,
  crossVault: Waypoints,
  developer: Code2,
  create: Sparkles,
  review: ScanEye,
  deposit: Inbox,
};

export const LEVEL_ICONS: Record<DriveLevel, LucideIcon> = {
  none: CircleOff,
  see: Eye,
  propose: MessageCircleQuestion,
  drive: MousePointerClick,
};

/** The long sentence of each right, said in the tooltip. */
export const RIGHT_TITLES: Record<string, string> = {
  read: 'remoteAgents.groupRead',
  write: 'remoteAgents.groupWrite',
  crossVault: 'remoteAgents.groupCrossVault',
  developer: 'remoteAgents.groupDeveloper',
  create: 'remoteAgents.groupCreate',
  review: 'remoteAgents.groupReview',
  deposit: 'remoteAgents.groupDeposit',
};

export const LEVEL_TITLES: Record<DriveLevel, string> = {
  none: 'remoteAgents.driveNone',
  see: 'remoteAgents.driveSee',
  propose: 'remoteAgents.drivePropose',
  drive: 'remoteAgents.driveDrive',
};
