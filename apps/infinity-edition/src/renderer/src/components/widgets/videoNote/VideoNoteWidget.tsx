// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VideoNoteWidget — VideoNote in its board window (doc 245 §11.1): a note, a
 * folder or a tag becomes a video. Opened from the dock, or from the explorer's
 * right-click on a `.md` note (lib/videoNoteDeepLink), which hands the note in.
 *
 * The name stays « VideoNote » in the seven languages, like a product name
 * (doc 245 §14.1).
 *
 * @module widgets/videoNote/VideoNoteWidget
 */
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { useI18n } from '../../../i18n/useI18n';
import VideoNotePanel from './VideoNotePanel';
import './videoNote.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** The VideoNote window of the board. */
export default function VideoNoteWidget(props: Props) {
  const { t, lang } = useI18n();
  return (
    <WidgetShell {...props} icon="🎬" title={t('videoNote.title')} initW={1100} initH={800} minW={380} minH={420}>
      <VideoNotePanel t={t} lang={lang} />
    </WidgetShell>
  );
}
