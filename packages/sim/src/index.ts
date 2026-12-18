/**
 * @shattersky/sim: the deterministic simulation.
 *
 * Start a match with `createSim`, feed it the commands of each tick with
 * `step`, and read `world` and the returned events. Everything else here is
 * for tools and tests.
 */
export { createSim, restoreSim, type SimOptions } from './sim.ts';
export {
  DEMO_REFERENCE,
  commandsForTick,
  createDemoScript,
  createDemoSetup,
  createShowcaseScript,
  createShowcaseSetup,
  createSkirmishScript,
  createSkirmishSetup,
  runDemoReference,
  type TimedCommand,
} from './demo.ts';
export { hashState } from './hash.ts';
export { matchStandings, renownSigilsAgainst, type TeamStanding } from './standings.ts';
export * as fx from './fx.ts';
export { nextInt, nextRange, nextU32, seedRng, type RngState } from './rng.ts';
export {
  BLUEPRINT_PROBLEMS,
  checkBlueprint,
  type BlueprintProblem,
  type BlueprintProblemKind,
  type BlueprintToCheck,
} from './blueprint.ts';
export { carryRoomOf, hasEconomy } from './context.ts';
export { wispSpeedBonusPermille } from './economy.ts';
export { footprintOf } from './geometry.ts';
export { modeOf, weaponOf } from './modes.ts';
export {
  NEUTRAL_SYNERGY,
  computeIslandSynergies,
  previewPlacementSynergies,
  type IslandSynergies,
  type StructureSynergy,
  type SynergyBadge,
  type SynergyKind,
  type SynergyLink,
  type SynergyStructure,
} from './synergies.ts';
export {
  ALLY_DEFENSE_CAP_PERMILLE,
  JOINT_RAID_CAP_PERMILLE,
  LENT_WISP_SPEED_PERMILLE,
  MAX_RESOURCE_AID_AMOUNT,
  RESOURCE_AID_COOLDOWN_TICKS,
  TEAM_BOND_BURST_THRESHOLD,
  TEAM_BOND_HASTE_PERMILLE,
} from './team.ts';
export {
  EXPEDITION_STAGE_SPECS,
  createExpeditionStageSetup,
  offerExpeditionRelics,
  type ExpeditionBiomeId,
  type ExpeditionStageSetupOptions,
  type ExpeditionStageSpec,
} from './expedition.ts';
export { spawnBossTitan, damageBossTitan, advanceBossTitans } from './bosses.ts';
export { checkAndTriggerCombo } from './combos.ts';
export { advanceBiomeHazards, hazardKindForBiome } from './hazards.ts';
export {
  PERFECT_WARD_WINDOW_TICKS,
  PERFECT_WARD_MIN_DAMAGE,
  RALLY_FLARE_DURATION_TICKS,
  MAX_QUICK_BLUEPRINT_PIECES,
} from './parry-rally.ts';
export {
  elevationAtTile,
  isFootprintWalkableInTopology,
  isTileWalkableInTopology,
  rangeBonusPermilleAt,
} from './topologies.ts';
export { advanceWorldEvents, updateBountyStreak } from './world-events.ts';
