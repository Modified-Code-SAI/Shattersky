/**
 * Starts the game client: the 3D stage, the game that runs on it, and the
 * interface drawn over it. Everything of substance lives in `game/` and `ui/`.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { render } from 'preact';
import { Account } from './account/account.ts';
import type { Cloud } from './account/cloud.ts';
import { EMULATOR_SETTINGS, FIREBASE_SETTINGS } from './account/firebase-config.ts';
import { GameAudio, type LineId, type SoundReport } from './audio/index.ts';
import { Game, type TestHooks } from './game/game.ts';
import { playLoopback } from './game/loopback.ts';
import {
  browserStore,
  loadSettings,
  qualityFromQuery,
  tabStore,
  type KeyValueStore,
} from './game/settings.ts';
import { createStage } from './game/stage.ts';
import './style.css';
import './ui/sky-atlas.css';
import { App } from './ui/App.tsx';
import { getSharedInputTracker, planFit } from './ui/ui-kit.ts';

declare global {
  interface Window {
    /** Where things are on screen, for browser tests and scripts. */
    shattersky?: TestHooks & {
      /** What the sound has been doing: whether it has started, and how much it has played. */
      sound(): SoundReport;
      /** Speaks one voice line, by its name in `src/audio/lines.ts`. */
      say(line: LineId): void;
    };
  }
}

function fail(message: string): void {
  document.getElementById('boot-splash')?.remove();
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = message;
  document.body.append(box);
}

/**
 * How the game reaches the online service, or null where there is none.
 *
 * The service's code is fetched only when this is called, which is when a
 * player signs in. Two addresses are for testing: `?cloud=stand-in` signs in
 * to a pretend service kept in the browser's own storage, and `?emulator`, on
 * a developer's machine, to the Firebase emulator.
 */
function cloudOpener(
  query: URLSearchParams,
  store: KeyValueStore | null,
): (() => Promise<Cloud>) | null {
  if (query.get('cloud') === 'stand-in') {
    if (store === null) return null;
    return async () =>
      (await import('./account/stand-in.ts')).openStandIn({ session: store, cloud: store });
  }
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const emulator = local && query.has('emulator');
  const settings = emulator ? EMULATOR_SETTINGS : FIREBASE_SETTINGS;
  if (settings === null) return null;
  return async () => (await import('./account/firebase.ts')).openFirebase(settings, emulator);
}

function setBootProgress(pct: number, text: string): void {
  const fill = document.getElementById('boot-fill');
  const status = document.getElementById('boot-status');
  if (fill !== null) fill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  if (status !== null) status.textContent = text;
}

function dismissBootSplash(): void {
  const splash = document.getElementById('boot-splash');
  if (splash === null || splash.classList.contains('boot-done')) return;
  setBootProgress(100, 'Ready');
  splash.classList.add('boot-done');
  window.setTimeout(() => splash.remove(), 340);
}

const SCREEN_ARIA: Readonly<Record<string, string>> = {
  menu: 'Shattersky main menu over live sky-island preview',
  home: 'Home Citadel 3D stronghold builder',
  skirmish: 'Active Shattersky stronghold battle',
  raid: 'Sky-island raid battlefield',
  replay: 'Replay of a Shattersky raid',
};

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (canvas === null || hudRoot === null) throw new Error('The page is missing its canvas.');

  setBootProgress(38, 'Loading game rules and 3D stage…');
  const query = new URLSearchParams(window.location.search);
  const data = indexGameData(GAME_DATA);
  const store = browserStore();

  const stage = await createStage({
    canvas,
    data,
    forceWebGL: query.has('webgl'),
    quality: qualityFromQuery(query, loadSettings(store).quality),
  });
  setBootProgress(78, 'Preparing account, audio, and interface…');

  const account = new Account({
    store,
    data,
    openCloud: cloudOpener(query, store),
    now: () => Date.now(),
  });

  // Sound starts with the player's first click or key. Until then it is silent and costs nothing.
  const audio = new GameAudio(data);
  audio.attach(window);
  audio.attachInterface(hudRoot);

  let lastUiScale: number | null = null;
  let lastSubtitleScale: number | null = null;
  let lastColorblind: string | null = null;
  let lastHighContrast: boolean | null = null;
  let lastReducedMotion: boolean | null = null;
  let lastScreen: string | null = null;
  let activeUiScale = 1;

  if (query.get('nohud') === '1') {
    document.documentElement.dataset.nohud = 'true';
  }
  getSharedInputTracker();

  const applyResponsiveFit = (): void => {
    const plan = planFit({
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      uiScale: activeUiScale,
    });
    document.documentElement.style.setProperty('--hud-fit', String(plan.fit));
    document.documentElement.dataset.topCompact = String(plan.topCompact);
    document.documentElement.dataset.bottomTight = String(plan.bottomTight);
  };
  applyResponsiveFit();
  window.addEventListener('resize', applyResponsiveFit);

  const game = new Game({
    stage,
    data,
    query,
    store,
    account,
    tabStore: tabStore(),
    sounds: audio,
    labels: document.querySelector<HTMLElement>('#labels'),
    present: (model) => {
      // The interface's size is one number that every measurement in the style sheet follows.
      const vals = model.settings.values;
      if (vals.uiScale !== lastUiScale) {
        lastUiScale = vals.uiScale;
        activeUiScale = vals.uiScale;
        document.documentElement.style.setProperty('--ui-scale', String(vals.uiScale));
        applyResponsiveFit();
      }
      if (vals.subtitleScale !== lastSubtitleScale) {
        lastSubtitleScale = vals.subtitleScale;
        document.documentElement.style.setProperty('--subtitle-scale', String(vals.subtitleScale));
      }
      if (vals.colorblindMode !== lastColorblind) {
        lastColorblind = vals.colorblindMode;
        if (vals.colorblindMode === 'none') delete document.documentElement.dataset.colorblind;
        else document.documentElement.dataset.colorblind = vals.colorblindMode;
      }
      if (vals.highContrast !== lastHighContrast) {
        lastHighContrast = vals.highContrast;
        if (vals.highContrast) document.documentElement.dataset.highContrast = 'true';
        else delete document.documentElement.dataset.highContrast;
      }
      if (vals.reducedMotion !== lastReducedMotion) {
        lastReducedMotion = vals.reducedMotion;
        if (vals.reducedMotion) document.documentElement.dataset.reduceMotion = 'true';
        else delete document.documentElement.dataset.reduceMotion;
      }
      if (model.screen !== lastScreen) {
        lastScreen = model.screen;
        hudRoot.dataset.screen = model.screen;
        canvas.setAttribute('aria-label', SCREEN_ARIA[model.screen] ?? 'Shattersky 3D stronghold');
      }
      render(<App model={model} actions={game} />, hudRoot);
      dismissBootSplash();
    },
  });
  game.attach();
  // The words of a voice line go on screen while it is spoken. A Paragon is named; the announcer is not.
  audio.onCaption = (caption) => {
    if (caption === null) {
      game.showCaption(null, null);
      return;
    }
    const name = data.paragon(caption.speaker)?.name;
    game.showCaption(
      name === undefined ? caption.text : `${name}: ${caption.text}`,
      caption.speaker,
    );
  };
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  if (import.meta.env.DEV || localHost || query.has('test') || navigator.webdriver) {
    window.shattersky = {
      ...game.hooks(),
      sound: () => audio.report(),
      say: (line) => audio.say(line),
    };
  }
  // Signed in the last time: signed in again, without holding up the game.
  account.start();
  // The live path with a match server in this page: for tests, and for trying it out.
  if (query.get('live') === 'loopback') playLoopback(game, query);

  // A button that was clicked keeps the keyboard, so the next press of Space or
  // Enter would click it again instead of reaching the game. Give the keyboard back.
  hudRoot.addEventListener('click', (event) => {
    if (event.detail === 0) return; // Pressed from the keyboard: leave the focus where it is.
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && hudRoot.contains(active)) active.blur();
  });

  let rafId = 0;
  const loop = (time: number): void => {
    rafId = 0;
    if (document.hidden) return;
    game.frame(time);
    rafId = window.requestAnimationFrame(loop);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else if (rafId === 0) {
      rafId = window.requestAnimationFrame(loop);
    }
  });
  rafId = window.requestAnimationFrame(loop);
}

main().catch((error: unknown) => {
  console.error(error);
  fail(
    'Shattersky could not start its 3D view. Please try a current version of Chrome, Edge, Firefox or Safari.',
  );
});
