// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarStudioWidget.test.tsx — the Avatar Studio (doc 181 §1, §4-§5, §11): it
 * opens on the catalogue; a model becomes an avatar opened in the workshop; a
 * face picked lands on the avatar being made and on no other; the last avatar
 * cannot go; the nodes say each setting and open its panel; the test bar hands
 * the stage what to play.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import type { StageCue } from './avatarStudio/AvatarStage';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
// Keys, not English: the assertions name the string they mean. One `t` for the whole file.
vi.mock('../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});
vi.mock('../../hooks/useAssistantName', () => ({ useAssistantName: () => 'Irina' }));
// The stage draws with WebGL; here it only reports the cue it was handed.
const cues: StageCue[] = [];
vi.mock('./avatarStudio/AvatarStage', () => ({
  AvatarStage: ({ cue }: { cue: StageCue | null }) => { if (cue && cues[cues.length - 1] !== cue) cues.push(cue); return <div data-testid="avatar-stage" />; },
}));
// The voice: what the speaking path would read at the moment `speak` is called.
const heard: string[] = [];
vi.mock('./chat/useTextToSpeech', async () => {
  const { speakingFamily } = await import('./chat/avatarVoice');
  const tts = { available: true, speak: () => { heard.push(speakingFamily()); }, stop: () => {} };
  return { useTextToSpeech: () => tts };
});
vi.mock('./avatarStudio/FaceThumb', () => ({
  FaceThumb: () => <span />, FaceThumbById: ({ face }: { face: string }) => <span data-face={face} />,
}));

import AvatarStudioWidget from './AvatarStudioWidget';
import { readAvatarBook } from '../../theme/useAvatars';
import { __resetCustomFacesForTests } from '../../theme/useCustomFaces';
import { publishActiveDesktop, __resetActiveDesktopForTests } from '../../lib/activeDesktop';

const shell = { id: 'avatar-studio', zIndex: 1, onClose: vi.fn(), onFocus: vi.fn() } as unknown as React.ComponentProps<typeof AvatarStudioWidget>;

const catalogue = () => screen.getByRole('listbox', { name: 'avatarStudio.catalogue' });
const toAtelier = () => fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.view.atelier' }));
const toCatalogue = () => fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.view.catalogue' }));
const openNode = (id: string) => fireEvent.click(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: new RegExp(`avatarStudio\\.tab\\.${id}`) }));
/** A blank avatar from the catalogue: it opens in the workshop. */
const makeNew = () => fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.new/ }));
/** Names the avatar open in the workshop. */
const nameIt = (name: string) => fireEvent.change(screen.getByRole('textbox', { name: 'avatarStudio.name' }), { target: { value: name } });

beforeEach(() => {
  localStorage.clear();
  cues.length = 0;
  heard.length = 0;
  __resetCustomFacesForTests();
  __resetActiveDesktopForTests();
  localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'mei' }));
});
afterEach(() => cleanup());

describe('AvatarStudioWidget — the catalogue', () => {
  it('opens on the catalogue: the first avatar wears the face of before, is named after the assistant, and is picked', () => {
    render(<AvatarStudioWidget {...shell} />);
    expect(screen.getByRole('button', { name: 'avatarStudio.view.catalogue' })).toHaveAttribute('aria-pressed', 'true');
    const first = within(catalogue()).getAllByRole('option')[0]!;
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveTextContent('Irina');
    expect(first.querySelector('[data-face]')?.getAttribute('data-face')).toBe('mei');
    // The stage is not drawn on the catalogue: no WebGL loop for a hidden screen.
    expect(screen.queryByTestId('avatar-stage')).toBeNull();
  });

  it('« Voice studio » leads to the Voices screen, and the studio opens on it next time', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.voices\.studio/ }));
    expect(screen.getByRole('button', { name: 'avatarStudio.view.voices' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('listbox', { name: 'avatarStudio.catalogue' })).toBeNull();
    cleanup();
    render(<AvatarStudioWidget {...shell} />);
    expect(screen.getByRole('button', { name: 'avatarStudio.view.voices' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a category shows its own cards', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.cat\.animals/ }));
    const faces = within(catalogue()).getAllByRole('option').map(o => o.querySelector('[data-face]')?.getAttribute('data-face'));
    expect(faces).toEqual(['kitten', 'shepherd', 'labrador', 'bear', 'leo']);
  });

  it('the search finds a card by its name, case and accents aside', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'avatarStudio.search' }), { target: { value: 'IRÍNA' } });
    const found = within(catalogue()).getAllByRole('option');
    expect(found).toHaveLength(1);
    expect(found[0]).toHaveTextContent('Irina');
    fireEvent.change(screen.getByRole('searchbox', { name: 'avatarStudio.search' }), { target: { value: 'nobody' } });
    expect(screen.getByText('avatarStudio.noMatch')).toBeInTheDocument();
  });

  it('a model becomes a new avatar wearing its face, opened in the workshop', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.click(within(catalogue()).getByRole('option', { name: /profile\.face\.leo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.createFrom' }));
    expect(readAvatarBook().avatars.map(a => a.face.face)).toEqual(['mei', 'leo']);
    expect(screen.getByRole('button', { name: 'avatarStudio.view.atelier' })).toHaveAttribute('aria-pressed', 'true');
    const animals = screen.getByRole('radiogroup', { name: 'profile.card.animals' });
    expect(within(animals).getByRole('radio', { name: 'profile.face.leo' })).toHaveAttribute('aria-checked', 'true');
  });

  // Doc 181 §12: the robots, a category of their own; one becomes an avatar and is drawn on the stage.
  it('the Robots category lists the shipped robots, and one becomes an avatar the stage draws', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.cat\.robots/ }));
    const faces = within(catalogue()).getAllByRole('option').map(o => o.querySelector('[data-face]')?.getAttribute('data-face'));
    expect(faces).toEqual(['robot-rouage', 'robot-boulon', 'robot-pixel', 'robot-vapeur']);
    fireEvent.click(within(catalogue()).getByRole('option', { name: /profile\.face\.robot-pixel/ }));
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.createFrom' }));
    expect(readAvatarBook().avatars.map(a => a.face.face)).toEqual(['mei', 'robot-pixel']);
    // A robot is a face: the stage draws it, and its node says its name.
    expect(screen.getByTestId('avatar-stage')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: /avatarStudio\.tab\.face/ })).toHaveTextContent('profile.face.robot-pixel');
  });

  it('a desktop switch gives that desktop to the avatar picked, not to the one open, and takes it back', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'work', name: 'Work' }] });
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    nameIt('Bea');
    toCatalogue();
    makeNew();
    nameIt('Cid');
    const bea = readAvatarBook().avatars.find(a => a.name === 'Bea')!.id;
    toCatalogue();
    // Cid is the one open in the workshop; Bea is the card picked.
    fireEvent.click(within(catalogue()).getByRole('option', { name: /Bea/ }));
    const desks = () => within(screen.getByRole('group', { name: 'avatarStudio.tab.desks' }));
    fireEvent.click(desks().getByRole('switch', { name: /^Work/ }));
    expect(readAvatarBook().byDesktop).toEqual({ work: bea });
    expect(desks().getByRole('switch', { name: /^Work/ })).toHaveAttribute('aria-checked', 'true');
    // The shown desktop is marked, and a second desktop goes to her too.
    fireEvent.click(desks().getByRole('switch', { name: /avatarStudio\.shown/ }));
    expect(readAvatarBook().byDesktop).toEqual({ work: bea, main: bea });
    fireEvent.click(desks().getByRole('switch', { name: /^Work/ }));
    expect(readAvatarBook().byDesktop).toEqual({ main: bea });
  });

  // Field 2026-10-28: ticked and locked on every free desktop, the default avatar could be unticked nowhere.
  it('the default avatar: its own row is on, and every desktop switch turns on and off', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }] });
    render(<AvatarStudioWidget {...shell} />);
    const desks = () => within(screen.getByRole('group', { name: 'avatarStudio.tab.desks' }));
    expect(desks().getByRole('switch', { name: /avatarStudio\.deskRows\.others/ })).toHaveAttribute('aria-checked', 'true');
    expect(desks().getByRole('switch', { name: /avatarStudio\.deskRows\.others/ })).toBeDisabled();
    const main = () => desks().getByRole('switch', { name: /avatarStudio\.shown/ });
    expect(main()).toHaveAttribute('aria-checked', 'false');
    expect(main()).toBeEnabled();
    const irina = readAvatarBook().avatars[0]!.id;
    fireEvent.click(main());
    expect(readAvatarBook().byDesktop).toEqual({ main: irina });
    fireEvent.click(main());
    expect(readAvatarBook().byDesktop).toEqual({});
  });

  it('the « every other desktop » row of another avatar makes it the default', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }] });
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    nameIt('Bea');
    toCatalogue();
    fireEvent.click(within(catalogue()).getByRole('option', { name: /Bea/ }));
    const others = () => within(screen.getByRole('group', { name: 'avatarStudio.tab.desks' })).getByRole('switch', { name: /avatarStudio\.deskRows\.others/ });
    expect(others()).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(others());
    expect(readAvatarBook().defaultId).toBe(readAvatarBook().avatars.find(a => a.name === 'Bea')!.id);
    expect(others()).toBeDisabled();
  });

  it('a double click opens a card: an avatar in the workshop, a model as a new avatar there', () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.doubleClick(within(catalogue()).getAllByRole('option')[0]!);
    expect(screen.getByRole('button', { name: 'avatarStudio.view.atelier' })).toHaveAttribute('aria-pressed', 'true');
    expect(readAvatarBook().avatars).toHaveLength(1);
    toCatalogue();
    fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.cat\.robots/ }));
    fireEvent.doubleClick(within(catalogue()).getAllByRole('option')[0]!);
    expect(screen.getByRole('button', { name: 'avatarStudio.view.atelier' })).toHaveAttribute('aria-pressed', 'true');
    expect(readAvatarBook().avatars.map(a => a.face.face)).toEqual(['mei', 'robot-rouage']);
  });

  it('a flag in the selection sets the language of the avatar picked', () => {
    render(<AvatarStudioWidget {...shell} />);
    const langs = within(screen.getByRole('radiogroup', { name: 'avatarStudio.lang' }));
    fireEvent.click(langs.getByRole('radio', { name: 'Deutsch' }));
    expect(readAvatarBook().avatars[0]!.lang).toBe('de');
    expect(langs.getByRole('radio', { name: 'Deutsch' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(langs.getByRole('radio', { name: 'avatarStudio.appLang' }));
    expect(readAvatarBook().avatars[0]!.lang).toBeNull();
  });
});

describe('AvatarStudioWidget — the workshop', () => {
  it('a new avatar is made, shown, and a face picked lands on it alone', () => {
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    expect(readAvatarBook().avatars).toHaveLength(2);
    // No face yet: the stage says so.
    expect(screen.getByText('avatarStudio.noFace')).toBeInTheDocument();
    const faces = screen.getByRole('radiogroup', { name: 'profile.card.animals' });
    fireEvent.click(within(faces).getByRole('radio', { name: 'profile.face.leo' }));
    expect(readAvatarBook().avatars.map(a => a.face.face)).toEqual(['mei', 'leo']);
  });

  it('the nodes say each setting without being opened, and one click opens its panel', () => {
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    const nodes = within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getAllByRole('button');
    expect(nodes.map(n => n.textContent)).toEqual([
      '01avatarStudio.tab.faceprofile.face.mei',
      '02avatarStudio.tab.lifeavatarStudio.lifeValue',
      '03avatarStudio.tab.backdropavatarStudio.node.off',
      '04avatarStudio.tab.voiceavatarStudio.appVoice',
      '05avatarStudio.tab.desksavatarStudio.isDefault',
      '06avatarStudio.tab.personalitychat.lensOff',
    ]);
    expect(nodes[0]).toHaveAttribute('aria-pressed', 'true');
    openNode('desks');
    expect(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: /avatarStudio\.tab\.desks/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('avatarStudio.noDesktops')).toBeInTheDocument();
  });

  // Doc 181 §13.7: the chat's lens, given to the avatar as its personality.
  it('the Personality node gives the avatar being made a lens, and the node says it', () => {
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    const made = readAvatarBook().avatars[1]!.id;
    openNode('personality');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'chat.lensTitle' })).getByRole('radio', { name: 'INTJ' }));
    expect(readAvatarBook().avatars.find(a => a.id === made)?.lens).toBe('INTJ');
    expect(readAvatarBook().avatars.find(a => a.id !== made)?.lens).toBeUndefined();
    expect(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: /avatarStudio\.tab\.personality/ })).toHaveTextContent('INTJ');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'chat.lensTitle' })).getByRole('radio', { name: 'chat.lensOff' }));
    expect(readAvatarBook().avatars.find(a => a.id === made)?.lens).toBe('off');
  });

  it('‹ › walk through the avatars in the book’s order, without the catalogue, and wrap', () => {
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    nameIt('Bea');
    toCatalogue();
    makeNew();
    nameIt('Cid');
    // Three avatars, so « previous » and « next » cannot land on the same one.
    const name = () => screen.getByRole('textbox', { name: 'avatarStudio.name' });
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.prev' }));
    expect(name()).toHaveValue('Bea');
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.next' }));
    expect(name()).toHaveValue('Cid');
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.next' }));
    expect(name()).toHaveAttribute('placeholder', 'Irina');
  });

  it('the last avatar cannot be deleted; another one asks once, then goes', () => {
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    expect(screen.getByRole('button', { name: 'avatarStudio.delete' })).toBeDisabled();
    toCatalogue();
    makeNew();
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.delete' }));
    expect(readAvatarBook().avatars).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.deleteConfirm' }));
    expect(readAvatarBook().avatars).toHaveLength(1);
    // The default it now names is the one shown.
    expect(screen.getByRole('textbox', { name: 'avatarStudio.name' })).toHaveAttribute('placeholder', 'Irina');
  });

  it('the test bar hands the stage each move, the same one twice as two cues', () => {
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    const bar = screen.getByRole('toolbar', { name: 'avatarStudio.moveBar' });
    fireEvent.click(within(bar).getByRole('button', { name: 'avatarStudio.moves.smile' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'avatarStudio.moves.smile' }));
    fireEvent.click(within(bar).getByRole('button', { name: /avatarStudio\.wake/ }));
    expect(cues.map(c => (c.kind === 'move' ? c.id : c.kind))).toEqual(['smile', 'smile', 'wake']);
    // A person has no ears to perk.
    expect(within(bar).queryByRole('button', { name: 'avatarStudio.moves.earsPerk' })).toBeNull();
  });

  it('on an animal, only what means something on it, and its own moves a tab away', () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'kitten' }));
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    const groups = screen.getByRole('tablist', { name: 'avatarStudio.moveGroups' });
    const bar = screen.getByRole('toolbar', { name: 'avatarStudio.moveBar' });
    // A cat has a way of showing joy (a slow blink), none of showing contempt.
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.joy' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'avatarStudio.moves.contempt' })).toBeNull();
    fireEvent.click(within(groups).getByRole('tab', { name: 'avatarStudio.group.animal' }));
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.purr' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.earDance' })).toBeInTheDocument();
    // No person's grimaces on a cat.
    expect(within(groups).queryByRole('tab', { name: 'avatarStudio.group.grimaces' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'avatarStudio.moves.pant' })).toBeNull();
  });

  it('the moves come by group: the emotions first, the gestures a tab away, no animal tab for a person', () => {
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    const groups = screen.getByRole('tablist', { name: 'avatarStudio.moveGroups' });
    const bar = screen.getByRole('toolbar', { name: 'avatarStudio.moveBar' });
    expect(within(groups).getByRole('tab', { name: 'avatarStudio.group.emotions' })).toHaveAttribute('aria-selected', 'true');
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.fear' })).toBeInTheDocument();
    expect(within(groups).queryByRole('tab', { name: 'avatarStudio.group.animal' })).toBeNull();
    fireEvent.click(within(groups).getByRole('tab', { name: 'avatarStudio.group.gestures' }));
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.nod' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'avatarStudio.moves.fear' })).toBeNull();
    fireEvent.click(within(groups).getByRole('tab', { name: 'avatarStudio.group.scenes' }));
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.laugh' })).toBeInTheDocument();
    fireEvent.click(within(groups).getByRole('tab', { name: 'avatarStudio.group.grimaces' }));
    expect(within(bar).getByRole('button', { name: 'avatarStudio.moves.crossEyes' })).toBeInTheDocument();
  });

  it('making another avatar the default changes which one a desktop without its own wears', () => {
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.makeDefault' }));
    const book = readAvatarBook();
    expect(book.defaultId).toBe(book.avatars[1]?.id);
  });

  it('the Desktops node gives a desktop to the avatar being made, and takes it back', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'work', name: 'Work' }] });
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    const made = readAvatarBook().avatars[1]!.id;
    openNode('desks');
    const work = screen.getByRole('switch', { name: /Work/ });
    fireEvent.click(work);
    expect(readAvatarBook().byDesktop).toEqual({ work: made });
    expect(screen.getByRole('switch', { name: /Work/ })).toHaveAttribute('aria-checked', 'true');
    // The node says it without being opened.
    expect(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: /avatarStudio\.tab\.desks/ })).toHaveTextContent('Work');
    fireEvent.click(screen.getByRole('switch', { name: /Work/ }));
    expect(readAvatarBook().byDesktop).toEqual({});
  });

  it('a voice picked in the Voice node is the avatar’s, and « Say » speaks in it whichever desktop is shown', () => {
    localStorage.setItem('mnemo:tts_engine', 'system');
    render(<AvatarStudioWidget {...shell} />);
    makeNew();
    openNode('voice');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'avatarStudio.voice' })).getByRole('radio', { name: 'avatarStudio.family.local' }));
    expect(readAvatarBook().avatars[1]?.voice).toMatchObject({ family: 'local' });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'avatarStudio.lang' })).getByRole('radio', { name: /Español/ }));
    expect(readAvatarBook().avatars[1]?.lang).toBe('es');
    // The new avatar has no face: pick one so the stage and its bar show.
    openNode('face');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'profile.card.face' })).getByRole('radio', { name: 'profile.face.kofi' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'avatarStudio.say' }), { target: { value: 'Hola' } });
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.say' }));
    expect(heard).toEqual(['local']);
  });

  // Doc 181 §10.4: the face's WebGL would draw for nobody under the forge, next to the design talker.
  it('the face leaves the stage while the voice forge is open, and comes back when it closes', async () => {
    render(<AvatarStudioWidget {...shell} />);
    toAtelier();
    expect(screen.getByTestId('avatar-stage')).toBeTruthy();
    openNode('voice');
    fireEvent.click(await screen.findByText(/avatarStudio\.forge\.create/));
    expect(screen.queryByTestId('avatar-stage')).toBeNull();
    expect(screen.getByTestId('voice-forge-stage')).toBeTruthy();
    // The nodes go with the face: the forge has the stage.
    expect(screen.queryByRole('group', { name: 'avatarStudio.nodes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.forge.close' }));
    expect(screen.getByTestId('avatar-stage')).toBeTruthy();
    expect(screen.queryByTestId('voice-forge-stage')).toBeNull();
  });

  // Doc 181 §13.5: the voice studio opens on the avatar's kind.
  it('a robot avatar opens the forge on the robot register, with no gender to pick', async () => {
    const door = window.mnemo.tts as unknown as Record<'designStatus', ReturnType<typeof vi.fn>>;
    const status = door.designStatus.getMockImplementation();
    door.designStatus.mockResolvedValue({ success: true, data: { engine: true, model: true, resident: null } });
    try {
      render(<AvatarStudioWidget {...shell} />);
      fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.cat\.robots/ }));
      fireEvent.doubleClick(within(catalogue()).getAllByRole('option')[0]!);
      openNode('voice');
      fireEvent.click(await screen.findByText(/avatarStudio\.forge\.create/));
      expect(await screen.findByRole('radio', { name: 'avatarStudio.forge.registers.robot' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.queryByRole('group', { name: 'avatarStudio.forge.group.gender' })).toBeNull();
      expect(screen.getByRole('group', { name: 'avatarStudio.forge.group.machine' })).toBeTruthy();
    } finally {
      door.designStatus.mockImplementation(status ?? (async () => ({ success: true })));
    }
  });

  // Doc 181 §13.3: the forge opened from the Voices screen, the first door to it from outside the workshop.
  it('« Create a voice » on the Voices screen opens the workshop on the Voice node, forge open', async () => {
    render(<AvatarStudioWidget {...shell} />);
    fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.voices\.studio/ }));
    fireEvent.click(await screen.findByRole('button', { name: /avatarStudio\.forge\.create/ }));
    expect(screen.getByRole('button', { name: 'avatarStudio.view.atelier' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/avatarStudio\.tab\.voice/, { selector: '.as-crumb' })).toBeTruthy();
    expect(screen.getByTestId('voice-forge-stage')).toBeTruthy();
    expect(screen.queryByTestId('avatar-stage')).toBeNull();
  });

  // Doc 181 §10.6: picking a take did nothing on its own; one click on « Use » keeps it AND the avatar wears it.
  it('« Use » on a take: the avatar wears it at once, and the forge makes it speak through the clone', async () => {
    const door = window.mnemo.tts as unknown as Record<'designStatus' | 'designTake' | 'designKeep', ReturnType<typeof vi.fn>>;
    const status = door.designStatus.getMockImplementation();
    const takeImpl = door.designTake.getMockImplementation();
    let n = 0;
    door.designStatus.mockResolvedValue({ success: true, data: { engine: true, model: true, resident: null } });
    door.designTake.mockImplementation(async () => {
      n += 1;
      return { success: true, data: { id: `t${n}`, wavBase64: '', seconds: 7, ms: 900, seed: n, cold: false, instruct: 'female' } };
    });
    door.designKeep.mockResolvedValueOnce({ success: true, data: { name: 'femme-1', label: 'Femme 1', lang: 'es', instruct: 'female', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T00:00:00.000Z', favorite: false } });
    try {
      render(<AvatarStudioWidget {...shell} />);
      toAtelier();
      openNode('voice');
      fireEvent.click(await screen.findByText(/avatarStudio\.forge\.create/));
      fireEvent.click(await screen.findByRole('button', { name: 'avatarStudio.forge.trait.gender.female' }));
      fireEvent.click(screen.getByRole('button', { name: /avatarStudio\.forge\.go/ }));
      const use = await screen.findAllByRole('button', { name: /avatarStudio\.forge\.use/ });
      fireEvent.click(use[0]!);
      await vi.waitFor(() => expect(readAvatarBook().avatars[0]?.voice).toEqual({ family: 'local', localEngine: 'qwen3', clone: 'femme-1' }));
      expect(readAvatarBook().avatars[0]?.lang).toBe('es');
      expect(door.designKeep).toHaveBeenLastCalledWith('t1', 'avatarStudio.forge.trait.gender.female 1');
      fireEvent.click(await screen.findByRole('button', { name: /avatarStudio\.say/ }));
      expect(heard).toEqual(['local']);
    } finally {
      door.designStatus.mockImplementation(status ?? (async () => ({ success: true })));
      door.designTake.mockImplementation(takeImpl ?? (async () => ({ success: true })));
    }
  });

  // Doc 181 §10.3: nobody keeps wearing a voice that is gone (main would refuse its name).
  it('a made voice removed in the Voice node leaves every avatar that wore it, and the node shows its label', async () => {
    const list = window.mnemo.tts.designList as unknown as ReturnType<typeof vi.fn>;
    const iris = { name: 'iris-1', label: 'Iris', lang: 'fr', instruct: 'female', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T00:00:00.000Z', favorite: false };
    list.mockResolvedValue({ success: true, data: [iris] });
    try {
      render(<AvatarStudioWidget {...shell} />);
      toAtelier();
      openNode('voice');
      fireEvent.click(await screen.findByRole('radio', { name: /Iris/ }));
      expect(readAvatarBook().avatars[0]?.voice).toEqual({ family: 'local', localEngine: 'qwen3', clone: 'iris-1' });
      // The label, not the file name the avatar wears.
      await vi.waitFor(() => expect(within(screen.getByRole('group', { name: 'avatarStudio.nodes' })).getByRole('button', { name: /avatarStudio\.tab\.voice/ })).toHaveTextContent('Iris'));
      fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.forge.remove' }));
      fireEvent.click(screen.getByRole('button', { name: 'avatarStudio.forge.removeConfirm' }));
      await vi.waitFor(() => expect(readAvatarBook().avatars[0]?.voice).toBeNull());
    } finally {
      list.mockResolvedValue({ success: true, data: [] });
    }
  });
});
