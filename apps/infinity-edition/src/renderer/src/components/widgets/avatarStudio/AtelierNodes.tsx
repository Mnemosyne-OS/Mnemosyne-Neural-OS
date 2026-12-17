// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AtelierNodes — the settings of the avatar around it, in the Avatar Studio's
 * workshop (doc 181 §11.1, style-cartouche §8): one node per setting, each with
 * its value, joined to the face by a line. One click opens its panel beside the
 * stage, so nothing in the workshop scrolls.
 *
 * Wide, the nodes ring the face on the stage and the lines are drawn. Narrow,
 * they form a grid under the stage and the lines go. A line lights green while
 * its panel is open; the voice's line moves only while the voice speaks
 * (style-cartouche §7).
 *
 * @module widgets/avatarStudio/AtelierNodes
 */
import { useI18n } from '../../../i18n/useI18n';

export type AtelierNodeId = 'face' | 'life' | 'voice' | 'backdrop' | 'desks' | 'personality';

export interface AtelierNode {
  id: AtelierNodeId;
  label: string;
  /** What the setting is now, in a few words: the node says it without being opened. */
  value: string;
}

/** Where each line runs, in percent of the stage: from the node's inner edge to the face. */
const LINK_POINTS: Record<AtelierNodeId, string> = {
  face: '23.5,24 30,24 37,42',
  life: '23.5,44 37,44',
  backdrop: '23.5,64 30,64 37,48',
  voice: '76.5,24 70,24 63,42',
  desks: '76.5,44 63,44',
  personality: '76.5,64 70,64 63,48',
};

interface AtelierNodesProps {
  nodes: readonly AtelierNode[];
  open: AtelierNodeId;
  onOpen: (id: AtelierNodeId) => void;
  /** `ring` on the stage, around the face; `grid` under it, on a narrow window. */
  layout: 'ring' | 'grid';
  /** The voice speaks: its line moves. */
  speaking: boolean;
}

export function AtelierNodes({ nodes, open, onOpen, layout, speaking }: AtelierNodesProps) {
  const { t } = useI18n();
  return (
    <>
      {layout === 'ring' && (
        <svg className="as-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {nodes.map(n => (
            <polyline
              key={n.id}
              className={`as-link${n.id === open ? ' as-link-on' : ''}${n.id === 'voice' && speaking ? ' as-link-flow' : ''}`}
              points={LINK_POINTS[n.id]}
            />
          ))}
        </svg>
      )}
      <div role="group" aria-label={t('avatarStudio.nodes')} className={`as-nodes as-nodes-${layout}`}>
        {nodes.map((n, i) => (
          <button key={n.id} className={`as-node as-node-${n.id}`} aria-pressed={n.id === open} onClick={() => onOpen(n.id)}>
            <span className="as-node-head">
              <span className="as-node-num">{String(i + 1).padStart(2, '0')}</span>
              <span className="as-node-label">{n.label}</span>
            </span>
            <span className="as-node-value">{n.value}</span>
          </button>
        ))}
      </div>
    </>
  );
}
