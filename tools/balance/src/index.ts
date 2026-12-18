/**
 * @shattersky/balance: the headless raid runner, the bots, the stronghold
 * patterns and the balance reports.
 *
 * Everything here runs in a browser as well as in Node, so the game can seat
 * a bot and build a bot's stronghold without a server. The command-line
 * tools, `pnpm raid` and `pnpm balance`, are separate files.
 */
export { runRaid, stepRaid, type RaidMoment, type RaidReport, type RaidRun } from './raid.ts';
export { MAP_KEY, drawIsland } from './map.ts';

// The bots.
export {
  DIFFICULTIES,
  TRIALS,
  chooseRallyFlareCommand,
  createRaidBot,
  type Bot,
  type Difficulty,
  type RaidBotOptions,
} from './bots/raid-bot.ts';
export {
  createDefenseBot,
  findPerfectWardTarget,
  findSafeWorldEvent,
  type DefenseBotOptions,
  type PerfectWardThreat,
} from './bots/defense-bot.ts';
export {
  BUILDER_PATTERNS,
  createBuilderBot,
  type BuilderBot,
  type BuilderBotOptions,
} from './bots/builder-bot.ts';
export {
  ARMY_MIX,
  LIVE_TRIALS,
  createWardenBot,
  type BotTeamPing,
  type TeamAwareBot,
  type WardenBotOptions,
} from './bots/warden-bot.ts';
export {
  BOT_PERSONALITIES,
  BOT_PERSONALITY_IDS,
  invocationsForPersonality,
  personalityForSeat,
  personalityProfile,
  type BotPersonalityId,
  type BotPersonalityProfile,
} from './bots/personalities.ts';
export {
  bossPhasePressure,
  chooseBossTelegraphForWorld,
  chooseBossTelegraphTarget,
  scoreBossTelegraphSpot,
  type BossPhasePressure,
  type BossTelegraphDecision,
  type BossTelegraphInput,
} from './bots/boss-ai.ts';
export { driveBots } from './bots/drive.ts';
export {
  playBotMatch,
  startingMatch,
  startingSeat,
  type BotMatchReport,
} from './bots/bot-match.ts';

// Strongholds: checking a layout, and building one from a pattern.
export {
  assertLegalLayout,
  checkLayout,
  countByType,
  drawLayout,
  layoutCost,
  mirrorLayout,
  turnLayout,
  type Layout,
  type LayoutIssue,
} from './layouts/layout.ts';
export {
  PATTERN_IDS,
  PATTERN_NOTES,
  buildStronghold,
  type PatternId,
  type StrongholdOrder,
} from './layouts/patterns.ts';

// Balance runs.
export {
  PARAGON_SIDES,
  armiesFor,
  buildField,
  defenseDuelsFor,
  invocationSlots,
  powerKitFor,
  type Army,
  type DefenseMix,
  type FieldOptions,
  type Job,
  type ParagonSides,
  type PowerKit,
} from './balance/field.ts';
export { playField, playJob, type RaidRecord } from './balance/run.ts';
export {
  WIN_RATE_LIMIT,
  analyse,
  breaksTheRule,
  type BalanceReport,
  type Finding,
  type RaidSummary,
  type WinRate,
} from './balance/analyse.ts';
export { PARAGON_SIDES_NAMES, writeReport } from './balance/report.ts';
export { withChanges } from './balance/what-if.ts';
