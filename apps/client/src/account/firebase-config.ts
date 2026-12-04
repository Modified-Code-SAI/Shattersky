/**
 * Which Firebase project the game signs in to and saves to.
 *
 * This is the only file that holds the project's settings. They are public by
 * design: every browser that opens the game is sent them, and they give no
 * access by themselves. What a player may read and write is decided by the
 * security rules in `firestore.rules`, and the key is restricted to the game's
 * own addresses in the Google Cloud console.
 *
 * Nothing secret ever goes here: no service account key, no password, nothing
 * from the Firebase Admin SDK.
 *
 * While `FIREBASE_SETTINGS` is null no online service is set up. The game then
 * keeps a Warden's name, stronghold and record in the browser alone, and the
 * account window says so.
 */

/** The settings Firebase shows for a web app, under Project settings, Your apps. */
export interface FirebaseSettings {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly appId: string;
  readonly storageBucket?: string;
  readonly messagingSenderId?: string;
}

/**
 * The project Austin made for Shattersky. The match server runs in the same
 * Google project. Google Analytics is not used, so its measurement id is left out.
 */
export const FIREBASE_SETTINGS: FirebaseSettings | null = {
  apiKey: 'AIzaSyCwhDscNFuACixDQs03fwSQphgCPf7aeYw',
  authDomain: 'shattersky-5e4a6.firebaseapp.com',
  projectId: 'shattersky-5e4a6',
  appId: '1:1042613800890:web:64bdb10f3337e7c01f5783',
  storageBucket: 'shattersky-5e4a6.firebasestorage.app',
  messagingSenderId: '1042613800890',
};

/**
 * The settings for the Firebase emulator on a developer's own machine, chosen
 * with `?emulator` in the address. A project id that starts with `demo-` can
 * only ever reach an emulator.
 */
export const EMULATOR_SETTINGS: FirebaseSettings = {
  apiKey: 'demo-key',
  authDomain: 'demo-shattersky.firebaseapp.com',
  projectId: 'demo-shattersky',
  appId: 'demo-app',
};

/** Where a Warden's saved document lives: `wardens/{uid}`. */
export const WARDENS = 'wardens';

/** Where the match server keeps a Warden's live standings: `standings/{uid}`. */
export const STANDINGS = 'standings';
