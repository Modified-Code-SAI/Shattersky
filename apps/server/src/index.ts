/**
 * @shattersky/server: the match server.
 *
 * It holds a room for every live match, checks each command a player sends,
 * runs the same simulation the browsers run, and sends every player the
 * confirmed commands of each tick, with a checksum once a second. The
 * messages are in `@shattersky/protocol` (net.ts).
 *
 * - `startServer` is the real thing, on WebSockets. `main.ts` runs it.
 * - `MatchHost` is the same server with no sockets and no clock, for tests
 *   and for scripts that play a match with no browser.
 * - `ScriptedPlayer` is a player for such a script: it runs its own copy of
 *   the simulation, the way a browser does.
 */
export { createFirebaseVerifier, type TokenVerifier, type VerifiedUser } from './auth.ts';
export { DEFAULT_DIFFICULTY, wardenBots } from './bots.ts';
export {
  METADATA_TOKEN_URL,
  createFirestoreStore,
  createNoopStandingsStore,
  type FirestoreStoreOptions,
  type StandingsStore,
} from './firestore-store.ts';
export { MatchHost, type HostOptions, type Line } from './host.ts';
export {
  CHECKSUM_EVERY,
  CHECKSUM_TIMEOUT_TICKS,
  EMPTY_ROOM_MS,
  LOBBY_SEAT_GRACE_MS,
  MAX_ADAPTIVE_LEAD_TICKS,
  MAX_CHECKSUM_TIMEOUTS,
  MAX_SPECTATORS_PER_ROOM,
  MIN_ADAPTIVE_LEAD_TICKS,
  OVER_ROOM_MS,
  QUICK_MATCH_WAIT_MS,
  Room,
  adaptiveLeadTicksForRtt,
  type BotMaker,
  type Log,
  type Member,
  type Peer,
  type RoomOptions,
  type RoomState,
  type SeatBot,
  type Spectator,
} from './room.ts';
export { cleanCode, cleanName, parseClientMessage } from './parse.ts';
export { ScriptedPlayer } from './scripted-player.ts';
export {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_DRAIN_TIMEOUT_MS,
  MATCH_PATH,
  startServer,
  type RunningServer,
  type ServerOptions,
} from './server.ts';
export {
  MAX_EXPEDITION_STAGE,
  MIN_EXPEDITION_STAGE,
  clampExpeditionStage,
  createOnlineSetup,
  expeditionStageInfo,
  seatsAllowed,
  teamOf,
  type ExpeditionBiomeId,
  type ExpeditionStageInfo,
  type OnlineSetupOptions,
} from './setup.ts';
export {
  ABANDON_RATING_PENALTY,
  DEFAULT_SERVER_RATING,
  MIN_RATING,
  StandingsBook,
  serverLeagueFor,
  type ServerStanding,
} from './standings.ts';
