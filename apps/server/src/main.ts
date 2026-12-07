/**
 * Starts the match server. This is the file the container runs.
 *
 * Settings come from the environment, and none of them is a secret:
 * - `PORT`: the port to listen on. Google Cloud Run sets it. 8080 otherwise.
 * - `ALLOWED_ORIGINS`: the sites whose pages may connect, separated by
 *   commas. The game's own address on GitHub Pages when it is left out.
 * - `OLDER_BUILDS_DIR`: the folder of the older builds of the game the server
 *   keeps (see older-builds.ts). The folder `engines` next to this file when
 *   it is left out, which is where the container has them.
 * - `FIREBASE_PROJECT_ID`: optional Firebase project id (`shattersky-5e4a6`)
 *   used to verify signed-in Warden ID tokens and persist standings/leaderboard
 *   to Cloud Firestore when running on Cloud Run.
 * - `DRAIN_TIMEOUT_MS`: graceful shutdown drain window in milliseconds
 *   (default `10000`) before remaining active matches are closed.
 */
import { fileURLToPath } from 'node:url';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION } from '@shattersky/protocol';
import { createFirebaseVerifier } from './auth.ts';
import { wardenBots } from './bots.ts';
import { createFirestoreStore } from './firestore-store.ts';
import { findOlderBuilds } from './older-builds.ts';
import type { Log } from './room.ts';
import {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_DRAIN_TIMEOUT_MS,
  MATCH_PATH,
  startServer,
} from './server.ts';
import { StandingsBook } from './standings.ts';

const rawPort = (process.env.PORT ?? '8080').trim();
const port = Number(rawPort);
if (rawPort === '' || !Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(JSON.stringify({ event: 'invalidConfig', field: 'PORT', value: rawPort }));
  process.exit(2);
}

const onCloudRun = process.env.K_SERVICE !== undefined;
const rawHops = (process.env.TRUSTED_PROXY_HOPS ?? (onCloudRun ? '1' : '0')).trim();
const trustedProxyHops = Number(rawHops);
if (rawHops === '' || !Number.isInteger(trustedProxyHops) || trustedProxyHops < 0) {
  console.error(
    JSON.stringify({ event: 'invalidConfig', field: 'TRUSTED_PROXY_HOPS', value: rawHops }),
  );
  process.exit(2);
}

const rawDrainMs = (process.env.DRAIN_TIMEOUT_MS ?? String(DEFAULT_DRAIN_TIMEOUT_MS)).trim();
const drainTimeoutMs = Number(rawDrainMs);
if (rawDrainMs === '' || !Number.isInteger(drainTimeoutMs) || drainTimeoutMs < 0) {
  console.error(
    JSON.stringify({ event: 'invalidConfig', field: 'DRAIN_TIMEOUT_MS', value: rawDrainMs }),
  );
  process.exit(2);
}

const allowLocalOrigins =
  process.env.ALLOW_LOCAL_ORIGINS === undefined
    ? !onCloudRun
    : process.env.ALLOW_LOCAL_ORIGINS.trim().toLowerCase() === 'true';

const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin !== '');

// One line of JSON per event: Google Cloud's log viewer reads these as they are.
const log: Log = (event, details) => console.log(JSON.stringify({ event, ...details }));

const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID ?? '').trim();
const verifyToken = firebaseProjectId === '' ? null : createFirebaseVerifier(firebaseProjectId);
const firestoreStore =
  firebaseProjectId === ''
    ? undefined
    : createFirestoreStore({
        projectId: firebaseProjectId,
        enabled: onCloudRun,
        log,
      });
const standings = new StandingsBook({}, undefined, firestoreStore);

const olderBuilds = findOlderBuilds(
  process.env.OLDER_BUILDS_DIR ?? fileURLToPath(new URL('./engines/', import.meta.url)),
  log,
  { verifyToken, standings },
);

const server = await startServer({
  port,
  allowedOrigins: origins.length > 0 ? origins : DEFAULT_ALLOWED_ORIGINS,
  allowLocalOrigins,
  trustedProxyHops,
  olderBuilds,
  verifyToken,
  standings,
  // A seat nobody takes is played by the server.
  createBot: wardenBots(),
  log,
});

console.log(
  JSON.stringify({
    event: 'listening',
    port: server.port,
    path: MATCH_PATH,
    protocolVersion: PROTOCOL_VERSION,
    contentVersion: GAME_DATA.contentVersion,
    alsoPlays: [...olderBuilds.keys()].sort((a, b) => b - a).join(' '),
  }),
);

// Cloud Run asks the server to stop before it takes the machine away.
let shuttingDown = false;
const shutdown = (signal: string): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  log('shuttingDown', { signal, drainTimeoutMs });
  const forceExit = setTimeout(() => process.exit(1), drainTimeoutMs + 5_000);
  forceExit.unref();
  void server.beginDrain(drainTimeoutMs).then(
    () => process.exit(0),
    (error: unknown) => {
      log('shutdownFailed', { error: error instanceof Error ? error.message : 'unknown' });
      process.exit(1);
    },
  );
};

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => shutdown(signal));
}
