/**
 * Starts the game client: the 3D stage, the game that runs on it, and the
 * interface drawn over it. Everything of substance lives in `game/` and `ui/`.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { render } from 'preact';
import { GameAudio, type LineId, type SoundReport } from './audio/index.ts';
import { Game, type TestHooks } from './game/game.ts';
import { playLoopback } from './game/loopback.ts';
import { browserStore, loadSettings, tabStore } from './game/settings.ts';
import { createStage } from './game/stage.ts';
import './style.css';
import { App } from './ui/App.tsx';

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
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = message;
  document.body.append(box);
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (canvas === null || hudRoot === null) throw new Error('The page is missing its canvas.');

  const query = new URLSearchParams(window.location.search);
  const data = indexGameData(GAME_DATA);
  const store = browserStore();

  const stage = await createStage({
    canvas,
    data,
    forceWebGL: query.has('webgl'),
    quality: loadSettings(store).quality,
  });

  // Sound starts with the player's first click or key. Until then it is silent and costs nothing.
  const audio = new GameAudio(data);
  audio.attach(window);
  audio.attachInterface(hudRoot);

  const game = new Game({
    stage,
    data,
    query,
    store,
    tabStore: tabStore(),
    sounds: audio,
    labels: document.querySelector<HTMLElement>('#labels'),
    present: (model) => {
      // The interface's size is one number that every measurement in the style sheet follows.
      document.documentElement.style.setProperty(
        '--ui-scale',
        String(model.settings.values.uiScale),
      );
      hudRoot.dataset.screen = model.screen;
      render(<App model={model} actions={game} />, hudRoot);
    },
  });
  game.attach();
  // The words of a voice line go on screen while it is spoken. A Paragon is named; the announcer is not.
  audio.onCaption = (caption) => {
    const name = caption === null ? undefined : data.paragon(caption.speaker)?.name;
    game.showCaption(
      caption === null ? null : name === undefined ? caption.text : `${name}: ${caption.text}`,
    );
  };
  window.shattersky = {
    ...game.hooks(),
    sound: () => audio.report(),
    say: (line) => audio.say(line),
  };
  // The live path with a match server in this page: for tests, and for trying it out.
  if (query.get('live') === 'loopback') playLoopback(game, query);

  // A button that was clicked keeps the keyboard, so the next press of Space or
  // Enter would click it again instead of reaching the game. Give the keyboard back.
  hudRoot.addEventListener('click', (event) => {
    if (event.detail === 0) return; // Pressed from the keyboard: leave the focus where it is.
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && hudRoot.contains(active)) active.blur();
  });

  const loop = (time: number): void => {
    game.frame(time);
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
}

main().catch((error: unknown) => {
  console.error(error);
  fail(
    'Shattersky could not start its 3D view. Please try a current version of Chrome, Edge, Firefox or Safari.',
  );
});
