// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import StepWelcome from './steps/StepWelcome';
import StepIdentity from './steps/StepIdentity';
import StepGit from './steps/StepGit';
import StepEmbedding from './steps/StepEmbedding';
import StepLlm from './steps/StepLlm';
import StepVoice from './steps/StepVoice';
import StepVision from './steps/StepVision';
import StepDocuments from './steps/StepDocuments';
import StepGestures from './steps/StepGestures';
import StepSpines from './steps/StepSpines';
import StepVaultWorkspace from './steps/StepVaultWorkspace';
import StepVaultProtection from './steps/StepVaultProtection';
import StepEnterpriseHandover from './steps/StepEnterpriseHandover';
import StepAvatar from './steps/StepAvatar';
import OnboardingOrb from './OnboardingOrb';
import OnboardingAvatar from './OnboardingAvatar';
import TourBanner from './TourBanner';
import { stepsColumnWidth, useAvatarPanelShown } from './onboardingAvatarPanel';
import OnboardingRail from './OnboardingRail';
import ObsidianStage from './ObsidianStage';
import NotesSourcesStage from './NotesSourcesStage';
import ModelQueueDrawer from './ModelQueueDrawer';
import DownloadRecap from './DownloadRecap';
import { launchPlans, pendingPlans, type PlannedDownload } from './modelDownloadQueue';
import { getWorkPrefs, patchWorkPrefs } from '../shell/workCardPrefsStore';
import VoiceStage from './VoiceStage';
import VisionStage from './VisionStage';
import DocumentsStage from './DocumentsStage';
import GesturesStage from './GesturesStage';
import SpinesStage from './SpinesStage';
import AppsStage from './AppsStage';
import EnterpriseStage from './EnterpriseStage';
import AgentStage from './AgentStage';
import { hasDevProfile } from './steps/enterpriseTrack';
import { useI18n, setLang, type LangCode } from '../../i18n/useI18n';
import AgentProposalCard, { type AgentProposal } from './AgentProposalCard';
import { planForWizard } from './agentPlan';
import { tourAiPatch, tourPatch, tourStart } from '../../lib/onboardingTour';
import { forgetAssistantName } from '../../hooks/useAssistantName';
import { tourLlmModel } from './tourModel';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { getFullscreenWidgetId, setBoardCovered } from '../canvas/canvasPan';
import { requestWidgetMode } from '../../lib/keybindings';

export type OnboardingProfile = {
  userName?: string;             // How to call the user (used in system prompt)
  obsidianUser?: boolean;      // Declared Obsidian user on the welcome screen
  affineUser?: boolean;        // Coming from AFFiNE (usage step)
  notionUser?: boolean;        // Coming from Notion (usage step)
  logseqUser?: boolean;        // Coming from Logseq (usage step)
  graphifyUser?: boolean;      // A developer who uses graphify (usage step, doc 208 §5.11)
  /**
   * Declared on the welcome screen: this install is going into an organisation
   * that runs its own model server (doc 97). Read by StepLlm, which then opens
   * on the self-hosted rail instead of somebody else's cloud.
   *
   * Deliberately NOT written to profile.json: nothing would read it there, and
   * a field no code reads is the `watchFolders` mistake — a setting that looks
   * like a feature and does nothing.
   */
  enterprise?: boolean;
  identity: string[];          // Multi-selection ordered by priority
  gitProvider?: 'github' | 'gitlab' | 'gitbook' | null;
  gitRepo?: string;
  projectPath?: string;
  workspaceRepos?: string[];   // All git repo URLs (not just first)
  workspaceFolders?: string[]; // All local folder paths (not just first)
  embedding: 'irina-vertex' | 'local';
  /** The embedding model actually chosen and present on disk (undefined = skipped). */
  embedModel?: string;
  aiName: string;              // Name of the AI (default: 'Mnemosyne')
  llmModel: string;            // LLM model id (e.g. 'gemini', 'gpt4o', 'llama3-8b-q4')
  llmApiKey?: string;          // API key for cloud LLM (stored encrypted)
  voiceEnabled?: boolean;
  voiceEngine?: 'system' | 'elevenlabs' | 'local';
  elevenLabsKey?: string;
  elevenLabsVoiceId?: string;
  localTtsVoiceId?: string;
  systemVoiceURI?: string;
  spinePreferences: {
    primary: string[];
    custom: string[];
  };
  vaultName: string;
  vaultRootPath?: string;      // Absolute path to the vault workspace root
  soulEnabled?: boolean;
  soulJson?: string | null;
  soulFileName?: string | null;
  customVaults?: { displayName: string; icon: string; color: string }[];
};

// Optional steps = can be deferred to later
const OPTIONAL_STEPS = ['git', 'embedding', 'documents', 'vision', 'gestures'] as const;
// 'protection' comes LAST and on purpose: vaults have to exist before they can be
// offered, and the choice is the least urgent thing on this list — nobody should meet
// a privacy screen before they have met the product.
// 'handover' runs after it, on the enterprise track only: it reports the install
// that was just described, so it cannot be anywhere but the end.
const STEPS = ['welcome', 'identity', 'git', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'vault', 'protection', 'avatar', 'handover'] as const;
type Step = typeof STEPS[number];

/**
 * The steps THIS install actually runs, in order.
 *
 * Navigation used to be index arithmetic over the constant list — `goTo(stepIndex + 2)`
 * to jump the Git screen — with the non-developer test written out three times.
 * That survives exactly one conditional step. The enterprise track adds two more
 * (voice disappears, a closing screen appears), and a second `+2` in the same
 * function is how an install lands on the wrong screen in one direction only.
 *
 * So the list is computed and the wizard walks IT, addressing steps by name.
 */
export function activeSteps(profile: Partial<OnboardingProfile>, tour = false): Step[] {
  return STEPS.filter(s => {
    // The tour (lib/onboardingTour) shows no screen that creates or replaces:
    // the workspace and its protection exist already, the handover reports a
    // first install.
    if (tour && (s === 'vault' || s === 'protection' || s === 'handover')) return false;
    // ⚠️ Before the identity screen is answered there is no answer yet, and an
    // unknown must not read as "no repositories": the Git dot stays in the row
    // until the person has actually said. This is the behaviour the old
    // `profile.identity && !includes('developer')` had by accident of falsiness.
    if (s === 'git') return profile.identity === undefined || hasDevProfile(profile.identity);
    // Doc 97 §1: in the enterprise edition the heavy engines are off and they
    // stay off. Offering voice cloning here offers the one thing that edition is
    // defined by not having.
    if (s === 'voice') return profile.enterprise !== true;
    // Same edition rule for the OCR engines, the image engine and the camera.
    if (s === 'documents' || s === 'vision' || s === 'gestures') return profile.enterprise !== true;
    if (s === 'handover') return profile.enterprise === true;
    return true;
  });
}

/**
 * The step after `current`, given the list this install runs.
 *
 * `current` can legitimately be missing from the list: a choice made ON a screen
 * can remove that screen from the run. Falling back to the canonical order keeps
 * the wizard moving forward instead of stranding it.
 */
function stepAfter(current: Step, list: Step[]): Step | undefined {
  const i = list.indexOf(current);
  if (i !== -1) return list[i + 1];
  const canonical = STEPS.indexOf(current);
  return list.find(s => STEPS.indexOf(s) > canonical);
}

function stepBefore(current: Step, list: Step[]): Step | undefined {
  const i = list.indexOf(current);
  if (i !== -1) return i > 0 ? list[i - 1] : undefined;
  const canonical = STEPS.indexOf(current);
  return [...list].reverse().find(s => STEPS.indexOf(s) < canonical);
}

/** Steps that break out of the 520px card and render full-width */
const WIDE_STEPS = new Set<Step>(['identity', 'vault']);

interface OnboardingProps {
  onComplete: () => void;
  /**
   * The tour of an install already set up (lib/onboardingTour): starts from
   * the saved profile, skips the screens that create or restore, and writes
   * back the usages only.
   */
  tour?: boolean;
}

/**
 * The awakening (Tony, 30/10): once the last step is saved, the brain alone
 * fills the screen and its arrival plays again for this long before the board
 * comes. Skipped under prefers-reduced-motion: there is nothing to watch.
 */
const AWAKEN_MS = 2300;

/** The person and their vaults, the first keys of profile.json. */
function profileIdentity(finalProfile: OnboardingProfile) {
  return {
    userName: finalProfile.userName || undefined,
    obsidianUser: finalProfile.obsidianUser ?? false,
    affineUser: finalProfile.affineUser ?? false,
    notionUser: finalProfile.notionUser ?? false,
    logseqUser: finalProfile.logseqUser ?? false,
    graphifyUser: finalProfile.graphifyUser ?? false,
    identity: finalProfile.identity,
    // vaultRootPath must be explicit here so profile:save (which merges) preserves it
    ...(finalProfile.vaultRootPath ? { vaultRootPath: finalProfile.vaultRootPath } : {}),
    vaultName: finalProfile.vaultName,
    vaults: [
      {
        id: 'perso',
        // Was a `~/.mnemosyne/vaults/<name>` string when no root was chosen: a
        // literal tilde nothing expands, pointing at a directory that has never
        // existed (vaults live under the workspace, their databases in
        // userData). An empty path is at least honest — and unreachable now
        // that onboarding always proposes a workspace.
        path: finalProfile.vaultRootPath ?? '',
        name: finalProfile.vaultName,
        schema: { spines: finalProfile.spinePreferences?.primary || ['EPIPHANY', 'SESSION'] },
      },
      ...(finalProfile.projectPath ? [{
        id: 'project',
        path: finalProfile.projectPath,
        name: 'Main Project',
        schema: { spines: ['BUGFIX', 'ARCHITECTURE', 'SESSION'] },
        gitRemote: finalProfile.gitRepo || null,
      }] : []),
    ],
  };
}

/** The engines picked on the way: embedder, voice, assistant. */
function profileEngines(finalProfile: OnboardingProfile) {
  return {
    // `model` records WHICH embedder the human picked (absent = they skipped the
    // step). The engine reads its own config, not this — but a profile that only
    // said "local" could not tell a finished setup from a skipped one.
    embedding: {
      provider: finalProfile.embedding || 'irina-vertex',
      ...(finalProfile.embedModel ? { model: finalProfile.embedModel } : {}),
    },
    voice: {
      enabled:      finalProfile.voiceEnabled ?? false,
      engine:       finalProfile.voiceEngine || 'system',
      // B5: the ElevenLabs key is sealed in keys.enc by the voice step; the
      // profile keeps the FACT that ElevenLabs was chosen, never the secret.
      elevenKey:    '',
      elevenVoice:  finalProfile.elevenLabsVoiceId || '',
      localVoice:   finalProfile.localTtsVoiceId || '',
      systemVoice:  finalProfile.systemVoiceURI || '',
    },
    ai: {
      name:         finalProfile.aiName   || 'Mnemosyne',
      llm:          finalProfile.llmModel || 'gemini',
      soulEnabled:  finalProfile.soulEnabled ?? false,
      soulJson:     finalProfile.soulJson || null,
      soulFileName: finalProfile.soulFileName || null,
    },
  };
}

/** The whole profile.json the first run writes. */
function profileJsonFor(finalProfile: OnboardingProfile) {
  return {
    ...profileIdentity(finalProfile),
    widgets: {
      autoLoaded: ['chat', ...(finalProfile.gitProvider ? ['git-watcher'] : [])],
      // `watchFolders` used to be written as ['~/.mnemosyne/plugins/'] — a
      // literal tilde no code expands, naming a folder that does not exist
      // (cartridges live in userData/plugins). Nothing has ever read the field:
      // it was documented as a feature in the blueprint and never built. An
      // empty list stops every new profile.json inheriting a dead path.
      watchFolders: [],
    },
    spinePreferences: {
      primary: finalProfile.spinePreferences?.primary || ['EPIPHANY', 'SESSION'],
      custom: finalProfile.spinePreferences?.custom || [],
      hidden: [],
    },
    ...profileEngines(finalProfile),
    ui: { skin: 'default', navPosition: 'left' },
    createdAt: new Date().toISOString(),
  };
}

/** The steps answered « later », kept for Settings › Initial Setup. */
function setupTodoFor(deferredSteps: string[], stepLabel: (step: string) => string) {
  return deferredSteps.length > 0 ? {
    pending: deferredSteps.map(step => ({
      step,
      label: stepLabel(step),
      createdAt: new Date().toISOString(),
    })),
    note: 'These configuration steps were deferred. They are accessible in Settings → Initial Setup.',
  } : null;
}

/** The route picked on « L'intelligence », told to the model config. */
async function saveModelRoute(finalProfile: OnboardingProfile): Promise<void> {
  if (finalProfile.llmModel) {
    try {
      await window.mnemo.model.saveConfig({
        llmModel: finalProfile.llmModel,
        ...(finalProfile.llmApiKey ? { apiKeys: { [finalProfile.llmModel]: finalProfile.llmApiKey } } : {}),
      });
    } catch (err) {
      console.error('[Onboarding] Failed to save the chosen model route:', err);
    }
  }
}

export default function Onboarding({ onComplete, tour = false }: OnboardingProps) {
  const { t } = useI18n();
  const [awakening, setAwakening] = useState(false);
  /** The profile whose final save failed: the alert offers to save it again. */
  const [saveFailed, setSaveFailed] = useState<OnboardingProfile | null>(null);
  // The downloads picked on the way and not fetched yet, asked about before the end.
  const [recap, setRecap] = useState<{ profile: OnboardingProfile; pending: PlannedDownload[] } | null>(null);
  // A ref: App hands a new onComplete on each render, which would restart the timer.
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  useEffect(() => {
    if (!awakening) return;
    const timer = setTimeout(() => onCompleteRef.current(), AWAKEN_MS);
    return () => clearTimeout(timer);
  }, [awakening]);
  const [currentStep, setCurrentStep] = useState<Step>('welcome');
  const [direction, setDirection] = useState<1 | -1>(1); // animation direction
  const [profile, setProfile] = useState<Partial<OnboardingProfile>>({});
  // The tour starts from what is saved, so a screen left as it is gives back the same answer.
  useEffect(() => {
    if (!tour) return;
    let alive = true;
    withIpcTimeout(window.mnemo.profile.get(), 'onboarding.tourProfile')
      .then(saved => { if (alive) setProfile(prev => ({ ...tourStart(saved), ...prev })); })
      .catch(err => console.warn('[Onboarding] tour: the saved profile could not be read, the screens start empty:', err));
    // The route that runs now (credits, own key, local model): the profile holds none.
    // Called inside the chain: a bridge without `model` lands in the catch, never in a crash.
    Promise.resolve()
      .then(() => withIpcTimeout(Promise.resolve(window.mnemo.model.getConfig()), 'onboarding.tourModel'))
      .then(cfg => {
        const llmModel = tourLlmModel(cfg);
        if (alive && llmModel) setProfile(prev => ({ llmModel, ...prev }));
      })
      .catch(err => console.warn('[Onboarding] tour: the model config could not be read, the intelligence step starts as on a first run:', err));
    return () => { alive = false; };
  }, [tour]);
  // The tour covers the board: what animates it sleeps until the tour ends, and a
  // fullscreen window is released, so the steps have the machine to themselves.
  // Covered first: released alone, the plane would come back on screen for a beat.
  useEffect(() => {
    if (!tour) return;
    setBoardCovered(true);
    const fullscreen = getFullscreenWidgetId();
    if (fullscreen) requestWidgetMode(fullscreen, 'normal');
    return () => setBoardCovered(false);
  }, [tour]);
  const [deferredSteps, setDeferredSteps] = useState<string[]>([]);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  // An agent's first-run plan (doc 155 lot 2), on screen until the person answers.
  const [agentProposal, setAgentProposal] = useState<AgentProposal | null>(null);
  // The plan the person used: its id is reported 'completed' after the final save.
  const usedProposalId = useRef<string | null>(null);
  // Bumped when a plan is used, so the screen on display re-reads the profile.
  const [planVersion, setPlanVersion] = useState(0);

  useEffect(() => {
    const bridge = window.mnemo?.setup;
    if (!bridge?.onProposal) return;
    return bridge.onProposal((req) => {
      setAgentProposal({ id: req.id, plan: req.plan, measures: req.measures });
      // "Shown" means the card is on screen, so the agent can tell the person to look.
      bridge.proposalShown({ requestId: req.requestId, ok: true });
    });
  }, []);

  const applyAgentProposal = () => {
    if (!agentProposal) return;
    const { patch, language } = planForWizard(agentProposal.plan, profile.enterprise === true);
    if (language) setLang(language as LangCode);
    setProfile(prev => ({ ...prev, ...patch }));
    usedProposalId.current = agentProposal.id;
    window.mnemo?.setup?.proposalOutcome({ id: agentProposal.id, outcome: 'accepted' });
    setAgentProposal(null);
    setPlanVersion(v => v + 1);
  };

  const ignoreAgentProposal = () => {
    if (!agentProposal) return;
    window.mnemo?.setup?.proposalOutcome({ id: agentProposal.id, outcome: 'dismissed' });
    setAgentProposal(null);
  };

  const isOptional = OPTIONAL_STEPS.includes(currentStep as never);
  // The very first screen has nothing behind it. Asked of the LIST, not of an
  // index, so a step only some installs run cannot make this lie.
  const canGoBack = stepBefore(currentStep, activeSteps(profile, tour)) !== undefined;

  const goTo = (step: Step, dir: 1 | -1) => {
    setDirection(dir);
    setCurrentStep(step);
  };

  const next = (data: Partial<OnboardingProfile>) => {
    const updated = { ...profile, ...data };
    setProfile(updated);

    // Computed from the UPDATED profile: the answer just given is what decides
    // whether the next screen exists at all.
    const target = stepAfter(currentStep, activeSteps(updated, tour));
    if (target) goTo(target, 1);
    else end(updated as OnboardingProfile);
  };

  const back = () => {
    const target = stepBefore(currentStep, activeSteps(profile, tour));
    if (target) goTo(target, -1);
  };

  const defer = () => {
    // Mark this step as "configure later" and move to next
    setDeferredSteps(prev => [...prev, currentStep].filter((s): s is string => s !== undefined));
    const target = stepAfter(currentStep, activeSteps(profile, tour));
    if (target) goTo(target, 1);
    else end(profile as OnboardingProfile);
  };

  /** The last step answered: the recap first when picks wait to be downloaded. */
  const end = (finalProfile: OnboardingProfile) => {
    const pending = pendingPlans();
    if (pending.length > 0) setRecap({ profile: finalProfile, pending });
    else void finalize(finalProfile);
  };
  const closeRecap = (launch: boolean) => {
    if (!recap) return;
    if (launch) launchPlans();
    setRecap(null);
    void finalize(recap.profile);
  };

  const finalize = async (finalProfile: OnboardingProfile) => {
    if (tour) { await finalizeTour(finalProfile); return; }
    const profileJson = profileJsonFor(finalProfile);

    // Save deferred steps into setup-todo.json for later completion
    const todo = setupTodoFor(deferredSteps, stepLabel);
    try {
      await withIpcTimeout(
        window.mnemo.profile.save(todo ? { ...profileJson, _setupTodo: todo } : profileJson),
        'onboarding.profileSave',
      );
    } catch (err) {
      // Said on screen with a retry: a silent failure left the last screen waiting for good.
      console.error('[Onboarding] the profile could not be saved:', err);
      setSaveFailed(finalProfile);
      return;
    }

    // The route picked on « L'intelligence » is told to the model config: that is
    // what main runs. `profile.ai.llm` has no reader, so a local model or the
    // credits saved there alone left the engine on its defaults (hybrid, Gemini,
    // no active model), measured on three first runs of 30/10. A cloud key rides
    // along and is sealed at rest (keys.enc); a local model carries none.
    await saveModelRoute(finalProfile);

    // The agent reads 'completed' in setup.state once every write of the final
    // save has run (the cloud key above included). What the person changed on
    // the way is in the profile, not here.
    if (usedProposalId.current) {
      window.mnemo?.setup?.proposalOutcome({ id: usedProposalId.current, outcome: 'completed' });
    }

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) onComplete();
    else setAwakening(true);
  };

  /**
   * The tour's end: the names, usages and note sources merged into the profile,
   * and a cloud key typed on the way sealed as on the first run. Nothing else is
   * written: the first run's profile is rebuilt from the wizard (skin, spines,
   * voice, creation date), which on a set-up install would reset them.
   * The assistant's name lives under `ai`, so the profile is read again here and
   * only `ai.name` changes; an unreadable profile keeps the name as it was.
   */
  const finalizeTour = async (finalProfile: OnboardingProfile) => {
    const patch = tourPatch(finalProfile as unknown as Record<string, unknown>);
    try {
      const saved = await withIpcTimeout(window.mnemo.profile.get(), 'onboarding.tourAiRead');
      Object.assign(patch, tourAiPatch(finalProfile.aiName, saved));
    } catch (err) {
      console.error('[Onboarding] tour: the profile could not be read again, the assistant name is kept as it was:', err);
    }
    try {
      if (Object.keys(patch).length > 0) {
        await withIpcTimeout(window.mnemo.profile.save(patch), 'onboarding.tourSave');
        if ('ai' in patch) forgetAssistantName();
      }
    } catch (err) {
      console.error('[Onboarding] tour: the usages could not be saved:', err);
    }
    // Every route picked, as in the first run: a local model or the credits carry no key.
    if (finalProfile.llmModel) {
      try {
        await withIpcTimeout(window.mnemo.model.saveConfig({
          llmModel: finalProfile.llmModel,
          ...(finalProfile.llmApiKey ? { apiKeys: { [finalProfile.llmModel]: finalProfile.llmApiKey } } : {}),
        }), 'onboarding.tourKey');
      } catch (err) {
        console.error('[Onboarding] tour: failed to persist cloud LLM key:', err);
      }
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) onComplete();
    else setAwakening(true);
  };

  /** Human-readable label for a deferred step (shown in the badge and setup-todo) */
  const stepLabel = (step: string): string =>
    t((`onboarding.stepLabels.${step}` as Parameters<typeof t>[0])) || step;

  /** The progress dots: the steps this install runs, minus the one before them. */
  const getActiveSteps = (): Step[] => activeSteps(profile, tour).filter(s => s !== 'welcome');

  const renderStep = () => {
    switch (currentStep) {
      // The tour shows no restore: bringing back an older install replaces this one.
      case 'welcome':   return <StepWelcome onNext={next} restoreInStage={avatarPanel || tour} />;
      case 'identity':  return <StepIdentity onNext={next} enterprise={profile.enterprise === true} obsidianUser={profile.obsidianUser === true} onObsidianChange={setObsidianLive} affineUser={profile.affineUser === true} notionUser={profile.notionUser === true} logseqUser={profile.logseqUser === true} graphifyUser={profile.graphifyUser === true} onSourcesChange={setSourcesLive} onUsagesChange={setUsagesLive} onEnterpriseChange={setEnterpriseLive} onAgentChange={avatarPanel ? setAgentLive : undefined} initial={profile.identity} />;
      case 'git':       return <StepGit onNext={next} initialRepos={profile.workspaceRepos} initialFolders={profile.workspaceFolders} />;
      case 'embedding': return <StepEmbedding onNext={next} enterprise={profile.enterprise === true} />;
      case 'llm':       return <StepLlm aiName={profile.aiName || 'Mnemosyne'} profile={profile} onNext={next} />;
      case 'voice':     return <StepVoice profile={profile} onNext={next} onVoiceChange={setVoiceLive} />;
      case 'documents': return <StepDocuments onNext={next} onDocumentsChange={setOcrLive} />;
      case 'vision':    return <StepVision onNext={next} onVisionChange={setImagesLive} />;
      case 'gestures':  return <StepGestures onNext={next} onGesturesChange={setGesturesOn} />;
      case 'spines':    return <StepSpines obsidian={profile.obsidianUser === true || obsidianLive} onNext={next} />;
      case 'vault':     return <StepVaultWorkspace
          profile={profile}
          aiName={profile.aiName || 'Mnemosyne'}
          identity={profile.identity || []}
          workspaceFolders={profile.workspaceFolders || []}
          workspaceRepos={profile.workspaceRepos || []}
          onNext={next}
          onCreating={setIsCreatingWorkspace}
        />;
      case 'protection': return <StepVaultProtection onNext={next} />;
      case 'handover':   return <StepEnterpriseHandover profile={profile} onNext={next} />;
      case 'avatar':     return <StepAvatar onNext={next} onStage={avatarPanel} initialName={profile.aiName} initialUserName={profile.userName} last={profile.enterprise !== true} />;
    }
  };

  const deferredCount = deferredSteps.length;
  const avatarPanel = useAvatarPanelShown();
  // « Tu viens d'Obsidian ? » ticked: the stage shows the Obsidian track (doc 192 §9).
  const [obsidianLive, setObsidianLive] = useState(profile.obsidianUser === true);
  // The « work in progress » card floats over the steps during the first
  // downloads: anchored in the header bar while the onboarding runs, and left
  // there after it (Tony, 30/10: the downloads still running on the first
  // board belong in the header, not on top of its cards). It can be floated
  // again from the card itself.
  useEffect(() => {
    // The tour leaves the card where the person put it.
    if (tour) return;
    if (!getWorkPrefs().anchored) patchWorkPrefs({ anchored: true });
  }, [tour]);
  // The voice picked on « La voix », live: the stage shows that engine.
  const [voiceLive, setVoiceLive] = useState<{ enabled: boolean; engine: 'system' | 'elevenlabs' | 'local'; local: 'piper' | 'qwen3' | 'chatterbox'; stt?: string }>({ enabled: true, engine: 'local', local: 'piper' });
  // « Les documents » and « La vision », live: the stages light what is picked.
  const [ocrLive, setOcrLive] = useState<string | null>(null);
  const [imagesLive, setImagesLive] = useState(false);
  // « Les gestes », live: the demo hands say whether the camera will be on.
  const [gesturesOn, setGesturesOn] = useState(false);
  // AFFiNE / Notion ticked: the stage says what each becomes (NotesSourcesStage).
  const [sourcesLive, setSourcesLive] = useState({ affine: profile.affineUser === true, notion: profile.notionUser === true, logseq: profile.logseqUser === true, graphify: profile.graphifyUser === true });
  const anySourceLive = sourcesLive.affine || sourcesLive.notion || sourcesLive.logseq || sourcesLive.graphify;
  // The usages ticked, live: on « Ton usage » the stage shows the apps they bring.
  const [usagesLive, setUsagesLive] = useState<string[]>(profile.identity ?? []);
  const [enterpriseLive, setEnterpriseLive] = useState(profile.enterprise === true);
  const [agentLive, setAgentLive] = useState(false);
  /**
   * Beside the stage the step is not a window laid on the screen (Tony, 29/10:
   * a framed card with room above it, and a scroll): no frame, the column's
   * whole height, the content from the top.
   */
  const bareStep: CSSProperties = avatarPanel
    ? { background: 'transparent', border: 'none', boxShadow: 'none', backdropFilter: 'none', borderRadius: 0, margin: 0,
        width: '100%', maxWidth: 'none', height: '100%', maxHeight: 'none', padding: '36px 40px 96px' }
    : {};

  // The awakening: a new stage, so the brain's arrival (the gyro) plays again.
  if (awakening) {
    return (
      <div data-testid="onboarding-awakening" style={{ flex: 1, display: 'flex', background: 'var(--bg-void)', overflow: 'hidden', minHeight: 0 }}>
        <OnboardingAvatar key="awakening" />
      </div>
    );
  }

  const wizard = (
    // Doc 192 §2: one full screen. On a wide window the steps' column opens at the
    // left once the stage has arrived, and pushes the brain to the right of it.
    <div style={{ flex: 1, display: 'flex', flexDirection: 'row', background: 'var(--bg-void)', overflow: 'hidden', minHeight: 0 }}>
    <motion.div
      data-testid="onboarding-steps-column"
      initial={avatarPanel ? { width: 0, opacity: 0 } : false}
      animate={avatarPanel ? { width: stepsColumnWidth(window.innerWidth), opacity: 1 } : { opacity: 1 }}
      transition={{ delay: 0.9, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      style={{
        display: 'flex', flexDirection: 'row', minWidth: 0, overflow: 'hidden', height: '100%',
        ...(avatarPanel ? { flexShrink: 0, borderRight: '1px solid var(--border-subtle)', background: 'var(--bg-panel)' } : { flex: 1 }),
      }}
    >
    {/* « Ton code » only once a developer usage is chosen: kept while the usage is
        unanswered (activeSteps), it showed in the rail and vanished a screen later. */}
    {avatarPanel && <OnboardingRail steps={activeSteps(profile, tour).filter(s => s !== 'git' || hasDevProfile(profile.identity ?? []))} current={currentStep} />}
    <div style={{
      flex: 1,
      minWidth: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      background: avatarPanel ? 'transparent' : 'var(--bg-void)',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {!avatarPanel && <OnboardingOrb />}
      {agentProposal && (
        <AgentProposalCard
          proposal={agentProposal}
          enterprise={profile.enterprise === true}
          onUse={applyAgentProposal}
          onIgnore={ignoreAgentProposal}
        />
      )}


      <AnimatePresence mode="wait" custom={direction}>
        {WIDE_STEPS.has(currentStep ?? 'welcome') ? (
          // ── Full-screen layout for wide steps (e.g. embedding) ──────────────
          <motion.div
            key={`${currentStep}:${planVersion}`}
            custom={direction}
            initial={{ opacity: 0, y: direction * 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: direction * -24 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'relative', zIndex: 10,
              // Its margins kept inside the column: at 100 % it overflowed the steps' column by 48 px.
              width: 'calc(100% - 48px)',
              maxWidth: '960px',
              height: 'calc(100vh - 120px)',  /* leave room for nav bar */
              overflowY: 'auto',
              padding: '28px 32px 80px',      /* 80px bottom padding for nav bar */
              background: 'var(--bg-panel)',
              backdropFilter: 'blur(12px)',
              borderRadius: '16px',
              border: '1px solid var(--border-subtle)',
              margin: '0 24px',
              boxShadow: 'var(--shadow-panel)',
              scrollbarWidth: 'thin',
              scrollbarColor: 'var(--border-subtle) transparent',
              ...bareStep,
            }}
          >
            {renderStep()}
          </motion.div>
        ) : (
          // ── Standard card layout ─────────────────────────────────────────────
          <motion.div
            key={`${currentStep}:${planVersion}`}
            custom={direction}
            initial={{ opacity: 0, y: direction * 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: direction * -24 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'relative', zIndex: 10,
              width: 'calc(100% - 48px)', maxWidth: '520px',
              maxHeight: 'calc(100vh - 160px)',
              overflowY: 'auto',
              padding: '28px 28px 28px', // matched bottom to top padding (was 80px) to regain 52px height
              textAlign: 'center',
              background: 'var(--bg-panel)',
              backdropFilter: 'blur(12px)',
              borderRadius: '16px',
              border: '1px solid var(--border-subtle)',
              margin: '0 24px',
              boxShadow: 'var(--shadow-panel)',
              scrollbarWidth: 'thin',
              scrollbarColor: 'var(--border-subtle) transparent',
              ...bareStep,
            }}
          >
            {renderStep()}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom navigation bar — maxWidth adapts to wide steps */}
      {!isCreatingWorkspace && (
        <div style={{
          position: 'absolute', bottom: '28px',
          width: '100%',
          maxWidth: WIDE_STEPS.has(currentStep ?? 'welcome') ? '960px' : '520px',
          display: 'flex', alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          zIndex: 20,
          // The bar lies over the step's own Continue when the step scrolls to its
          // end: only its buttons take clicks, the rest lets them through.
          pointerEvents: 'none',
        }}>
          {/* Back button — hidden on welcome step */}
          <button
            onClick={back}
            disabled={!canGoBack}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: canGoBack ? 'pointer' : 'default',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              padding: '6px 12px',
              borderRadius: '6px',
              transition: 'all 200ms ease-out',
              opacity: canGoBack ? 0.75 : 0,
              pointerEvents: canGoBack ? 'auto' : 'none',
            }}
            onMouseEnter={e => {
              if (canGoBack) {
                e.currentTarget.style.color = 'var(--text-primary)';
                e.currentTarget.style.opacity = '1';
              }
            }}
            onMouseLeave={e => {
              if (canGoBack) {
                e.currentTarget.style.color = 'var(--text-secondary)';
                e.currentTarget.style.opacity = '0.75';
              }
            }}
          >
            {t('onboarding.back')}
          </button>

          {/* Progress dots — skip the welcome dot */}
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            {getActiveSteps().map((s, i) => {
              const isActive = s === currentStep;
              const isCompleted = getActiveSteps().indexOf(currentStep) > i;
              return (
                <div key={s} style={{
                  width: isActive ? '20px' : '4px',
                  height: '2px', borderRadius: '1px',
                  background: isCompleted
                    ? 'var(--text-muted)'
                    : isActive
                      ? 'var(--text-primary)'
                      : 'var(--border-subtle)',
                  transition: 'all 350ms ease-out',
                }} />
              );
            })}
          </div>

          {/* Defer button — visible on optional steps only */}
          {isOptional ? (
            <button
              onClick={defer}
              style={{
                pointerEvents: 'auto',
                background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--text-muted)', fontSize: '13px', padding: '4px 8px',
                transition: 'color 200ms ease-out',
              }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
            >
              {t('onboarding.later')}
            </button>
          ) : (
            <div style={{ width: '80px' }} /> // spacer to center the dots
          )}
        </div>
      )}

      {/* Deferred steps badge */}
      {deferredCount > 0 && (
        <div style={{
          position: 'absolute', top: '16px', right: '16px',
          fontSize: '11px', color: 'var(--text-muted)',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '20px', padding: '3px 10px',
        }}>
          {deferredCount === 1
            ? t('onboarding.deferred').replace('{count}', '1')
            : t('onboarding.deferred_plural').replace('{count}', String(deferredCount))
          }
        </div>
      )}
    </div>
    </motion.div>
    {/* From « La mémoire » on: the models being fetched, one at a time, and those waiting. */}
    {STEPS.indexOf(currentStep) >= STEPS.indexOf('embedding') && <ModelQueueDrawer />}
    {recap && <DownloadRecap pending={recap.pending} onLaunch={() => closeRecap(true)} onLater={() => closeRecap(false)} />}
    {saveFailed && (
      <div role="alert" data-testid="onboarding-save-failed" style={{
        position: 'fixed', left: '50%', bottom: 32, transform: 'translateX(-50%)', zIndex: 50,
        display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', borderRadius: 10,
        background: 'var(--bg-panel)', border: '1px solid var(--danger)', color: 'var(--text-primary)', fontSize: 13,
      }}>
        <span>{t('onboarding.saveFailed.message')}</span>
        <button
          data-testid="onboarding-save-retry"
          onClick={() => { const again = saveFailed; setSaveFailed(null); void finalize(again); }}
          style={{ padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: 'var(--accent)', color: 'var(--text-on-accent)' }}
        >
          {t('onboarding.saveFailed.retry')}
        </button>
      </div>
    )}
    {/* The stage: the brain, watching the steps; on the last step the faces come around it. */}
    {avatarPanel && (
      currentStep === 'identity' && agentLive ? <AgentStage />
        : currentStep === 'identity' && enterpriseLive ? <EnterpriseStage />
        : currentStep === 'voice' ? <VoiceStage engine={voiceLive.engine} local={voiceLive.local} muted={!voiceLive.enabled} stt={voiceLive.stt} />
        : currentStep === 'vision' ? <VisionStage picked={imagesLive} />
        : currentStep === 'documents' ? <DocumentsStage picked={ocrLive} />
        : currentStep === 'gestures' ? <GesturesStage enabled={gesturesOn} />
        : currentStep === 'spines' ? <SpinesStage />
        : currentStep === 'identity' && obsidianLive ? <ObsidianStage>{anySourceLive && <NotesSourcesStage affine={sourcesLive.affine} notion={sourcesLive.notion} logseq={sourcesLive.logseq} graphify={sourcesLive.graphify} embedded />}</ObsidianStage>
        : currentStep === 'identity' && anySourceLive ? <NotesSourcesStage affine={sourcesLive.affine} notion={sourcesLive.notion} logseq={sourcesLive.logseq} graphify={sourcesLive.graphify} />
        : currentStep === 'identity' && usagesLive.length > 0 ? <AppsStage usages={usagesLive} />
        : <OnboardingAvatar showRestore={!tour && currentStep === 'welcome'} finale={currentStep === 'avatar'} injecting={currentStep === 'embedding'} notesSources={([
            ['obsidian', obsidianLive || profile.obsidianUser === true],
            ['logseq', sourcesLive.logseq],
            ['affine', sourcesLive.affine],
            ['notion', sourcesLive.notion],
          ] as const).filter(([, on]) => on).map(([id]) => id)} />
    )}
    </div>
  );
  // The tour (lib/onboardingTour) can be left at any step: the band leads back to the board.
  if (!tour) return wizard;
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
      <TourBanner onExit={onComplete} />
      {wizard}
    </div>
  );
}
