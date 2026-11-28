/**
 * Starts the match server. This is the file the container runs.
 *
 * Settings come from the environment, and none of them is a secret:
 * - `PORT`: the port to listen on. Google Cloud Run sets it. 8080 otherwise.
 * - `ALLOWED_ORIGINS`: the sites whose pages may connect, separated by
 *   commas. The game's own address on GitHub Pages when it is left out.
 */
import { GAME_DATA } from '@shattersky/data';
import { PROTOCOL_VERSION } from '@shattersky/protocol';
import { wardenBots } from './bots.ts';
import { DEFAULT_ALLOWED_ORIGINS, MATCH_PATH, startServer } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin !== '');

const server = await startServer({
  port,
  allowedOrigins: origins.length > 0 ? origins : DEFAULT_ALLOWED_ORIGINS,
  // A seat nobody takes is played by the server.
  createBot: wardenBots(),
  // One line of JSON per event: Google Cloud's log viewer reads these as they are.
  log: (event, details) => console.log(JSON.stringify({ event, ...details })),
});

console.log(
  JSON.stringify({
    event: 'listening',
    port: server.port,
    path: MATCH_PATH,
    protocolVersion: PROTOCOL_VERSION,
    contentVersion: GAME_DATA.contentVersion,
  }),
);

// Cloud Run asks the server to stop before it takes the machine away.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
