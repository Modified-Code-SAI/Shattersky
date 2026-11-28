/**
 * Where the Firebase emulator listens, for the tests that need one.
 *
 * `firebase emulators:exec` tells the command it runs through the
 * environment. The client's code is checked as browser code, which knows no
 * `process`, so it is reached for here by name.
 */
export function emulatorHosts(): { firestore: string | undefined; auth: string | undefined } {
  const env =
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  return { firestore: env.FIRESTORE_EMULATOR_HOST, auth: env.FIREBASE_AUTH_EMULATOR_HOST };
}
