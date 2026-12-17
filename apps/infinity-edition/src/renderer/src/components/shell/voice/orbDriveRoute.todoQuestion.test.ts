// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Doc 170 §6: a QUESTION about the person's tasks reaches the To-do. No
 * gesture verb starts one, so before this route they all went to the memory
 * chat, which does not read the backlog.
 */
import { describe, it, expect } from 'vitest';
import { todoQuestionRoute } from './orbDriveRoute';
import { TODO_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';

describe('todoQuestionRoute', () => {
  it.each([
    "qu'est-ce que j'ai à faire aujourd'hui",
    'quelles tâches pour aujourd’hui',
    'combien de tâches à trier',
    'what tasks do I have today',
    'how many tasks to triage',
    'qué tareas tengo hoy',
    'cuántas tareas por revisar',
    // The verification pass: how people actually ask (doc 170).
    "qu'est-ce que je dois faire aujourd'hui",
    "j'ai quoi à faire aujourd'hui",
    'quelles sont mes tâches du jour',
    "mes tâches d'aujourd'hui",
    'what is on my plate today',
    'what should I do today',
    'what do I need to do today',
    "what's on my to-do list for today",
    'qué tengo que hacer hoy',
    'cuáles son mis tareas de hoy',
    'what is left to do today',
  ])('« %s » goes to the To-do', (said) => {
    expect(todoQuestionRoute(said)).toEqual({ text: said, appId: TODO_CARTRIDGE_ID, fromAsk: true });
  });

  it.each([
    // The day without a task: the agenda's, the briefing's.
    "qu'est-ce que j'ai aujourd'hui",
    'what do I have today',
    // Not about the backlog at all.
    "c'est quoi une tâche asynchrone",
  ])('« %s » stays where it was', (said) => {
    expect(todoQuestionRoute(said)).toBeNull();
  });

  it('a second clause that leaves the machine keeps the assistant route', () => {
    expect(todoQuestionRoute("qu'est-ce que j'ai à faire aujourd'hui et envoie-le à Léa")).toBeNull();
  });
});
