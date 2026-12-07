/**
 * Waits until a published copy of the game serves a given commit.
 *
 *   node wait-for-build.ts https://example.github.io/Game/ 179cb73…
 *
 * After a publish, the servers in front of GitHub Pages can keep handing out
 * the build before for a short while. This asks for the build stamp
 * (version.json) until it names the commit just published, and gives up after
 * five minutes. The check after each publish runs it before the browser tests.
 */
const [address, commit] = process.argv.slice(2);
if (address === undefined || commit === undefined || !address.endsWith('/')) {
  console.error('Give the address of the game, ending in a slash, and the commit to wait for.');
  process.exit(2);
}

const GIVE_UP_AFTER_MS = 5 * 60 * 1000;
const started = Date.now();
let last = 'nothing yet';

while (Date.now() - started < GIVE_UP_AFTER_MS) {
  try {
    // A different address each time, so no server in between answers from memory.
    const response = await fetch(`${address}version.json?fresh=${Date.now()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) {
      const stamp = (await response.json()) as { commit?: string };
      if (stamp.commit === commit) {
        console.log(`${address} serves commit ${commit}.`);
        process.exit(0);
      }
      last = `commit ${stamp.commit ?? 'unknown'}`;
    } else {
      last = `an answer of ${response.status}`;
    }
  } catch (error) {
    last = error instanceof Error ? error.message : String(error);
  }
  await new Promise((resolve) => setTimeout(resolve, 5000));
}

console.error(`${address} still does not serve commit ${commit}. The last try gave: ${last}.`);
process.exit(1);
