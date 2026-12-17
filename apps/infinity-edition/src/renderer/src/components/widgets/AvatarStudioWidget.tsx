// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarStudioWidget — the Avatar Studio, a window of the board (doc 181), in
 * two screens (§11.1): the catalogue, every avatar and every model in one grid,
 * and the workshop, the chosen avatar alive on a night stage with its settings
 * around it as nodes, one panel open beside it. One window at a time
 * (`mnemo:open-avatar-studio`).
 *
 * Every avatar is a face, a voice and a language under one name; which one a
 * desktop wears is set here too. The stage is a scene of its own (AvatarStage)
 * whose test bar plays what the face can do, and on which a picture becoming a
 * face is drawn step by step (ProcessOverlay), its particles gathering at the end.
 *
 * @module widgets/AvatarStudioWidget
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { useAssistantName } from '../../hooks/useAssistantName';
import {
  AVATAR_NAME_MAX, addAvatar, assignDesktop, newAvatarId, patchAvatar, readAvatarBook, removeAvatar, setDefaultAvatar, useAvatarBook,
  avatarDisplayName, avatarForDesktop, type Avatar,
} from '../../theme/useAvatars';
import { DEFAULT_AI_FACE, type AiFaceConfig } from '../../theme/aiFaceConfig';
import { isCustomFaceId, useCustomFaceFigure, useCustomFaces } from '../../theme/useCustomFaces';
import { useBackground } from '../../theme/useBackground';
import { getActiveDesktop } from '../../lib/activeDesktop';
import { useActiveDesktop } from '../../lib/useActiveDesktop';
import { useTextToSpeech } from './chat/useTextToSpeech';
import { withAvatarVoice } from './chat/avatarVoice';
import { Toggle } from '../settings/pages/voice/voiceShared';
import { isMoveId, type MoveId } from '@mnemosyne_os/avatar/faceAnimator';
import { isPortraitShape, SPECIES_OF } from '@mnemosyne_os/avatar/portraitIds';
import { isRobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { SPECIES } from '@mnemosyne_os/avatar/faceSpecies';
import type { AnimalSpecies } from '@mnemosyne_os/avatar/faceShapes';
import { createPortraitFigure } from '@mnemosyne_os/avatar/portraitFigure';
import { AvatarStage, type StageAsk, type StageCue, type StageState } from './avatarStudio/AvatarStage';
import { AvatarCatalogue } from './avatarStudio/AvatarCatalogue';
import { AtelierNodes, type AtelierNode, type AtelierNodeId } from './avatarStudio/AtelierNodes';
import { FacePicker } from './avatarStudio/FacePicker';
import { VoicePanel } from './avatarStudio/VoicePanel';
import { DesksPanel } from './avatarStudio/DesksPanel';
import { BackdropPanel } from './avatarStudio/BackdropPanel';
import { ProcessOverlay } from './avatarStudio/ProcessOverlay';
import type { ProcessView } from './avatarStudio/processView';
import { VoiceForgeStage } from './avatarStudio/VoiceForgeStage';
import { ForgePanel } from './avatarStudio/ForgePanel';
import { useVoiceForge } from './avatarStudio/useVoiceForge';
import { canDesignVoices, madeVoicePatch } from './avatarStudio/madeVoice';
import type { ForgeRegister } from './avatarStudio/forgeTraits';
import { langChoice } from './avatarStudio/voiceLang';
import { VoiceLibrary } from './avatarStudio/VoiceLibrary';
import { PersonalityPanel } from './avatarStudio/PersonalityPanel';
import { lensOf, type MbtiLens } from './chat/mbtiLens';
import { useMadeVoiceLabels } from './avatarStudio/useMadeVoiceLabels';
import './avatarStudio/avatarStudio.css';

/**
 * The voice studio while it is open (doc 181 §10): ONE forge, drawn on the
 * stage and driven from the right column, through two portals. Mounted only
 * while open, so closing it ends the session (the takes not kept are
 * dropped, the design talker leaves the card).
 */
function ForgeHost({ stageEl, panelEl, onKept, ...panel }: {
  stageEl: HTMLElement | null; panelEl: HTMLElement | null;
  /** Told of every voice kept, from the stage or the column: the avatar wears it. */
  onKept: (v: DesignedVoice) => void;
} & Omit<ComponentProps<typeof ForgePanel>, 'forge'>) {
  const forge = useVoiceForge({ onKept });
  return (
    <>
      {stageEl && createPortal(<VoiceForgeStage forge={forge} />, stageEl)}
      {panelEl && createPortal(<ForgePanel forge={forge} {...panel} />, panelEl)}
    </>
  );
}

type StudioProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type View = 'catalogue' | 'atelier' | 'voices';
const VIEWS: readonly View[] = ['catalogue', 'atelier', 'voices'];
/** The nodes around the face, in reading order: the face and its life on the left, then the backdrop; the voice and the desktops on the right. */
const NODE_ORDER: readonly AtelierNodeId[] = ['face', 'life', 'backdrop', 'voice', 'desks', 'personality'];
/** The screen shown last, remembered as a comfort (style-cartouche §4). */
const LS_VIEW = 'mnemo_avatar_studio_view';

function readView(): View {
  try {
    const v = localStorage.getItem(LS_VIEW);
    return v === 'atelier' || v === 'voices' ? v : 'catalogue';
  } catch (err) {
    console.warn('[AvatarStudio] last screen unreadable:', err);
    return 'catalogue';
  }
}
function keepView(view: View): void {
  try { localStorage.setItem(LS_VIEW, view); } catch (err) { console.warn('[AvatarStudio] last screen not remembered:', err); }
}

/**
 * The moves the test bar offers, by group, each in the order a show reads well. On an animal,
 * only what means something on it (faceSpecies: a smirk on a bear is nothing), and its own.
 */
const MOVE_GROUPS = {
  emotions: ['joy', 'smile', 'amused', 'tender', 'interest', 'surprise', 'awe', 'relief', 'pride', 'confusion', 'skeptical', 'determined', 'bored', 'embarrassed', 'sad', 'shame', 'fear', 'anger', 'disgust', 'contempt'],
  scenes: ['laugh', 'giggle', 'wink', 'kiss', 'daydream', 'yawnLong', 'sneeze'],
  grimaces: ['puffCheeks', 'crossEyes', 'fishFace', 'wonky', 'scrunch', 'bigEyes', 'dizzy', 'raspberry'],
  gestures: ['curious', 'doubt', 'smirk', 'browRaiseOne', 'ponder', 'shyGlance', 'listen', 'ideaComes', 'nod', 'lookAround', 'lowerAndLift', 'sway', 'sigh'],
} satisfies Record<string, MoveId[]>;
type MoveGroup = keyof typeof MOVE_GROUPS | 'animal';
const GROUP_ORDER: MoveGroup[] = ['emotions', 'scenes', 'grimaces', 'gestures', 'animal'];
/** A group's moves on this face: all of them on a person; on an animal, those it has a way of saying, or its own. */
function movesOf(group: MoveGroup, species: AnimalSpecies | null): MoveId[] {
  if (!species) return group === 'animal' ? [] : MOVE_GROUPS[group];
  const ways = SPECIES[species];
  if (group === 'animal') return ways.own.filter(isMoveId);
  return MOVE_GROUPS[group].filter(id => ways.resolve[id] !== null);
}
/** Below this width the workshop stacks: the stage first, its nodes in a grid under it. */
const NARROW_PX = 900;

type T = ReturnType<typeof useI18n>['t'];
type Change = ReturnType<typeof useAvatarBook>[1];

/** What the parts of the studio read and do: the component's own state and handlers, handed down as one object. */
interface StudioParts {
  t: T;
  book: ReturnType<typeof useAvatarBook>[0];
  change: Change;
  selected: Avatar;
  assistantName: string;
  view: View;
  setView: (v: View) => void;
  node: AtelierNodeId;
  setNode: (n: AtelierNodeId) => void;
  nameOf: (a: Avatar) => string;
  voiceOf: (a: Avatar) => string;
  wornId: string;
  openInAtelier: (id: string) => void;
  make: (face: AiFaceConfig['face']) => void;
  designedVersion: number;
  wear: (v: DesignedVoice) => void;
  onKept: (v: DesignedVoice) => void;
  onVoiceRemoved: (name: string) => void;
  setForgeOpen: (open: boolean) => void;
  stage: StageState;
  groups: MoveGroup[];
  shownGroup: MoveGroup;
  setGroup: (g: MoveGroup) => void;
  moves: MoveId[];
  play: (c: StageAsk) => void;
  line: string;
  setLine: (line: string) => void;
  say: () => void;
  tts: ReturnType<typeof useTextToSpeech>;
  step: (by: number) => void;
  confirmRemove: boolean;
  setConfirmRemove: (on: boolean) => void;
  remove: () => void;
  setFace: (patch: Partial<AiFaceConfig>) => void;
  stageEl: HTMLElement | null;
  forgePanelEl: HTMLElement | null;
  forgeKind: ForgeRegister;
  forgeOpen: boolean;
  hasFace: boolean;
  stageFace: AiFaceConfig;
  previewFigure: ReturnType<typeof createPortraitFigure> | null;
  custom: ReturnType<typeof useCustomFaceFigure>;
  cue: StageCue | null;
  setStage: (st: StageState) => void;
  process: ProcessView | null;
  setPlayedRead: (startedAt: number) => void;
  setProcess: (v: ProcessView | null) => void;
  narrow: boolean;
  nodes: AtelierNode[];
  nodeIndex: number;
  setStageEl: (el: HTMLElement | null) => void;
  setForgePanelEl: (el: HTMLElement | null) => void;
}

/** What each node says without being opened. */
function nodeValues({ t, selected, book, board, brainOn, faceName, voiceOf, lensLabel }: {
  t: T; selected: Avatar; book: StudioParts['book']; board: ReturnType<typeof useActiveDesktop>; brainOn: boolean;
  faceName: (face: string) => string; voiceOf: (a: Avatar) => string; lensLabel: (lens: MbtiLens) => string;
}): Record<AtelierNodeId, string> {
  const f = selected.face;
  const lifeOn = [f.expressions, f.gaze, f.voice, f.arcs].filter(Boolean).length;
  const ownDesks = (board?.desktops ?? []).map((d, i) => ({ d, i })).filter(({ d }) => book.byDesktop[d.id] === selected.id);
  const desksValue = ownDesks.length > 0
    ? ownDesks.map(({ d, i }) => d.name || t('avatarStudio.desktopN', { n: i + 1 })).join(', ')
    : t(selected.id === book.defaultId ? 'avatarStudio.isDefault' : 'avatarStudio.node.noDesk');
  return {
    face: faceName(f.face),
    life: t('avatarStudio.lifeValue', { presence: f.presence, on: lifeOn, total: 4 }),
    backdrop: t(brainOn ? 'avatarStudio.node.on' : 'avatarStudio.node.off'),
    voice: voiceOf(selected),
    desks: desksValue,
    personality: lensLabel(lensOf(selected)),
  };
}

/** The screens' switch, and where the workshop stands. */
function studioHeader({ t, view, setView, nameOf, selected, node }: StudioParts) {
  return (
    <header className="as-top">
      <div role="group" aria-label={t('avatarStudio.views')} className="as-views">
        {VIEWS.map(v => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t(`avatarStudio.view.${v}`)}</button>
        ))}
      </div>
      {view === 'atelier' && <span className="as-crumb">{nameOf(selected)} · {t(`avatarStudio.tab.${node}`)}</span>}
    </header>
  );
}

/** The catalogue screen: every avatar and every model. */
function catalogueView({ book, wornId, selected, nameOf, voiceOf, openInAtelier, make, change, setView }: StudioParts) {
  return (
    <AvatarCatalogue
      book={book} wornId={wornId} selectedId={selected.id}
      nameOf={nameOf} voiceOf={voiceOf}
      onOpen={openInAtelier} onCreateFrom={face => make(face as AiFaceConfig['face'])} onCreate={() => make(DEFAULT_AI_FACE.face)}
      onAssign={(desk, id) => change(b => assignDesktop(b, desk, id))}
      onMakeDefault={id => change(b => setDefaultAvatar(b, id))}
      onLang={(id, lang) => change(b => {
        const a = b.avatars.find(x => x.id === id);
        return a ? patchAvatar(b, id, langChoice(a, lang)) : b;
      })}
      onFavorite={(id, favorite) => change(b => patchAvatar(b, id, { favorite }))}
      onStudio={() => setView('voices')}
    />
  );
}

/** The voices screen: the made voices, the one the avatar wears. */
function voicesView({ selected, nameOf, designedVersion, book, change, onVoiceRemoved, setView, setNode, setForgeOpen }: StudioParts) {
  return (
    <VoiceLibrary
      avatar={selected} avatarName={nameOf(selected)} canDesign={canDesignVoices()} version={designedVersion}
      wearers={clone => book.avatars.filter(a => a.voice?.clone === clone).map(nameOf)}
      onWear={v => change(b => patchAvatar(b, selected.id, madeVoicePatch(v)))}
      onRemoved={onVoiceRemoved}
      onCreate={() => { setView('atelier'); setNode('voice'); setForgeOpen(true); }}
    />
  );
}

/** The rings drawn around the face. */
function stageHud() {
  return (
    <div className="as-hud" aria-hidden>
      <div className="as-ring">
        <svg viewBox="0 0 100 100">
          <g className="as-spin-slow">
            <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.25" strokeDasharray="1 2.2" />
            <path d="M50 2 A48 48 0 0 1 91.6 26" fill="none" stroke="currentColor" strokeOpacity="0.7" strokeWidth="0.5" />
          </g>
          <g className="as-spin-rev">
            <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.2" />
            <path d="M50 94 A44 44 0 0 1 10 68" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="0.4" strokeDasharray="6 1.5" />
          </g>
        </svg>
      </div>
    </div>
  );
}

/** The avatar's name on the stage, what it is doing, and the move it plays. */
function stageReadout({ t, nameOf, selected, stage }: StudioParts) {
  return (
    <div className="as-readout" aria-live="polite">
      <span className="as-big">{nameOf(selected)}</span>
      <span><span className="as-dot" />{t(stage.talking ? 'avatarStudio.stateTalking' : 'avatarStudio.stateIdle')}</span>
      {stage.move && <span>{t('avatarStudio.move')} · {t(`avatarStudio.moves.${stage.move}`)}</span>}
    </div>
  );
}

/** ‹ › through the avatars of the book. */
function stageSwitch({ t, step }: StudioParts) {
  return (
    <div className="as-switch">
      <button className="as-icon-btn" onClick={() => step(-1)} aria-label={t('avatarStudio.prev')} title={t('avatarStudio.prev')}>‹</button>
      <button className="as-icon-btn" onClick={() => step(1)} aria-label={t('avatarStudio.next')} title={t('avatarStudio.next')}>›</button>
    </div>
  );
}

/** The test bar: the move groups, the moves, a line to say. */
function stageBar({ t, groups, shownGroup, setGroup, play, moves, say, line, setLine, tts, stage }: StudioParts) {
  return (
    <div className="as-bar">
      <div className="as-chips as-groups" role="tablist" aria-label={t('avatarStudio.moveGroups')}>
        {groups.map(g => (
          <button key={g} role="tab" aria-selected={shownGroup === g} onClick={() => setGroup(g)}>{t(`avatarStudio.group.${g}`)}</button>
        ))}
      </div>
      <div className="as-chips" role="toolbar" aria-label={t('avatarStudio.moveBar')}>
        <button onClick={() => play({ kind: 'wake' })}>☀ {t('avatarStudio.wake')}</button>
        {moves.map(id => (
          <button key={id} onClick={() => play({ kind: 'move', id })}>{t(`avatarStudio.moves.${id}`)}</button>
        ))}
      </div>
      <form className="as-say" onSubmit={e => { e.preventDefault(); say(); }}>
        <input
          value={line} maxLength={300} onChange={e => setLine(e.target.value)}
          placeholder={t('avatarStudio.sayPlaceholder')} aria-label={t('avatarStudio.say')}
        />
        <button type="submit" className="as-primary" disabled={!line.trim() || !tts.available}>{t('avatarStudio.say')}</button>
        {stage.talking && <button type="button" onClick={() => tts.stop()} aria-label={t('avatarStudio.stop')}>■</button>}
      </form>
    </div>
  );
}

/** The avatar's name; the default's placeholder is the assistant's. */
function nameField({ t, selected, book, assistantName, change }: StudioParts) {
  return (
    <label className="as-name">
      <span className="as-label">{t('avatarStudio.name')}</span>
      <input
        value={selected.name} maxLength={AVATAR_NAME_MAX}
        placeholder={selected.id === book.defaultId ? assistantName : t('avatarStudio.unnamed')}
        onChange={e => change(b => patchAvatar(b, selected.id, { name: e.target.value }))}
      />
    </label>
  );
}

/** Make it the default; delete it, asked once (never the last one). */
function defaultDeleteRow({ t, selected, book, change, confirmRemove, setConfirmRemove, remove }: StudioParts) {
  return (
    <div className="as-row">
      <button onClick={() => change(b => setDefaultAvatar(b, selected.id))} disabled={selected.id === book.defaultId} aria-pressed={selected.id === book.defaultId}>
        {selected.id === book.defaultId ? `✓ ${t('avatarStudio.isDefault')}` : t('avatarStudio.makeDefault')}
      </button>
      <button className={confirmRemove ? 'as-danger' : undefined} onClick={remove} onBlur={() => setConfirmRemove(false)} disabled={book.avatars.length <= 1}>
        {confirmRemove ? t('avatarStudio.deleteConfirm') : t('avatarStudio.delete')}
      </button>
    </div>
  );
}

/** The Voice node's panel. */
function voicePanel({ selected, change, setForgeOpen, onVoiceRemoved, designedVersion }: StudioParts) {
  return (
    <VoicePanel
      avatar={selected} onChange={patch => change(b => patchAvatar(b, selected.id, patch))}
      onForge={() => setForgeOpen(true)} onVoiceRemoved={onVoiceRemoved} designedVersion={designedVersion}
    />
  );
}

/** The Desktops node's panel. */
function desksPanel({ book, selected, nameOf, change }: StudioParts) {
  return (
    <DesksPanel
      book={book} avatar={selected} nameOf={nameOf}
      onAssign={(desk, id) => change(b => assignDesktop(b, desk, id))} onMakeDefault={id => change(b => setDefaultAvatar(b, id))}
    />
  );
}

/** The Life node's panel: the colours, the presence, and what moves on its own. */
function lifePanel({ t, selected, setFace }: StudioParts) {
  return (
    <div className="as-stack">
      <span className="as-label">{t('profile.face.colors')}</span>
      <div role="radiogroup" aria-label={t('profile.face.colors')} className="as-row">
        {(['photo', 'theme'] as const).map(c => (
          <button key={c} className="as-tile as-tile-row" role="radio" aria-checked={selected.face.colors === c} onClick={() => setFace({ colors: c })}>
            {t(c === 'photo' ? 'profile.face.colorsPhoto' : 'profile.face.colorsTheme')}
          </button>
        ))}
      </div>
      <label className="as-range">
        <span className="as-label">{t('profile.face.presence')}</span>
        <input type="range" min={20} max={100} step={5} value={selected.face.presence} onChange={e => setFace({ presence: Number(e.target.value) })} />
        <span className="as-range-value">{selected.face.presence}%</span>
      </label>
      <span className="as-label">{t('profile.face.life')}</span>
      <Toggle label={t('profile.face.expressions')} sub={t('profile.face.expressionsSub')} on={selected.face.expressions} onToggle={() => setFace({ expressions: !selected.face.expressions })} />
      <Toggle label={t('profile.face.gaze')} sub={t('profile.face.gazeSub')} on={selected.face.gaze} onToggle={() => setFace({ gaze: !selected.face.gaze })} />
      <Toggle label={t('profile.face.voice')} sub={t('profile.face.voiceSub')} on={selected.face.voice} onToggle={() => setFace({ voice: !selected.face.voice })} />
      <Toggle label={t('profile.face.arcs')} sub={t('profile.face.arcsSub')} on={selected.face.arcs} onToggle={() => setFace({ arcs: !selected.face.arcs })} />
    </div>
  );
}

/** The voice studio's two portals, while it is open. */
function forgeHost({ stageEl, forgePanelEl, selected, forgeKind, setForgeOpen, onKept, wear, onVoiceRemoved, designedVersion, tts }: StudioParts) {
  return (
    <ForgeHost
      stageEl={stageEl} panelEl={forgePanelEl} avatarLang={selected.lang} avatarKind={forgeKind} onClose={() => setForgeOpen(false)} onKept={onKept}
      worn={selected.voice?.clone} onWear={wear} onVoiceRemoved={onVoiceRemoved} version={designedVersion}
      onSay={text => withAvatarVoice(selected, () => tts.speak('avatar-studio', text))} onStopSay={() => tts.stop()}
      saying={tts.activeKey === 'avatar-studio' || tts.loadingKey === 'avatar-studio'}
    />
  );
}

/** The workshop's stage: the face, a picture being read, the readout, the switch, the nodes in a ring, the test bar. */
function atelierStage(s: StudioParts) {
  const { t, view, hasFace, forgeOpen, stageFace, previewFigure, custom, cue, setStage, process, setPlayedRead, book, narrow, nodes, node, setNode, stage, setStageEl } = s;
  return (
    <section ref={setStageEl} aria-label={t('avatarStudio.stage')} className={`as-stage${stage.talking ? ' as-talking' : ''}`}>
      {/* Drawn only in the workshop, and not under the forge: its overlay hides the face, and a WebGL
          loop drawing for nobody would share the card with the design talker. It forms again after. */}
      {view === 'atelier' && hasFace && !forgeOpen && <AvatarStage face={stageFace} figure={previewFigure ?? custom.figure} cue={cue} onState={setStage} />}
      {process && <ProcessOverlay view={process} onDone={() => setPlayedRead(process.startedAt)} />}
      {stageHud()}
      {stageReadout(s)}
      {!forgeOpen && book.avatars.length > 1 && stageSwitch(s)}
      {!forgeOpen && !narrow && <AtelierNodes nodes={nodes} open={node} onOpen={setNode} layout="ring" speaking={stage.talking} />}
      {!hasFace && !process && <div className="as-empty">{t('avatarStudio.noFace')}</div>}
      {stage.noWebgl && <div className="as-empty">{t('avatarStudio.noWebgl')}</div>}
      {hasFace && !forgeOpen && (!process || process.spec) && stageBar(s)}
    </section>
  );
}

/** The open node's panel, hidden while the voice studio holds the column. */
function atelierPanel(s: StudioParts) {
  const { t, forgeOpen, setForgePanelEl, nodeIndex, node, selected, setFace, setProcess, change } = s;
  return (
    <section aria-label={t('avatarStudio.controls')} className="as-panel">
      {forgeOpen && <div ref={setForgePanelEl} className="as-forge-slot" />}
      {/* Hidden, never unmounted, while the studio is open: a picture being read into a face finishes. */}
      <div className="as-panel-body" hidden={forgeOpen}>
        {nameField(s)}
        {defaultDeleteRow(s)}

        <div className="as-panel-title">
          <span className="as-node-num">{String(nodeIndex + 1).padStart(2, '0')}</span>
          <span>{t(`avatarStudio.tab.${node}`)}</span>
        </div>

        {/* Kept mounted on the other nodes: a picture being read finishes, and its preview waits there. */}
        <div hidden={node !== 'face'}>
          <FacePicker face={selected.face} onPick={face => setFace({ face })} onProcess={setProcess} />
        </div>
        {/* Not under the forge: its column shows the same catalogue. */}
        {node === 'voice' && !forgeOpen && voicePanel(s)}
        {node === 'desks' && desksPanel(s)}
        {node === 'backdrop' && <BackdropPanel />}
        {node === 'personality' && (
          <PersonalityPanel value={lensOf(selected)} onPick={lens => change(b => patchAvatar(b, selected.id, { lens }))} />
        )}
        {node === 'life' && lifePanel(s)}
      </div>
    </section>
  );
}

export default function AvatarStudioWidget(props: StudioProps) {
  const { t } = useI18n();
  const assistantName = useAssistantName();
  const [book, change] = useAvatarBook();
  const tts = useTextToSpeech();
  const { layers } = useBackground();
  const customFaces = useCustomFaces();

  const board = useActiveDesktop();
  // The avatar being made: the one worn now, at first.
  const [selectedId, setSelectedId] = useState(() => avatarForDesktop(book, getActiveDesktop()?.id ?? null).id);
  const selected: Avatar = book.avatars.find(a => a.id === selectedId) ?? avatarForDesktop(book, null);
  const wornId = avatarForDesktop(book, board?.id ?? null).id;

  const [view, setViewState] = useState<View>(readView);
  const setView = (v: View) => { setViewState(v); keepView(v); };
  const [node, setNode] = useState<AtelierNodeId>('face');
  const [group, setGroup] = useState<MoveGroup>('emotions');
  const [cue, setCue] = useState<StageCue | null>(null);
  const cueN = useRef(0);
  const [stage, setStage] = useState<StageState>({ talking: false, move: null, noWebgl: false });
  const [line, setLine] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => setConfirmRemove(false), [selectedId]);

  // The voice studio: open on the stage, driven from the right column (doc 181 §10).
  const [forgeOpen, setForgeOpen] = useState(false);
  const [designedVersion, setDesignedVersion] = useState(0);
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
  const [forgePanelEl, setForgePanelEl] = useState<HTMLElement | null>(null);
  const voiceLabels = useMadeVoiceLabels(designedVersion);
  // The avatar being made wears a voice made for it, in its language, the moment it is kept or picked.
  const wear = (v: DesignedVoice) => change(b => patchAvatar(b, selected.id, madeVoicePatch(v)));
  const onKept = (v: DesignedVoice) => {
    wear(v);
    setDesignedVersion(n => n + 1);
  };
  const onVoiceRemoved = (name: string) => {
    // Nobody keeps wearing a voice that is gone: main would refuse its name at the next sentence.
    change(b => ({ ...b, avatars: b.avatars.map(a => (a.voice?.clone === name ? { ...a, voice: null } : a)) }));
    setDesignedVersion(n => n + 1);
  };

  // A picture being read into a face: its steps on the stage, then the face read, before it is kept.
  const [process, setProcess] = useState<ProcessView | null>(null);
  // The read whose steps have all been shown: only then do its particles gather.
  const [playedRead, setPlayedRead] = useState<number | null>(null);
  const shownSpec = process?.spec && playedRead === process.startedAt ? process.spec : null;
  const previewFigure = useMemo(() => (shownSpec ? createPortraitFigure(shownSpec) : null), [shownSpec]);
  const stageFace = previewFigure ? { ...selected.face, face: 'face-preview' as const } : selected.face;

  const custom = useCustomFaceFigure(selected.face.face);
  const species: AnimalSpecies | null = isPortraitShape(selected.face.face) ? SPECIES_OF[selected.face.face] ?? null : null;
  // The voice studio opens on the avatar's kind (doc 181 §13.5): a robot face, an animal, else a person.
  const forgeKind: ForgeRegister = isRobotId(selected.face.face) ? 'robot' : species ? 'animal' : 'human';
  const nameOf = (a: Avatar) => avatarDisplayName(a, book, assistantName) || t('avatarStudio.unnamed');
  // Its personality, said as the chat says it: the type, or « no lens ».
  const lensLabel = (lens: MbtiLens) => (lens === 'off' ? t('chat.lensOff') : lens);
  const voiceOf = (a: Avatar) => {
    if (!a.voice) return t('avatarStudio.appVoice');
    if (a.voice.clone) return voiceLabels[a.voice.clone] ?? a.voice.clone;
    return t(`avatarStudio.family.${a.voice.family}`);
  };
  const faceName = (face: string) => {
    if (face === 'none') return t('profile.face.none');
    if (isPortraitShape(face) || isRobotId(face)) return t(`profile.face.${face}`);
    if (isCustomFaceId(face)) return customFaces.faces.find(f => f.id === face)?.name || t('profile.face.mine');
    return face;
  };

  // Wide, or one column when the window is narrow; measured before the first paint, then followed.
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(function measureNarrow() {
    const el = rootRef.current;
    if (!el) return;
    setNarrow(el.clientWidth > 0 && el.clientWidth < NARROW_PX);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < NARROW_PX));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const setFace = (patch: Partial<AiFaceConfig>) => change(b => patchAvatar(b, selected.id, { face: patch }));
  const play = (c: StageAsk) => setCue({ ...c, n: ++cueN.current });
  const say = () => {
    const text = line.trim();
    if (!text) return;
    // Heard in this avatar's voice and language, whichever desktop is shown.
    withAvatarVoice(selected, () => tts.speak('avatar-studio', text));
  };
  /** A new avatar, with this face, opened in the workshop on its face. */
  const make = (face: AiFaceConfig['face']) => {
    let made = '';
    change(b => {
      made = newAvatarId(b);
      return addAvatar(b, { id: made, name: '', face: { ...DEFAULT_AI_FACE, face }, voice: null, lang: null });
    });
    if (made) { setSelectedId(made); setNode('face'); setView('atelier'); }
  };
  const openInAtelier = (id: string) => { setSelectedId(id); setView('atelier'); };
  const remove = () => {
    if (!confirmRemove) { setConfirmRemove(true); return; }
    change(b => removeAvatar(b, selected.id));
    // The book is written at once: the default it now names is the one to show.
    setSelectedId(readAvatarBook().defaultId);
  };
  const step = (by: number) => {
    const i = book.avatars.findIndex(a => a.id === selected.id);
    const next = book.avatars[(i + by + book.avatars.length) % book.avatars.length];
    if (next) setSelectedId(next.id);
  };

  // A group with nothing for this face is not offered (the animal's on a person, the grimaces on an animal).
  const groups = useMemo(() => GROUP_ORDER.filter(g => movesOf(g, species).length > 0), [species]);
  // A person after an animal: back to the emotions, the animal's group is gone.
  const shownGroup: MoveGroup = groups.includes(group) ? group : 'emotions';
  const moves = useMemo(() => movesOf(shownGroup, species), [shownGroup, species]);
  const hasFace = !!previewFigure || (selected.face.face !== 'none' && (!selected.face.face.startsWith('face-') || !!custom.figure));

  // What each node says without being opened.
  const values = nodeValues({ t, selected, book, board, brainOn: layers.has('brain'), faceName, voiceOf, lensLabel });
  const nodes: AtelierNode[] = NODE_ORDER.map(id => ({ id, label: t(`avatarStudio.tab.${id}`), value: values[id] }));
  const nodeIndex = NODE_ORDER.indexOf(node);

  const s: StudioParts = {
    t, book, change, selected, assistantName, view, setView, node, setNode, nameOf, voiceOf, wornId, openInAtelier, make,
    designedVersion, wear, onKept, onVoiceRemoved, setForgeOpen, stage, groups, shownGroup, setGroup, moves, play, line, setLine,
    say, tts, step, confirmRemove, setConfirmRemove, remove, setFace, stageEl, forgePanelEl, forgeKind,
    forgeOpen, hasFace, stageFace, previewFigure, custom, cue, setStage, process, setPlayedRead, setProcess, narrow, nodes, nodeIndex,
    setStageEl, setForgePanelEl,
  };

  return (
    <WidgetShell
      {...props}
      icon="◉"
      title={t('avatarStudio.title').toUpperCase()}
      initW={1180} initH={760} minW={420} minH={420}
      canMaximize
    >
      <div ref={rootRef} className={`as-root${narrow ? ' as-narrow' : ''}`}>
        {studioHeader(s)}

        {view === 'catalogue' && catalogueView(s)}

        {view === 'voices' && voicesView(s)}

        {/* Hidden, never unmounted, on the catalogue: a picture being read finishes, the forge keeps its takes. */}
        <div className="as-atelier" hidden={view !== 'atelier'}>
          {atelierStage(s)}
          {!forgeOpen && narrow && <AtelierNodes nodes={nodes} open={node} onOpen={setNode} layout="grid" speaking={stage.talking} />}

          {/* The open node's panel; the voice studio's while it is open */}
          {atelierPanel(s)}
        </div>
        {forgeOpen && forgeHost(s)}
      </div>
    </WidgetShell>
  );
}
