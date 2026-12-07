/**
 * Plays a short match on a running match server and says how it went.
 *
 *   npm run server:check                              the live server
 *   npm run server:check -- http://localhost:8080     one on this machine
 *   npm run server:check -- --wait 15                 wait up to 15 minutes for the
 *                                                     server to run this code's build
 *   npm run server:check -- --tries 2                 play again once if it fails
 *
 * It ends with an error when the match could not be played. See
 * `live-check.ts` for what it plays.
 */
import { checkLiveServer, LIVE_MATCH_SERVER, type LiveReport } from './live-check.ts';

let address = LIVE_MATCH_SERVER;
let waitMinutes = 0;
let tries = 1;

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i] ?? '';
  if (arg === '--wait' || arg === '--tries') {
    const raw = args[i + 1];
    const value = Number(raw);
    if (raw === undefined || raw.trim() === '' || !Number.isFinite(value) || value < 0) {
      console.error(`${arg} needs a number after it.`);
      process.exit(2);
    }
    if (arg === '--wait') waitMinutes = value;
    else {
      if (!Number.isInteger(value) || value < 1) {
        console.error('--tries needs a whole number, at least 1.');
        process.exit(2);
      }
      tries = value;
    }
    i += 1;
  } else if (arg.startsWith('http://') || arg.startsWith('https://')) {
    address = arg;
  } else if (arg !== '--') {
    console.error(`Not an address or an option: ${arg}`);
    process.exit(2);
  }
}

console.log(`Playing a match on ${address}`);
let report: LiveReport | null = null;
for (let attempt = 1; attempt <= tries; attempt += 1) {
  report = await checkLiveServer({
    address,
    waitMs: waitMinutes * 60_000,
    say: (line) => console.log(line),
  });
  if (report.ok) break;
  console.log(`It did not work: ${report.problem}`);
  if (attempt < tries) {
    // A server that was being replaced at that moment forgets the match. Start a new one.
    console.log('Playing again in 30 seconds.');
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}

if (report?.ok === true) {
  console.log(
    `It worked. Match ${report.code} reached tick ${report.ticks}, a match against a bot was ` +
      `played too, the players agreed with ${report.checksumsAgreed} of the server's checksums ` +
      `and differed on none, at ${report.ticksPerSecond ?? '?'} ticks a second, with ` +
      `${report.roundTripMs ?? '?'} ms from a ping to its answer.`,
  );
  process.exit(0);
}
process.exit(1);
