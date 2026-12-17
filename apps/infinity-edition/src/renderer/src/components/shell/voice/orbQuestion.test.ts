// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbQuestion: a short reply to the orb's own closing question carries that
 * question (field 2026-11-25 15:15, LFM3 1.7B lost « tu veux voir tes tâches ? »).
 */
import { describe, it, expect } from 'vitest';
import { answeredOrbQuestion, closingQuestion, dayRouteText, isCommand, isRefusal, openOrbQuestion } from './orbQuestion';
import { routeDayContext } from '../../widgets/chat/dayContext';

// The orb's answer of a field turn, names and agenda replaced.
const OFFER = "Salut Alex, je suis Irina et je regarde ton agenda. Tu as une réunion d'équipe demain à 14h30, et tu as aussi deux tâches dues, la mise à jour du site et des retouches photo pour Léa. Tu veux que je te montre les détails de tes tâches ouvertes ou de ta liste ?";
const ASKED = 'Tu veux que je te montre les détails de tes tâches ouvertes ou de ta liste ?';
const history = [
  { role: 'user', content: "Salut Rina, comment tu vas aujourd'hui?" },
  { role: 'mnemosyne', content: OFFER },
];

describe('closingQuestion', () => {
  it('returns the last sentence when it is a question', () => {
    expect(closingQuestion(OFFER)).toBe(ASKED);
  });

  it('returns null when the answer closes on a statement', () => {
    expect(closingQuestion('Tu veux du café ? Je te le prépare.')).toBeNull();
    expect(closingQuestion('')).toBeNull();
  });
});

describe('answeredOrbQuestion', () => {
  it('carries the question to a short reply, as Whisper heard it', () => {
    expect(answeredOrbQuestion('Oui, montre-moi.', history)).toBe(ASKED);
    expect(answeredOrbQuestion('Oui, mon trop mal est là.', history)).toBe(ASKED);
  });

  it('leaves a long sentence alone: it is a new topic', () => {
    const long = "Non attends, je voulais plutôt te parler du film qu'on a monté hier soir pour le site";
    expect(answeredOrbQuestion(long, history)).toBeNull();
  });

  it('leaves a question back alone', () => {
    expect(answeredOrbQuestion("Tu m'entends ?", history)).toBeNull();
  });

  it('needs the last line to be the orb, ending on a question', () => {
    expect(answeredOrbQuestion('Oui.', [])).toBeNull();
    expect(answeredOrbQuestion('Oui.', [{ role: 'user', content: 'Tu veux ?' }])).toBeNull();
    expect(answeredOrbQuestion('Oui.', [{ role: 'assistant', content: 'Voilà tes tâches.' }])).toBeNull();
  });

  it('turns the day detail on for the field reply, which alone did not', () => {
    expect(routeDayContext('Oui, montre-moi.').wanted).toBe(false);
    expect(routeDayContext(`${ASKED}\nOui, montre-moi.`).wanted).toBe(true);
  });
});

describe('openOrbQuestion: what Whisper is told before the reply', () => {
  it('is the orb\'s closing question while it waits for the answer', () => {
    expect(openOrbQuestion(history)).toBe(ASKED);
  });

  it('is nothing once the person spoke, or when the orb closed on a statement', () => {
    expect(openOrbQuestion([...history, { role: 'user', content: 'Oui.' }])).toBeNull();
    expect(openOrbQuestion([{ role: 'assistant', content: 'Voilà tes tâches.' }])).toBeNull();
    expect(openOrbQuestion([])).toBeNull();
  });
});

describe('closingQuestion on the shapes the field produced (verifier pass 2026-11-25)', () => {
  it('a dot inside a number or a file name is no sentence end', () => {
    expect(closingQuestion('Il est 14.30, tu veux un rappel ?')).toBe('Il est 14.30, tu veux un rappel ?');
    expect(closingQuestion('Je regarde. Tu veux que je creuse useLicensed.ts ?')).toBe('Tu veux que je creuse useLicensed.ts ?');
  });

  it('a question followed by a quote, a bracket, markdown or an emoji is still the closing question', () => {
    expect(closingQuestion('Bien. On regarde « ta liste ? »')).toBe('On regarde « ta liste ?');
    expect(closingQuestion('Voilà. Tu veux la suite ? 😊')).toBe('Tu veux la suite ?');
    expect(closingQuestion('Voilà. **Tu veux la suite ?**')).toBe('**Tu veux la suite ?');
  });

  it('full-width and Arabic question marks count, and a full-width stop ends a sentence', () => {
    expect(closingQuestion('我看了你的日程。要我显示你的任务吗？')).toBe('要我显示你的任务吗？');
    expect(closingQuestion('هذه مهامك. هل تريد أن أعرضها؟')).toBe('هل تريد أن أعرضها؟');
  });
});

describe('answeredOrbQuestion in a script without spaces, and a question back', () => {
  const zh = [{ role: 'assistant', content: '要我显示你的任务吗？' }];
  it('a short Chinese reply carries the question; a long one does not', () => {
    expect(answeredOrbQuestion('好的，显示吧。', zh)).toBe('要我显示你的任务吗？');
    expect(answeredOrbQuestion('不用了，我想先听听今天下午开会的时候大家都说了些什么内容', zh)).toBeNull();
  });

  it('a full-width question back is not the answer', () => {
    expect(answeredOrbQuestion('你听得到吗？', zh)).toBeNull();
  });

  it('Whisper gets nothing once the person spoke, even when their line ends on a question', () => {
    expect(openOrbQuestion([...history, { role: 'user', content: "Tu m'entends ?" }])).toBeNull();
  });
});

describe("Tony's decisions of 2026-11-25: orders, refusals, the typed chat", () => {
  it('an order is a new request, not the answer; accepting an offer is not an order', () => {
    for (const order of ['Ouvre Atlas.', 'Raconte-moi une blague', 'Mets de la musique.', 'Open the agenda', 'Abre la agenda']) {
      expect(isCommand(order)).toBe(true);
      expect(answeredOrbQuestion(order, history)).toBeNull();
    }
    for (const reply of ['Oui, montre-moi.', 'Montre-moi la liste.', 'Lis-les.', 'Dis-moi.', 'Vas-y.', 'Ouverte.']) {
      expect(isCommand(reply)).toBe(false);
    }
    expect(answeredOrbQuestion('Montre-moi la liste.', history)).toBe(ASKED);
  });

  it('a refusal keeps the question in the history but does not load the day detail', () => {
    for (const no of ['Non merci.', 'Non, pas maintenant.', 'Plus tard.', 'Laisse tomber.', 'Not now.', 'Ahora no.']) {
      expect(isRefusal(no)).toBe(true);
      expect(answeredOrbQuestion(no, history)).toBe(ASKED);
      expect(dayRouteText(no, history)).toEqual({ text: no, answered: null });
      expect(routeDayContext(dayRouteText(no, history).text).wanted).toBe(false);
    }
    expect(isRefusal('Nonante.')).toBe(false);
  });

  it('a yes is routed with the question in front, for the orb and the typed chat alike', () => {
    expect(dayRouteText('Oui, montre-moi.', history)).toEqual({ text: `${ASKED}\nOui, montre-moi.`, answered: ASKED });
    // The typed chat's history: role 'mnemosyne' for the assistant's lines.
    const chat = [{ role: 'user', content: 'Salut' }, { role: 'mnemosyne', content: 'Salut Tony. Tu veux voir tes tâches ?' }];
    expect(routeDayContext(dayRouteText('oui', chat).text).wanted).toBe(true);
    expect(dayRouteText('Ouvre Atlas', chat)).toEqual({ text: 'Ouvre Atlas', answered: null });
  });
});
