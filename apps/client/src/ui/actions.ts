/**
 * Everything the interface can ask the game to do. The interface calls these
 * and nothing else: it never touches the simulation or the controls directly.
 */
import type { TeamPingKind } from '@shattersky/protocol';
import type { SharedStronghold } from '../account/community.ts';
import type { CitadelSkyMood } from '../game/atmosphere-clock.ts';
import type { CampaignDifficulty, ChestTier } from '../game/chronicle.ts';
import type { OnlineKind } from '../game/lobby.ts';
import type { ParagonId } from '../game/paragons.ts';
import type { PresetId } from '../game/presets.ts';
import type { Settings } from '../game/settings.ts';
import type { QuickCalloutId } from '../game/team-comms.ts';
import type { DrawerTab } from '../game/tools/build-tool.ts';
import type { BiomeId } from '../render/biomes.ts';
import type { Panel } from './model.ts';

export interface UiActions {
  // Getting around
  playProvingGround(): void;
  /** Starts a quick match against one rival, with resources, building times and training. */
  playSkirmish(): void;
  /** Starts the same kind of match with four Wardens, each for themselves. */
  playFreeForAll(): void;
  playTeamMatch(): void;
  openBuilder(): void;
  /** Raids the saved blueprint. */
  raidBlueprint(): void;
  toMenu(): void;
  openPanel(panel: Panel): void;
  closePanel(): void;

  // Playing online
  /** Sets the name the other Wardens see. */
  setOnlineName(name: string): void;
  /** Sets the code of the match to join, as it is typed. */
  setOnlineCode(code: string): void;
  /** Makes a match on the match server and takes its first seat. */
  createOnline(kind: OnlineKind): void;
  /** Enters the quick-match matchmaking queue for `kind`. */
  quickMatchOnline(kind: OnlineKind): void;
  /** Joins the match whose code has been typed. */
  joinOnline(): void;
  /** Starts the match. Only the Warden who made it can. */
  startOnline(): void;
  /** Moves to an open seat of the lobby, which in a team match changes sides. */
  takeOnlineSeat(seat: number): void;
  /** Goes back to the match the player still holds a seat in. */
  comeBackOnline(): void;
  /** With no match server to call: shows the lobby with a stand-in inside the page. */
  tryOnlineStandIn(): void;

  // Raiding
  armSquad(unitType: string): void;
  armParagon(): void;
  armInvocation(invocation: string): void;
  pickPower(slot: 0 | 1 | 2): void;
  retreat(): void;
  /** Starts the same kind of raid again. */
  restart(): void;
  /**
   * In a match: sends the skyship at a rival, by seat, or goes to the raid
   * when it is already out.
   */
  startRaid(target: number): void;
  /** In a match: turns the view back to the player's own stronghold. */
  goHome(): void;
  /**
   * In a team match: turns the view to a partner's stronghold while it is
   * raided, to help defend it with the player's own Warden powers.
   */
  aidPartner(seat: number): void;

  // After the match
  /** Plays the best raid of the finished match again, from its start. */
  watchBestRaid(): void;
  /** Stops the replay, or lets it run on. */
  toggleReplay(): void;
  /** Plays the replay faster, and after the fastest at the match's own speed again. */
  speedUpReplay(): void;
  /** Leaves the replay for the scoreboard it was started from. */
  leaveReplay(): void;

  // Building
  pickPiece(type: string): void;
  /** Opens a tab of the build drawer. */
  openDrawerTab(tab: DrawerTab): void;
  /**
   * While the stronghold on screen is raided, the player's own or a
   * partner's: takes a Warden power in hand, or puts it back.
   */
  armWardenPower(power: string): void;
  rotateSelected(): void;
  /** Takes the selected building off the island. */
  removeSelected(): void;
  /** Raises the selected building one level. On the Starheart this is Ascension. */
  upgradeSelected(): void;
  /** Switches the selected defense to another of its modes, such as the Aether Repeater's. */
  setMode(mode: string): void;
  /** Puts one squad into training at the War Hall. */
  trainSquad(unitType: string): void;
  /** Re-arms every trap that has gone off and that the player can pay for. */
  rearmTraps(): void;
  /** Puts one Invocation into the Invocation Forge's queue. */
  prepareInvocation(invocation: string): void;
  /** Starts the Research Spire on the next level of a unit type or an Invocation. */
  startResearch(subject: string): void;
  /**
   * Sends one ready squad into a Garrison Hall, to defend: the player's own,
   * or with `host` the hall of a partner in that seat.
   */
  garrisonSquad(unitType: string, host?: number): void;
  /**
   * Sends one ready squad aboard a siege unit, to ride along on its next raid:
   * the player's own, or with `host` the siege unit of a partner in that seat.
   */
  loadSquad(unitType: string, host?: number): void;
  saveBlueprint(): void;
  buildNext(): void;
  /** Clears the island back to a lone Starheart. */
  startOver(): void;
  /** Loads one of the curated starter fortress layouts into the Stronghold Builder. */
  applyPreset(preset: PresetId): void;
  setTier(tier: number): void;
  /** Raids the stronghold as it stands in the builder. */
  raidThis(): void;

  /** Cycles local match simulation speed (1x -> 1.5x -> 2x -> 1x). */
  cycleSimSpeed(): void;
  /** Quickly mutes or unmutes all game audio from the top bar. */
  toggleMute(): void;
  /** Puts the guide away. Settings or the top bar brings it back. */
  hideGuide(): void;
  /** Switches the live in-game tutorial on or off in any mode. */
  toggleGuide(): void;
  /** Opens or closes the "What is everything?" interactive screen labels overlay. */
  toggleTour(): void;
  /** Switches tutorial read-aloud speech on or off. */
  toggleReadAloud(): void;
  /** Claims a glowing Sky-Drop relic resting on the player's own island. */
  claimSkyDrop(drop: number): void;

  // The account
  /** Opens the sign-in window. */
  signIn(): void;
  signOut(): void;
  /**
   * Takes a name the player typed. Returns the name the Warden has afterwards:
   * the typed one tidied up, or the name as it was when the typed one is refused.
   */
  renameWarden(name: string): string;
  /** Swaps the saved blueprint with the one that was put aside at sign-in. */
  bringBackBlueprint(): void;
  /** Tries again to reach the account, after it could not be reached. */
  retryAccount(): void;

  // Campaign, Biomes, Mastery & Community
  /** Switches the Home Citadel's 3D sky biome and persists it. */
  setCitadelBiome(biome: BiomeId): void;
  /** Switches the Home Citadel's live sky-light mood (Dawn / Noon / Dusk / Starfall). */
  setCitadelMood?(mood: CitadelSkyMood): void;
  /** Launches one of the 20 Sky-Conquest campaign islands (Standard, Heroic, or Mythic). */
  launchCampaignMission(missionId: string, difficulty?: CampaignDifficulty): void;
  /** Equips an unlocked 3D Crest Skin on a Paragon hero. */
  equipParagonSkin(paragon: ParagonId, skinId: string): void;
  /** Launches an immediate assault against a published community stronghold. */
  raidStronghold(stronghold: SharedStronghold): void;
  /** Publishes the Warden's Home Citadel to the Community Strongholds gallery. */
  publishHomeCitadel(title: string): void;
  /** Refreshes Community Strongholds and Global Leaderboard entries. */
  refreshCommunity(): void;
  /** Removes the Warden's published Community Stronghold. */
  unpublishStronghold?(): void;

  // Extended RTS controls, Replays, Multi-Blueprints & Data Rights
  seekReplay?(tick: number): void;
  cancelSelectedWork?(): void;
  cancelTraining?(index?: number): void;
  cancelInvocation?(index?: number): void;
  cancelResearch?(): void;
  dismissSquad?(unitType: string): void;
  unloadGarrison?(unitType: string): void;
  unloadSiege?(unitType: string): void;
  setTargetPriority?(priority: 'nearest' | 'strongest' | 'weakest'): void;
  saveBlueprintSlot?(tier: number): void;
  loadBlueprintSlot?(tier: number): void;
  exportAccountData?(): void;
  deleteAccountData?(): void;

  // Multi-wall selection & bulk upgrade/remove
  toggleWallSelectMode?(): void;
  selectWallRow?(): void;
  selectConnectedWalls?(): void;
  upgradeSelectedWalls?(): void;
  removeSelectedWalls?(): void;
  clearWallSelection?(): void;

  // Dynamic 2v2 team cooperation
  visitPartner?(seat: number): void;
  sendResources?(
    recipient: number,
    resource: 'skystone' | 'aether' | 'starshards',
    amount: number,
  ): void;
  lendWisp?(recipient: number | null): void;
  aidArmParagon?(): void;
  aidArmSquad?(unitType: string): void;
  aidPickPower?(slot: 0 | 1 | 2): void;
  recallAid?(): void;
  toggleTeamComms?(): void;
  setTeamPingMode?(kind: TeamPingKind | null): void;
  sendQuickCallout?(callout: QuickCalloutId): void;
  sendTeamChat?(text: string): void;

  // Shattersky 2.0: Sky-Expedition, Tactical Controls, Follow-Cam & Spectate
  /** Launches a 5-stage Roguelite Sky-Expedition (Solo when false/omitted, 2P Co-op when true). */
  playExpedition?(coop?: boolean): void;
  /** Arms or cancels the 1-charge mid-raid Rally Flare targeting cursor. */
  armRallyFlare?(): void;
  /** Toggles smooth Paragon Follow-Cam tracking (default shortcut: C). */
  toggleFollowCam?(): void;
  /** Instantly deploys affordable pieces of the saved blueprint during the Founding truce. */
  quickDeployBlueprint?(): void;
  /** Drafts a Sky-Expedition Relic by ID from the 3-card post-stage vault. */
  draftRelic?(relicId: string): void;
  /** Connects to an online match lobby or live match as a read-only spectator. */
  spectateOnline?(code?: string): void;
  /** Focuses or claims an active mid-match World Event beacon. */
  claimWorldEvent?(eventId: number): void;

  // Story Saga, Warden Chronicle, War-Forge, Talents, Sky-Relics & Astrolabe Vault
  /** Dismisses or completes the active Story Dialogue cutscene. */
  dismissStoryScene?(): void;
  /** Replays any unlocked Story Dialogue scene from the Campaign map. */
  replayStoryScene?(sceneId: string): void;
  /** Invests 1 Warden Talent Point into a 3-branch skill node. */
  investTalent?(talentId: string): void;
  /** Resets all spent Warden Talent Points for free. */
  resetTalents?(): void;
  /** Upgrades a troop or Invocation's permanent War-Forge rank (1..5). */
  upgradeForgeSubject?(subjectId: string): void;
  /** Crafts an unowned Sky-Relic using Astral Dust. */
  craftRelic?(relicId: string): void;
  /** Equips or unequips an owned Sky-Relic in the 3 active loadout slots. */
  toggleEquipRelic?(relicId: string): void;
  /** One-click equips owned Sky-Relics prioritizing a Sky-Faction to trigger Resonance. */
  equipFactionLoadout?(faction: 'hearthguard' | 'foundry' | 'observatory' | 'corsairs'): void;
  /** Plays a subtle parchment/brass foley tick when advancing Story Dialogue lines. */
  playDialogueTick?(): void;
  /** Opens an Astrolabe Vault chest using a Key or Starfire Crowns. */
  openVaultChest?(tier: ChestTier, payWithCrowns?: boolean): void;
  /** Clears the current chest reveal cards to open another or inspect rewards. */
  dismissVaultReveal?(): void;
  /** Claims today's 7-Day Tribute Streak reward. */
  claimDailyTribute?(): void;
  /** Claims a completed Daily Sky-Contract reward. */
  claimDailyContract?(contractId: string): void;
  /** Claims a Biome Star Milestone Treasure Chest (5★ / 10★ / 15★). */
  claimBiomeMilestone?(milestoneId: string): void;
  /** Claims a completed Warden Trophy Hall achievement reward. */
  claimAchievement?(achievementId: string): void;
  /** Claims all ready Tribute, Daily Sky-Contracts, and Trophy Hall rewards in one click. */
  claimAllVaultRewards?(): void;
  /** Continues a victorious 5-stage Sky-Expedition into Endless Sky-Ascension (Stage 6+). */
  ascendEndlessExpedition?(): void;
  /** Launches today's date-seeded Daily Rotating Sky-Trial Challenge fortress. */
  playDailyTrial?(): void;

  // Settings
  changeSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  /** Plays a short harmonic test chime so players can verify their live audio mix in Settings. */
  testAudioCue?(): void;
  beginRebind(action: string, place: number): void;
  clearBinding(action: string, place: number): void;
  resetBindings(): void;
}
