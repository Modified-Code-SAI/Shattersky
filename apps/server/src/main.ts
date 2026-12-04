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
 *   used to verify signed-in Warden ID tokens with public Google certificates.
 */
import { fileURLToPath } from 'node:url';
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION } from '@shattersky/protocol';
import { createFirebaseVerifier } from './auth.ts';
import { wardenBots } from './bots.ts';
import { findOlderBuilds } from './older-builds.ts';
import type { Log } from './room.ts';
import { DEFAULT_ALLOWED_ORIGINS, MATCH_PATH, startServer } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin !== '');

// One line of JSON per event: Google Cloud's log viewer reads these as they are.
const log: Log = (event, details) => console.log(JSON.stringify({ event, ...details }));

const olderBuilds = findOlderBuilds(
  process.env.OLDER_BUILDS_DIR ?? fileURLToPath(new URL('./engines/', import.meta.url)),
  log,
);

const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID ?? '').trim();

const server = await startServer({
  port,
  allowedOrigins: origins.length > 0 ? origins : DEFAULT_ALLOWED_ORIGINS,
  olderBuilds,
  ...(firebaseProjectId === '' ? {} : { verifyToken: createFirebaseVerifier(firebaseProjectId) }),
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
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
