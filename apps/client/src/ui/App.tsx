/**
 * The whole interface: which panels are on screen for the model in hand.
 *
 * It draws what the model says and calls the game's actions. It holds no
 * state of its own, so what is on screen is always what the game last said.
 */
import { useRef, useState } from 'preact/hooks';
import { CAMPAIGN_MISSIONS, isMissionUnlocked } from '../game/campaign.ts';
import { emptyChronicle } from '../game/chronicle.ts';
import { PARAGON_THEMES } from '../game/paragons.ts';
import { AccountPanel } from './Account.tsx';
import type { UiActions } from './actions.ts';
import { AidHud } from './AidHud.tsx';
import { ArmoryModal } from './ArmoryModal.tsx';
import { BossBar } from './BossBar.tsx';
import { BuildHud } from './BuildHud.tsx';
import { CampaignModal } from './CampaignModal.tsx';
import { Ceremony } from './Ceremony.tsx';
import { parseCaption } from './ceremony-helpers.ts';
import { CodexPanel } from './Codex.tsx';
import { CommunityModal } from './CommunityModal.tsx';
import { CombatFeed } from './CombatFeed.tsx';
import { ExpeditionHud } from './ExpeditionHud.tsx';
import { hex } from './format.ts';
import { Guide, GuideUiPointer, TutorialTour } from './Guide.tsx';
import { HomeCall } from './HomeCall.tsx';
import { CitadelIcon, DustSparkIcon, TargetIcon } from './Icons.tsx';
import { LegalModal } from './LegalModal.tsx';
import { CreditsPanel, HelpPanel, MainMenu, MatchOver, PauseMenu } from './Menus.tsx';
import {
  GRAPHICS_WORDS,
  keyOf,
  type CaptionSpeaker,
  type ReadoutModel,
  type UiModel,
} from './model.ts';
import { Names } from './names.ts';
import { OnlinePanel } from './Online.tsx';
import { portraitOf } from './portraits.ts';
import { RaidHud } from './RaidHud.tsx';
import { ReplayHud } from './ReplayHud.tsx';
import { SettingsPanel } from './Settings.tsx';
import { StoryDialogue } from './StoryDialogue.tsx';
import { TeamComms } from './TeamComms.tsx';
import { TopBar } from './TopBar.tsx';
import {
  BountyStreakPill,
  SpectatorBanner,
  StarfallVignette,
  UltimateAura,
  WarBanner,
  WarOrderCard,
  WorldEventPill,
} from './WarHud.tsx';

/** The last few things that happened, newest at the bottom, with stable monotonic keys. */
function Log({ lines }: { lines: readonly string[] }) {
  const tracker = useRef<{ nextId: number; entries: { id: number; text: string }[] }>({
    nextId: 1,
    entries: [],
  });
  const prev = tracker.current.entries;
  for (let shift = 0; shift <= prev.length; shift += 1) {
    const len = prev.length - shift;
    if (len > lines.length) continue;
    let matches = true;
    for (let i = 0; i < len; i += 1) {
      if (prev[shift + i]?.text !== lines[i]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      const kept = prev.slice(shift);
      for (let i = len; i < lines.length; i += 1) {
        kept.push({ id: tracker.current.nextId++, text: lines[i] ?? '' });
      }
      tracker.current.entries = kept;
      break;
    }
  }
  const keyed = tracker.current.entries;
  return (
    <section
      class={lines.length === 0 ? 'panel log empty' : 'panel log'}
      aria-label="What just happened"
      aria-live="polite"
    >
      <ul data-testid="log">
        {keyed.map((entry) => (
          <li key={entry.id}>{entry.text}</li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The words of the voice line being spoken, for a player who cannot hear it or
 * has the sound off. Paragon lines display the champion's 3D studio portrait
 * badge, while announcer lines remain exact plain text with zero `<img>`.
 */
function Caption({ text, speaker }: { text: string; speaker: CaptionSpeaker | null }) {
  const parsed = parseCaption(text, speaker);
  const portraitUrl =
    parsed.showPortrait && parsed.paragon !== null ? portraitOf(parsed.paragon) : null;
  if (parsed.showPortrait && parsed.paragon !== null && portraitUrl !== null) {
    const theme = PARAGON_THEMES[parsed.paragon];
    return (
      <div
        class="caption caption-portrait"
        role="status"
        data-testid="caption"
        data-speaker={parsed.paragon}
        style={{ '--paragon-accent': theme.accent }}
      >
        <img
          class="caption-portrait-img"
          src={portraitUrl}
          alt=""
          width="192"
          height="192"
          draggable={false}
        />
        <span class="caption-text">
          {parsed.speakerName !== null ? (
            <strong class="caption-speaker">{parsed.speakerName}</strong>
          ) : null}
          <span class="caption-body">{parsed.body}</span>
        </span>
      </div>
    );
  }
  return (
    <p class="caption" role="status" data-testid="caption">
      {parsed.body}
    </p>
  );
}

/** Why the picture stands still, while the graphics card is away. */
function GraphicsNotice({ state }: { state: 'lost' | 'gone' }) {
  return (
    <div
      class="panel graphics-notice"
      role="alert"
      data-testid="graphics-notice"
      data-state={state}
    >
      <p>{GRAPHICS_WORDS[state]}</p>
      {state === 'gone' ? (
        <button type="button" class="primary" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      ) : null}
    </div>
  );
}

/**
 * The technical readout. It is always on the page, shown or not, because the
 * browser tests and bug reports read the tick and the checksum from it.
 */
function Readout({ model }: { model: ReadoutModel }) {
  const check = model.selfCheck === null ? 'running' : model.selfCheck ? 'passed' : 'FAILED';
  return (
    <section class="panel readout" aria-label="Technical readout" hidden={!model.visible}>
      <dl>
        <dt>Renderer</dt>
        <dd data-testid="backend">{model.backend}</dd>
        <dt>Frames a second</dt>
        <dd data-testid="fps">{model.framesPerSecond}</dd>
        <dt>Tick</dt>
        <dd data-testid="tick">{model.tick}</dd>
        <dt>Units</dt>
        <dd data-testid="units">{model.units}</dd>
        <dt>Checksum</dt>
        <dd data-testid="checksum">{hex(model.checksum)}</dd>
        <dt>Same on every machine</dt>
        <dd
          data-testid="selfcheck"
          data-ok={model.selfCheck === null ? undefined : String(model.selfCheck)}
        >
          {check}
        </dd>
      </dl>
    </section>
  );
}

/** Compact single-line live objective pill so players know their exact goal at a glance. */
function ObjectivePill({ model }: { model: UiModel }) {
  if (model.screen === 'menu' || model.panel !== null || model.matchOver !== null) return null;
  if (model.raid !== null) {
    if (model.raid.phase === 'ended') return null;
    const goal = model.activeMission !== null ? model.activeMission.name : 'Destroy Starheart';
    return (
      <div class="objective-pill" data-testid="objective-pill">
        <TargetIcon />
        <span>{goal}</span>
        <span class="objective-pill-sub">{model.raid.sigils.length}/3 Sigils</span>
      </div>
    );
  }
  if (model.build !== null) {
    if (model.build.sandbox) {
      return (
        <div class="objective-pill" data-testid="objective-pill">
          <CitadelIcon />
          <span>Design &amp; Save Citadel</span>
          <span class="objective-pill-sub">
            {model.build.structures.count}/{model.build.structures.limit}
          </span>
        </div>
      );
    }
    const label =
      model.build.defense !== null
        ? 'Defend Stronghold'
        : model.topBar?.phase.toLowerCase().includes('founding') === true
          ? 'Fortify & Train'
          : 'Raid for Renown';
    const sub =
      model.topBar?.renownTarget !== null && model.topBar?.renownTarget !== undefined
        ? `Goal ${model.topBar.renownTarget}`
        : `${model.build.structures.count}/${model.build.structures.limit}`;
    return (
      <div class="objective-pill" data-testid="objective-pill">
        <TargetIcon />
        <span>{label}</span>
        <span class="objective-pill-sub">{sub}</span>
      </div>
    );
  }
  return null;
}

export function App({ model, actions }: { model: UiModel; actions: UiActions }) {
  const [cornerOpen, setCornerOpen] = useState(false);
  const inMatch = model.screen !== 'menu';
  const showGuide = model.guide !== null && model.panel === null && model.matchOver === null;
  const uiTarget = showGuide && !model.tourOpen ? (model.guide?.next?.uiTarget ?? null) : null;
  const bountyStreak = model.bountyStreak ?? model.topBar?.bountyStreak ?? 0;
  const showStatusPills =
    inMatch &&
    model.panel === null &&
    model.matchOver === null &&
    ((model.worldEvent !== undefined && model.worldEvent !== null) || bountyStreak > 0);
  const hasCornerContent =
    inMatch &&
    ((model.warOrder !== null && model.panel === null && model.matchOver === null) ||
      (showGuide && model.guide !== null) ||
      model.log.length > 0);
  return (
    <Names.Provider value={model.names}>
      {inMatch && model.starfall ? (
        <StarfallVignette urgent={model.topBar?.urgentClock === true} />
      ) : null}
      {inMatch && model.ultimateAura !== null ? <UltimateAura aura={model.ultimateAura} /> : null}
      {model.topBar === null ? null : (
        <TopBar
          model={model.topBar}
          followCam={model.topBar.followCam ?? model.followCam}
          followCamKey={keyOf(model.settings.values.bindings, 'toggleFollowCam')}
          actions={actions}
        />
      )}
      <div class="hud-center-top">
        {inMatch && model.spectator?.active === true ? (
          <SpectatorBanner spectator={model.spectator} actions={actions} />
        ) : null}
        {inMatch && model.panel === null && model.matchOver === null ? (
          <BossBar boss={model.boss} tick={model.readout.tick} />
        ) : null}
        {showStatusPills ? (
          <div class="hud-status-pills" aria-label="Live match events">
            {model.worldEvent !== undefined && model.worldEvent !== null ? (
              <WorldEventPill event={model.worldEvent} actions={actions} />
            ) : null}
            {bountyStreak > 0 ? <BountyStreakPill streak={bountyStreak} /> : null}
          </div>
        ) : null}
      </div>
      {inMatch &&
      model.ceremony !== null &&
      model.panel === null &&
      model.matchOver === null &&
      model.raid?.phase !== 'ended' ? (
        <Ceremony ceremony={model.ceremony} />
      ) : null}
      {inMatch &&
      model.ceremony === null &&
      model.warBanner !== null &&
      model.panel === null &&
      model.matchOver === null &&
      model.raid?.phase !== 'ended' ? (
        <WarBanner banner={model.warBanner} />
      ) : null}
      {model.raid === null ? null : (
        <RaidHud
          model={model.raid}
          guided={model.guide?.next?.unit ?? null}
          mission={model.activeMission}
          chronicle={model.chronicle ?? emptyChronicle()}
          receipt={model.lastRaidReceipt ?? null}
          comboChain={model.comboChain ?? null}
          liveObjectives={model.liveObjectives}
          nextMissionId={(() => {
            if (model.activeMission === null) return null;
            const next = CAMPAIGN_MISSIONS.find((m) => m.index === model.activeMission!.index + 1);
            return next !== undefined && isMissionUnlocked(next.id, model.campaign)
              ? next.id
              : null;
          })()}
          actions={actions}
        />
      )}
      {model.build === null ? null : (
        <BuildHud
          model={model.build}
          guided={model.guide?.next?.piece ?? null}
          guidedUnit={model.guide?.next?.unit ?? null}
          bossMonumentsCount={
            ['hm-3', 'sc-3', 'fs-3', 'sp-3'].filter((id) => (model.campaign.stars[id] ?? 0) > 0)
              .length
          }
          actions={actions}
        />
      )}
      {model.aid === null ? null : <AidHud model={model.aid} actions={actions} />}
      {model.replay === null ? null : <ReplayHud model={model.replay} actions={actions} />}
      {model.homeCall === null ? null : <HomeCall call={model.homeCall} actions={actions} />}
      {inMatch &&
      model.teamComms !== undefined &&
      model.teamComms !== null &&
      model.teamComms.hasPartner &&
      model.panel === null &&
      model.matchOver === null ? (
        <TeamComms model={model.teamComms} actions={actions} />
      ) : null}
      {model.combatFeed.length > 0 &&
      (model.raid !== null || model.aid !== null) &&
      model.panel === null &&
      model.matchOver === null ? (
        <CombatFeed items={model.combatFeed} />
      ) : null}
      {model.caption === null ? null : (
        <Caption text={model.caption} speaker={model.captionSpeaker} />
      )}
      {model.graphics === null ? null : <GraphicsNotice state={model.graphics} />}
      <GuideUiPointer target={uiTarget} />
      {model.tourOpen && model.panel === null && inMatch ? (
        <TutorialTour live={model.live} actions={actions} />
      ) : null}
      {hasCornerContent ? (
        <button
          type="button"
          class={cornerOpen ? 'panel corner-toggle on' : 'panel corner-toggle'}
          aria-expanded={cornerOpen}
          aria-label={cornerOpen ? 'Hide guide and log' : 'Show guide and log'}
          onClick={() => setCornerOpen((was) => !was)}
          data-testid="corner-toggle"
        >
          {cornerOpen ? 'Hide Guide' : 'Guide & Log'}
        </button>
      ) : null}
      <div class="top-left-hud">
        <ObjectivePill model={model} />
        {inMatch && model.panel === null && model.matchOver === null ? (
          <ExpeditionHud expedition={model.expedition} actions={actions} />
        ) : null}
        <div class={cornerOpen ? 'corner expanded' : 'corner'}>
          {inMatch &&
          model.warOrder !== null &&
          model.panel === null &&
          model.matchOver === null ? (
            <WarOrderCard order={model.warOrder} />
          ) : null}
          {showGuide && model.guide !== null ? (
            <Guide
              model={model.guide}
              readAloud={model.settings.values.readAloud}
              muted={model.settings.values.muted}
              voiceVolume={model.settings.values.voiceVolume}
              celebration={model.guideCelebration}
              tourOpen={model.tourOpen}
              actions={actions}
            />
          ) : null}
          {inMatch ? <Log lines={model.log} /> : null}
          <Readout model={model.readout} />
        </div>
      </div>

      {model.screen === 'menu' && model.panel === null ? (
        <MainMenu
          hasBlueprint={model.hasBlueprint}
          paragon={model.settings.values.paragon}
          rivals={model.settings.values.rivals}
          rivalPersonality={model.settings.values.rivalPersonality}
          matchMinutes={model.settings.values.matchMinutes}
          guide={model.settings.values.guide}
          account={model.account}
          campaign={model.campaign}
          mastery={model.mastery}
          chronicle={model.chronicle ?? emptyChronicle()}
          expeditionBestStage={model.expeditionBestStage}
          software={model.software}
          quality={model.settings.values.quality}
          actions={actions}
        />
      ) : null}
      {model.matchOver !== null && model.panel === null ? (
        <MatchOver
          model={model.matchOver}
          live={model.live}
          chronicle={model.chronicle ?? emptyChronicle()}
          receipt={model.lastMatchReceipt ?? null}
          actions={actions}
        />
      ) : null}
      {model.panel === 'pause' ? (
        <PauseMenu
          building={model.screen === 'build'}
          match={model.match}
          live={model.live}
          replay={model.screen === 'replay'}
          actions={actions}
        />
      ) : null}
      {model.panel === 'settings' ? (
        <SettingsPanel model={model.settings} actions={actions} />
      ) : null}
      {model.panel === 'codex' ? (
        <CodexPanel
          selectedParagon={model.settings.values.paragon}
          mastery={model.mastery}
          campaign={model.campaign}
          chronicle={model.chronicle ?? emptyChronicle()}
          actions={actions}
        />
      ) : null}
      {model.panel === 'campaign' ? (
        <CampaignModal
          progress={model.campaign}
          chronicle={model.chronicle ?? emptyChronicle()}
          mastery={model.mastery}
          selectedParagon={model.settings.values.paragon}
          actions={actions}
        />
      ) : null}
      {model.panel === 'armory' || model.panel === 'warforge' || model.panel === 'vault' ? (
        <ArmoryModal
          key={model.panel}
          initialTab={
            model.panel === 'warforge' ? 'forge' : model.panel === 'vault' ? 'vault' : 'paragons'
          }
          paragon={model.settings.values.paragon}
          chronicle={model.chronicle ?? emptyChronicle()}
          campaign={model.campaign}
          mastery={model.mastery}
          reveal={model.vaultReveal ?? null}
          software={model.software}
          quality={model.settings.values.quality}
          actions={actions}
        />
      ) : null}
      {model.activeStoryScene !== undefined && model.activeStoryScene !== null ? (
        <StoryDialogue
          scene={model.activeStoryScene}
          onComplete={() => actions.dismissStoryScene?.()}
          onTickSound={() => actions.playDialogueTick?.()}
        />
      ) : null}
      {model.rewardToast !== undefined && model.rewardToast !== null ? (
        <div class="panel reward-toast" role="status" aria-live="polite" data-testid="reward-toast">
          <span class="reward-toast-glyph" aria-hidden="true">
            <DustSparkIcon />
          </span>
          <div class="reward-toast-copy">
            <strong>{model.rewardToast.title}</strong>
            <small>{model.rewardToast.detail}</small>
          </div>
        </div>
      ) : null}
      {model.panel === 'community' ? (
        <CommunityModal
          community={model.community}
          account={model.account}
          citadelBiome={model.citadelBiome}
          hasBlueprint={model.hasBlueprint}
          actions={actions}
        />
      ) : null}
      {model.panel === 'help' ? (
        <HelpPanel bindings={model.settings.values.bindings} actions={actions} />
      ) : null}
      {model.panel === 'credits' ? <CreditsPanel actions={actions} /> : null}
      {model.panel === 'legal' ? <LegalModal onClose={() => actions.closePanel()} /> : null}
      {model.panel === 'account' ? (
        <AccountPanel
          model={model.account}
          chronicle={model.chronicle ?? emptyChronicle()}
          campaign={model.campaign}
          mastery={model.mastery}
          actions={actions}
        />
      ) : null}
      {model.panel === 'online' ? (
        <OnlinePanel
          model={model.online}
          matchMinutes={model.settings.values.matchMinutes}
          chronicle={model.chronicle ?? emptyChronicle()}
          mastery={model.mastery}
          hasBlueprint={model.hasBlueprint}
          rivals={model.settings.values.rivals}
          rivalPersonality={model.settings.values.rivalPersonality}
          expeditionBestStage={model.expeditionBestStage}
          community={model.community}
          account={model.account}
          citadelBiome={model.citadelBiome}
          actions={actions}
        />
      ) : null}
    </Names.Provider>
  );
}
