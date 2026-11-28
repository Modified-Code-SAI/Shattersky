# Accounts and saved data

A Warden's account keeps what should outlast a match: a name, a stronghold blueprint
and a record. This file says where that is kept, how two copies of it are brought
together, what the database looks like and who may touch it.

The code is in `apps/client/src/account/`. The security rules are in
`firestore.rules` at the top of the repository.

## What a player sees

- The main menu has a line with the Warden's name. It opens the Warden's own window:
  the name, where the save is kept, and the record.
- Signed out, everything is saved in the browser. The game plays the same with no
  network at all.
- Signed in with Google, everything is also saved to the account. On any other
  computer the player signs in and it is there.
- Signed in the last time, a player is signed in again the next time without being
  asked.

A build with no Firebase project named has nothing to sign in to. The window says so,
and has no sign-in button. See "Which project" below.

The name is the player's one name. "Play online" starts from it, and follows it until
another name is typed in that window. Before a Warden has chosen a name, "Play online"
keeps the one typed there, as it did before there were accounts.

## What is saved

| Part      | What it is                                                              |
| --------- | ----------------------------------------------------------------------- |
| Name      | The name the Warden chose, at most 20 characters                        |
| Blueprint | The stronghold layout saved in the builder: a tier and a list of pieces |
| Record    | Counts over the matches played to the end: played, won, raids, Sigils   |

The record counts matches played alone in the browser, so it proves nothing. What a
Warden earns in live matches (results, ratings, leagues, unlocks) is written by the
match server only, and kept apart from it. See "The database".

Not saved to the account: the settings (keys, camera, graphics). They stay with the
machine.

## The browser's copy comes first

Every change is written to the browser's storage at once. The game never waits for
the network. Signed in, each change is then brought together with the account's copy
and written back. That is also how a change made on another computer arrives.

| Key in the browser's storage | Holds                                                   |
| ---------------------------- | ------------------------------------------------------- |
| `shattersky.blueprint.v1`    | The blueprint, as before accounts existed               |
| `shattersky.account.v1`      | The name, the record, when each part was last changed,  |
|                              | which account this copy belongs to, and a blueprint put |
|                              | aside at sign-in                                        |

Nothing read back is trusted, from the browser or from the account: `sanitiseSave` in
`save.ts` turns whatever was saved into something the game can use, and a blueprint
the simulation would not accept is dropped.

## How two copies become one

Each part carries the moment it was last changed. The rules are in `save.ts`, and
`account.test.ts` plays them out between two "computers".

**The same account on two computers.** For the name and for the blueprint, the copy
changed last wins. The record takes the higher of each count: its numbers only ever
rise, so the higher one has seen more. The account's copy is read before every
write, so two computers signed in at once each keep what the other saved.

**A browser that was never signed in, at its first sign-in.** The account is what
the player has everywhere, so it wins wherever it holds something, and the browser
fills in what the account lacks. The two records share no match, so they are added
up. If both hold a blueprint and they differ, the browser's is **put aside**, not
thrown away: the window offers "Bring back the stronghold this browser held".

**A browser that holds another account's copy.** A second player signing in on the
same computer gets their own account and nothing of the first player's.

**When the account cannot be reached.** The game carries on with the browser's copy,
says so in the window, and catches up at the next change or when the player presses
"Try again".

**An account saved by a newer build.** A save says which version of the shape it
has (`v`). A build that meets a higher one leaves the account alone and says so.

## The database

Cloud Firestore, two collections:

| Document          | Holds                                               | Who reads | Who writes       |
| ----------------- | --------------------------------------------------- | --------- | ---------------- |
| `wardens/{uid}`   | A Warden's save, in the shape `saveToPlain` writes  | That      | That Warden      |
|                   |                                                     | Warden    |                  |
| `standings/{uid}` | What they earned in live matches: results, ratings, | That      | The match server |
|                   | leagues, unlocks                                    | Warden    | only             |

`uid` is the id Firebase Authentication gives a player. It never changes.

`firestore.rules` enforces the two right-hand columns, and for `wardens/{uid}` also
the shape of a save: only the known fields, a name of sensible length, counts that
are whole and not negative, a blueprint of at most 400 pieces, and the server's own
clock in `updatedAt`. The pieces of a blueprint are not checked one by one there:
the game checks each when it reads a blueprint, and **the match server must check a
blueprint again before a match uses it**, as the technical plan says.

`standings/{uid}` is not written by anything yet. Its shape is the match server's to
decide.

### For the match server

- `Account.idToken()` gives proof of who the player is, good for about an hour. A
  player who is not signed in is signed in as a guest first, so every player online
  has a `uid`. A guest who later signs in with Google keeps the same `uid`.
- The server checks the token with the Firebase Admin SDK (`verifyIdToken`) and reads
  `uid` from it. On Cloud Run the Admin SDK uses the service's own identity. No key
  file is needed, and none may ever be committed.
- The Admin SDK is not bound by the rules. That is how the server writes
  `standings/{uid}`.

## Which project

The game signs in to the Firebase project named in `FIREBASE_SETTINGS`, in
`apps/client/src/account/firebase-config.ts`. Those are the project's web settings,
which are public by design: every browser that opens the game is sent them.

- That file is the only one that may hold them. The release check lets a Firebase web
  key through in that file alone (`PUBLIC_KEY_FILES` in
  `tools/quality/src/release/privacy.ts`).
- The project has Authentication with the Google and Anonymous sign-in methods,
  `modified-code-sai.github.io` among its authorised domains, and Cloud Firestore in
  production mode.
- `firestore.rules` is published to the project by hand: Firestore Database, the Rules
  tab, paste the file, Publish. Publish it again whenever the file changes. Until it
  is published a signed-in player keeps playing, saved in the browser, and the window
  says the account could not take the save.
- The web key is restricted to the game's addresses in the Google Cloud console
  (APIs and services, Credentials, "Browser key (auto created by Firebase)"), since
  2026-11-28. Websites: `https://modified-code-sai.github.io/*`,
  `https://shattersky-5e4a6.firebaseapp.com/*` (the Google sign-in window runs there)
  and `http://localhost:5173/*`. Its list of services is the one Firebase gave it.
  A request with the key from any other site is refused. A new address the game is
  played from, such as its own domain one day, has to be added to that list and to
  the authorised domains in Firebase Authentication.
- With `FIREBASE_SETTINGS` set to `null` the game has no online service, and keeps
  everything in the browser.

Nothing secret goes into the repository at any step.

## Testing

| Command or address | What it does                                                                |
| ------------------ | --------------------------------------------------------------------------- |
| `pnpm test`        | The account's own rules, against a stand-in for the online service          |
| `pnpm test:e2e`    | `e2e/account.spec.ts`: the window, signed out and signed in to the stand-in |
| `pnpm rules`       | The security rules and the game's Firebase code, on the Firebase emulator   |
| `?cloud=stand-in`  | The page signs in to a pretend service kept in the browser's own storage    |
| `?emulator`        | On a developer's machine, the page signs in to the Firebase emulator        |

`pnpm rules` needs Java, and downloads the emulator the first time. It also runs on
the build server for every pull request that touches the rules or the account's code
(`.github/workflows/rules.yml`).

To try the real sign-in window by hand: start the emulator with
`pnpm dlx firebase-tools emulators:start --only auth,firestore --project demo-shattersky`,
run `pnpm dev`, and open `http://localhost:5173/?emulator`. The emulator's sign-in
window makes up a Google account on request. A project id that starts with `demo-`
can never reach a real project.

The Google sign-in window itself is the one piece no automatic test covers yet. It
is tried by hand against the emulator, and then against the real project.

## Not built yet

One blueprint for each tier, the Home Hold, the Codex, ratings and leagues, replays,
friends, deleting an account from inside the game, and settings that follow the
player. The design lists them under "What persists between sessions".
