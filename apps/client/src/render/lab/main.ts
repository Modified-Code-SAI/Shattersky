/**
 * The look lab: a page for judging the renderer on its own, away from the
 * game's menus and controls. It shows the reference island with the demo raid
 * running on it, and lets you change the time of day, the quality preset and
 * the camera.
 *
 * Open it at `lab.html`. Everything can also be set from the address:
 * `?quality=high&time=0.6&view=corner&webgl&raid=0&still&skip=200&hold&works&garrison&parade&defenses&powers&marks=build&viewer=1&shake=0&sharp=crisp`.
 * `?corner` alone is the reference corner.
 * `?webgpu` tries WebGPU in a browser where the game would otherwise use WebGL 2.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_MS, type WorldView } from '@shattersky/protocol';
import { commandsForTick, createDemoScript, createDemoSetup, createSim } from '@shattersky/sim';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  createStage,
  isQualityName,
  isSharpnessName,
  type SharpnessName,
  type Stage,
} from '../index.ts';
import { createDefenseShow, defenseData } from './defense-show.ts';
import { createGarrisonShow } from './garrison-show.ts';
import { CORNER_COMPANY, createParadeShow, paradeData, type AttackTimes } from './parade-show.ts';
import { isMarksShowName, marksShow } from './marks-show.ts';
import { createPowerShow } from './power-show.ts';

/** The island shown: the defender's, the one the demo raid lands on. */
const SHOWN_ISLAND = 1;

interface View {
  readonly from: readonly [number, number, number];
  readonly at: readonly [number, number, number];
}

/** Camera places, as offsets from the middle of the island. */
const VIEWS: Record<string, View> = {
  wide: { from: [40, 30, 52], at: [0, -2, 0] },
  corner: { from: [4, 8, 36], at: [0, 1.2, 12] },
  ground: { from: [9, 1.5, 24.5], at: [2, 1.6, 12] },
  under: { from: [44, -20, 40], at: [0, -8, 0] },
  top: { from: [0.01, 78, 0.02], at: [0, 0, 0] },
  // Where the reference corner is judged from. See `?corner`.
  reference: { from: [1.2, 4.8, 20], at: [-1.3, 1.5, 8] },
  // Over the meadow before the gate, where `?powers` uses every power.
  powers: { from: [0, 13, 28], at: [0, 0, 11] },
};

/**
 * How long each troop's attack is and when its blow lands, read from the model
 * list. Nothing, if the list cannot be read: the parade then guesses.
 */
async function attackTimes(): Promise<AttackTimes> {
  const times: Record<string, { hitMs: number; durationMs: number }> = {};
  try {
    const list: unknown = await (await fetch('models/manifest.json')).json();
    const units = (list as { units?: Record<string, unknown> }).units ?? {};
    for (const [type, entry] of Object.entries(units)) {
      const attack = (entry as { clips?: { attack?: { hitMs?: unknown; durationMs?: unknown } } })
        .clips?.attack;
      if (typeof attack?.hitMs === 'number' && typeof attack.durationMs === 'number') {
        times[type] = { hitMs: attack.hitMs, durationMs: attack.durationMs };
      }
    }
  } catch {
    // The parade does without.
  }
  return times;
}

function must<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (found === null) throw new Error(`The lab page is missing ${selector}.`);
  return found;
}

async function main(): Promise<void> {
  const query = new URLSearchParams(window.location.search);
  // `?parade` stands one of every modelled troop side by side. See parade-show.ts.
  // `?parade=250` says where on the rim, in degrees round from east.
  // `?corner` is the reference corner: one island, a few buildings, the three
  // first troops and the Paragon, standing, walking and striking by the walls.
  const corner = query.has('corner');
  const parading = query.has('parade') || corner;
  const times = parading ? await attackTimes() : {};
  // `?defenses` stands the seven later defenses on the meadow. See defense-show.ts.
  // `?defenses=200` says where on the rim, in degrees round from east.
  const defending = query.has('defenses');
  let gameData = parading ? paradeData(GAME_DATA, times) : GAME_DATA;
  if (defending) gameData = defenseData(gameData);
  const data = indexGameData(gameData);
  const askedQuality = query.get('quality');
  const quality = isQualityName(askedQuality) ? askedQuality : 'auto';
  // `?sharp=soft`, `clear`, `crisp` or `sharp` says how clearly small things read.
  const askedSharpness = query.get('sharp');

  const stage: Stage = await createStage({
    canvas: must<HTMLCanvasElement>('#scene'),
    data,
    forceWebGL: query.has('webgl'),
    anyWebGPU: query.has('webgpu'),
    quality,
    // `?shake=0` keeps the camera still at heavy moments. `?shake=1` shakes it
    // even where the system asks for less motion.
    ...(query.has('shake') ? { shake: Number(query.get('shake')) || 0 } : {}),
    ...(isSharpnessName(askedSharpness) ? { sharpness: askedSharpness } : {}),
  });

  const seed = Number(query.get('seed') ?? 1) || 1;
  const sim = createSim(createDemoSetup(seed));
  const script = createDemoScript();
  const island = sim.world.islands[SHOWN_ISLAND];
  if (island === undefined) throw new Error('The demo has no island to show.');
  stage.showIsland(island);
  const raid = query.get('raid') !== '0' && !(corner && !query.has('raid'));

  // `?works` shows one building going up and one being upgraded, over and over,
  // to judge how building work looks. The raid itself is not changed.
  const works = query.has('works');
  const WORK_TICKS = 240;
  // `?garrison` shows a garrison coming out of its hall and walking home again,
  // over and over. See garrison-show.ts.
  const garrison = query.has('garrison') ? createGarrisonShow(data, sim.world, island.id) : null;
  // The corner's company is drawn up before the gate.
  const bearing = ((Number(query.get('parade')) || (corner ? 98 : 68)) * Math.PI) / 180;
  const parade = parading
    ? createParadeShow(sim.world, island.id, bearing, times, corner ? CORNER_COMPANY : undefined)
    : null;
  const stood = ((Number(query.get('defenses')) || 135) * Math.PI) / 180;
  const defenses = defending ? createDefenseShow(sim.world, island.id, stood) : null;
  // `?powers` uses every power in the game in turn on the meadow. See power-show.ts.
  const powers = query.has('powers') ? createPowerShow(sim.world, island.id, data) : null;
  // `?viewer=1` looks through that player's eyes: a rival is not shown what lies hidden.
  if (query.has('viewer')) stage.setViewer(Number(query.get('viewer')) || 0);
  // With the raid off, the shows still need the steps to go by. `?hold` stops
  // them after the steps `?skip` asks for, to look at one moment for as long as it takes.
  const running =
    (raid || parade !== null || defenses !== null || powers !== null) && !query.has('hold');
  let idleSteps = 0;
  const shown = (): WorldView => {
    const tick = sim.world.tick + idleSteps;
    let world: WorldView = idleSteps === 0 ? sim.world : { ...sim.world, tick };
    if (garrison !== null) world = garrison.view(world);
    if (parade !== null) world = parade.view(world, tick);
    if (defenses !== null) world = defenses.view(world, tick);
    if (powers !== null) world = powers.view(world, tick);
    if (!works) return world;
    const began = Math.floor(world.tick / WORK_TICKS) * WORK_TICKS;
    let found = 0;
    const structures = world.structures.map((structure) => {
      const def = data.structure(structure.type);
      if (structure.island !== island.id || structure.state !== 'active') return structure;
      if (def === undefined || def.category === 'wall' || def.id === 'starheart') return structure;
      found += 1;
      if (found > 2) return structure;
      return {
        ...structure,
        state: found === 1 ? ('building' as const) : ('upgrading' as const),
        stateEndsTick: began + WORK_TICKS,
      };
    });
    return { ...world, structures };
  };

  const centreX = island.centre.x / 65536;
  const centreZ = island.centre.y / 65536;
  // `?marks=build` or `?marks=raid` lays the controls' marks on the meadow. See marks-show.ts.
  const marksName = query.get('marks');
  const marks = isMarksShowName(marksName)
    ? marksShow(marksName, data, centreX, centreZ, island.buildRadius / 65536)
    : null;
  const controls = new OrbitControls(stage.camera, stage.canvas);
  controls.enableDamping = true;
  controls.minDistance = 3;
  controls.maxDistance = 400;
  const setView = (name: string): void => {
    const view = VIEWS[name] ?? VIEWS.wide;
    if (view === undefined) return;
    stage.camera.position.set(centreX + view.from[0], view.from[1], centreZ + view.from[2]);
    controls.target.set(centreX + view.at[0], view.at[1], centreZ + view.at[2]);
    controls.update();
  };

  const time = must<HTMLInputElement>('#time');
  const qualityBox = must<HTMLSelectElement>('#quality');
  const viewBox = must<HTMLSelectElement>('#view');
  const grid = must<HTMLInputElement>('#grid');
  const ring = must<HTMLInputElement>('#ring');
  const readout = must<HTMLElement>('#readout');

  stage.dayTime = Number(query.get('time') ?? 0.3);
  time.value = String(stage.dayTime);
  time.addEventListener('input', () => {
    stage.dayTime = Number(time.value);
  });
  qualityBox.value = quality;
  qualityBox.addEventListener('change', () => {
    const value = qualityBox.value;
    stage.setQuality(isQualityName(value) ? value : 'auto');
  });
  viewBox.value =
    query.get('view') ??
    (corner ? 'reference' : query.has('powers') || marks !== null ? 'powers' : 'wide');
  viewBox.addEventListener('change', () => setView(viewBox.value));
  setView(viewBox.value);
  // `?from=8,5,12&at=0,1,0` puts the camera anywhere, measured from the island's middle.
  const triple = (name: string): [number, number, number] | null => {
    const parts = (query.get(name) ?? '').split(',').map(Number);
    const [x, y, z] = parts;
    if (parts.length !== 3 || x === undefined || y === undefined || z === undefined) return null;
    return parts.some(Number.isNaN) ? null : [x, y, z];
  };
  const from = triple('from');
  const at = triple('at');
  if (from !== null && at !== null) {
    stage.camera.position.set(centreX + from[0], from[1], centreZ + from[2]);
    controls.target.set(centreX + at[0], at[1], centreZ + at[2]);
    controls.update();
  }
  grid.checked = query.has('grid');
  ring.checked = query.has('ring');
  // The sharpness buttons, and the keys 1 to 4, flip between the levels on the
  // spot, so two of them can be compared on the same picture.
  const sharpnessBar = must<HTMLElement>('#sharpness');
  const sharpnessButtons = [...sharpnessBar.querySelectorAll<HTMLButtonElement>('button')];
  const showSharpness = (): void => {
    for (const button of sharpnessButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.sharpness === stage.sharpness));
    }
  };
  const setSharpness = (name: SharpnessName): void => {
    stage.setSharpness(name);
    showSharpness();
  };
  for (const button of sharpnessButtons) {
    button.addEventListener('click', () => {
      const name = button.dataset.sharpness;
      if (isSharpnessName(name)) setSharpness(name);
    });
  }
  window.addEventListener('keydown', (event) => {
    const name = sharpnessButtons[Number(event.key) - 1]?.dataset.sharpness;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
      return;
    if (isSharpnessName(name)) setSharpness(name);
  });
  showSharpness();
  sharpnessBar.hidden = query.has('bare');
  const facts = must<HTMLElement>('#facts');

  const panel = must<HTMLElement>('#panel');
  if (query.has('bare')) panel.style.display = 'none';
  else if (corner) {
    // The corner is there to be looked at: the controls wait behind a button.
    const options = must<HTMLButtonElement>('#options');
    panel.hidden = true;
    options.hidden = false;
    const hint = must<HTMLElement>('#hint');
    hint.hidden = false;
    // The corner is there to be judged. A browser whose graphics card is
    // turned off draws a rough, slow picture, so the page says when that is
    // what is on show and how to get the real one.
    if (stage.software) {
      hint.textContent =
        'This browser is drawing without its graphics card, so this is a rough, slow ' +
        'picture and not the real one. In Chrome or Edge, open Settings, search for ' +
        '“graphics acceleration”, turn it on and relaunch.';
      hint.classList.add('warning');
    }
    options.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      options.style.left = panel.hidden ? '' : '290px';
    });
  }

  // `?skip=200` runs the raid forward that many steps before the first picture.
  const skip = Math.max(0, Math.floor(Number(query.get('skip') ?? 0) || 0));
  /** Moves the raid on by one step, and tells the stage what happened in it. */
  const step = (): void => {
    stage.capture(shown());
    if (raid) {
      for (const event of sim.step(commandsForTick(script, sim.world.tick + 1))) {
        stage.onEvent(event);
      }
    } else {
      idleSteps += 1;
    }
    const tick = sim.world.tick + idleSteps;
    for (const event of garrison?.events(tick) ?? []) stage.onEvent(event);
    for (const event of parade?.events(tick) ?? []) stage.onEvent(event);
    for (const event of defenses?.events(tick) ?? []) stage.onEvent(event);
    for (const event of powers?.events(tick) ?? []) stage.onEvent(event);
  };
  let unseen = 0;
  for (let i = 0; i < skip; i++) {
    step();
    unseen += 1;
    // The stage sees each step, so that what has fallen by then has fallen in
    // the picture, and is told how long went by, so that an effect which began
    // on the last step is still in its first moment.
    if (i % 4 === 0 || i === skip - 1) {
      stage.prepare(shown(), (unseen * TICK_MS) / 1000);
      unseen = 0;
    }
  }

  let last: number | null = null;
  let owed = 0;
  let frames = 0;
  let shownAt = 0;
  const still = query.has('still');

  const frame = (now: number): void => {
    const elapsed = last === null ? 0 : Math.min(250, now - last);
    last = now;

    if (running) {
      owed = Math.min(owed + elapsed, TICK_MS * 5);
      while (owed >= TICK_MS) {
        owed -= TICK_MS;
        step();
      }
    }

    stage.setGrid(grid.checked ? 1 : 0);
    stage.setRingGlow(ring.checked ? 1 : 0);
    controls.update();
    if (marks !== null) stage.marks.show(marks, still ? 0 : elapsed / 1000);
    stage.frame(shown(), running ? owed / TICK_MS : 1, still ? 0 : elapsed / 1000);

    frames += 1;
    if (now - shownAt > 500) {
      shownAt = now;
      const stats = stage.stats;
      const size = stage.pictureSize();
      const rate = `${(1000 / stats.frameMs).toFixed(0)} frames a second`;
      const preset = `${stats.quality}${stats.auto ? ' (automatic)' : ''}`;
      // What to read out when asked how the picture is being drawn. A picture
      // drawn with fewer pixels than the screen shows it with is stretched to
      // fit, which softens it however it was drawn.
      const scale = window.devicePixelRatio;
      const onScreen = `${Math.round(stage.canvas.clientWidth * scale)} × ${Math.round(stage.canvas.clientHeight * scale)}`;
      facts.textContent = [
        `${stage.backend}, ${preset} quality`,
        `${size.width} × ${size.height} pixels drawn, ${onScreen} on screen`,
        rate,
        ...(stage.card === '' ? [] : [stage.card]),
      ].join(' · ');
      readout.textContent = [
        `${stage.backend}, ${preset}`,
        `${rate} (${stats.frameMs.toFixed(1)} ms)`,
        `${size.width} × ${size.height} pixels, ${stage.sharpness}`,
        `${stats.drawCalls} draw calls, ${(stats.triangles / 1000).toFixed(0)}k triangles`,
        `tick ${sim.world.tick}, ${sim.world.units.length} units`,
      ].join('\n');
      // For automated checks.
      const page = window as unknown as Record<string, unknown>;
      page.__stageStats = { ...stats, frames };
      page.__stageModels = stage.models;
      page.__stage = stage;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch((error: unknown) => {
  console.error(error);
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = 'The look lab could not start its 3D view.';
  document.body.append(box);
});
