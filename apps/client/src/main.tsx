/**
 * The placeholder client: one island under raid, drawn with simple shapes.
 *
 * It proves the pieces fit together. The simulation runs in the browser at 20
 * ticks a second, the renderer reads its state and events, and the camera
 * orbits the island. The real look and the real controls come later.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromFloat, type RejectReason, type SimEvent } from '@shattersky/protocol';
import { DEMO_REFERENCE, createDemoSetup, createSim, runDemoReference } from '@shattersky/sim';
import { render } from 'preact';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Mesh,
  MeshBasicMaterial,
  Plane,
  Raycaster,
  RingGeometry,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { DEFENDER, LOCAL_PLAYER, Session } from './game/session.ts';
import { EntityView } from './render/entities.ts';
import { createRenderer, fitToWindow } from './render/renderer.ts';
import { createWorld } from './render/scene.ts';
import './style.css';
import { Hud, SIGIL_NAMES, type HudActions } from './ui/Hud.tsx';
import { buildHudModel } from './ui/model.ts';

const REJECTIONS: Partial<Record<RejectReason, string>> = {
  outsideLandingRing: 'Squads can only land on the sandy ring.',
  noSquadReady: 'No squad of that kind is left.',
  notRaiding: 'The raid is over.',
};

const LOG_LINES = 6;
/** How long a finished raid stays on screen before the next one, when nobody is playing. */
const REPLAY_DELAY_MS = 7000;

function fail(message: string): void {
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = message;
  document.body.append(box);
}

async function main(): Promise<void> {
  const pageCanvas = document.querySelector<HTMLCanvasElement>('#scene');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (pageCanvas === null || hudRoot === null) throw new Error('The page is missing its canvas.');

  const query = new URLSearchParams(window.location.search);
  const data = indexGameData(GAME_DATA);
  const seedText = query.get('seed');
  const firstSeed = seedText === null ? Number.NaN : Number(seedText);
  let seed = Number.isSafeInteger(firstSeed) && firstSeed >= 0 ? firstSeed % 4294967296 : 1;

  const { renderer, backend } = await createRenderer(pageCanvas, {
    forceWebGL: query.has('webgl'),
  });
  // The renderer may have had to swap the canvas for a fresh one.
  const canvas = renderer.domElement;

  // -------------------------------------------------------------------------
  // The raid
  // -------------------------------------------------------------------------

  let log: string[] = [];
  let selected: string | null = null;
  let selfCheck: boolean | null = null;
  let framesPerSecond = 0;
  let dirty = true;
  let endedAt: number | null = null;

  const say = (line: string): void => {
    log = [...log, line].slice(-LOG_LINES);
  };

  const describe = (event: SimEvent): void => {
    switch (event.type) {
      case 'squadLanded':
        say(`A ${data.unit(event.unitType)?.name ?? event.unitType} squad landed.`);
        break;
      case 'structureDestroyed':
        say(`The ${data.structure(event.structureType)?.name ?? event.structureType} fell.`);
        break;
      case 'sigilEarned':
        say(`Sigil earned: ${SIGIL_NAMES[event.sigil]}.`);
        break;
      case 'raidEnded':
        say('The raid is over.');
        break;
      case 'commandRejected':
        if (event.player === LOCAL_PLAYER) say(REJECTIONS[event.reason] ?? 'That is not possible.');
        break;
      default:
        break;
    }
  };

  const startSession = (autoplay: boolean): Session =>
    new Session(seed, autoplay, {
      beforeStep: (sim) => entities.capture(sim.world),
      onEvent: (event) => {
        entities.onEvent(event);
        describe(event);
      },
    });

  // The island's size comes from the simulation, before anything is drawn.
  const island = createSim(createDemoSetup(seed)).world.islands[DEFENDER];
  if (island === undefined) throw new Error('The Proving ground has no island to show.');

  const world = createWorld(island, window.innerWidth / Math.max(1, window.innerHeight));
  const entities = new EntityView(world.scene, data, DEFENDER);
  let session = startSession(query.get('auto') !== '0');
  say('The assault begins.');

  fitToWindow(renderer, (aspect) => {
    world.camera.aspect = aspect;
    world.camera.updateProjectionMatrix();
  });

  const restart = (autoplay: boolean): void => {
    seed = (seed + 1) % 4294967296;
    entities.clear();
    selected = null;
    endedAt = null;
    log = [];
    session = startSession(autoplay);
    say('The assault begins.');
    dirty = true;
  };

  const actions: HudActions = {
    select: (unitType) => {
      selected = selected === unitType ? null : unitType;
      session.autoplay = false;
      dirty = true;
    },
    restart: () => restart(false),
  };

  // -------------------------------------------------------------------------
  // Camera and pointer
  // -------------------------------------------------------------------------

  const controls = new OrbitControls(world.camera, canvas);
  controls.target.set(world.centre.x, 1, world.centre.z);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 18;
  controls.maxDistance = 120;
  controls.maxPolarAngle = 1.45;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.7;
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
  });

  const marker = new Mesh(
    new RingGeometry(1.5, 1.8, 48),
    new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  world.scene.add(marker);

  const raycaster = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const pointer = new Vector2();
  const hit = new Vector3();

  /** The spot on the ground under the pointer, if it lies in the landing ring. */
  const landingSpot = (event: PointerEvent): { x: number; z: number } | null => {
    const box = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, world.camera);
    if (raycaster.ray.intersectPlane(ground, hit) === null) return null;
    const distance = Math.hypot(hit.x - world.centre.x, hit.z - world.centre.z);
    if (distance < world.buildRadius || distance > world.rimRadius) return null;
    return { x: hit.x, z: hit.z };
  };

  let pressed: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    pressed = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    const spot = selected === null ? null : landingSpot(event);
    marker.visible = spot !== null;
    if (spot !== null) marker.position.set(spot.x, 0.05, spot.z);
  });
  canvas.addEventListener('pointerleave', () => {
    marker.visible = false;
  });
  canvas.addEventListener('pointerup', (event) => {
    const start = pressed;
    pressed = null;
    // A drag turns the camera. Only a still click lands a squad.
    if (start === null || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
    if (selected === null) return;
    const spot = landingSpot(event);
    if (spot === null) {
      say(REJECTIONS.outsideLandingRing ?? '');
      dirty = true;
      return;
    }
    session.send({
      type: 'landSquad',
      unitType: selected,
      at: { x: fixedFromFloat(spot.x), y: fixedFromFloat(spot.z) },
      firstTarget: null,
    });
    const stock = session.sim.world.players[LOCAL_PLAYER]?.squads.find(
      (entry) => entry.unitType === selected,
    );
    // That was the last squad of its kind.
    if (stock !== undefined && stock.count <= 1) {
      selected = null;
      marker.visible = false;
    }
    dirty = true;
  });

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'r' || event.key === 'R') {
      restart(false);
      return;
    }
    const squads = session.sim.world.players[LOCAL_PLAYER]?.squads ?? [];
    const stock = squads[Number(event.key) - 1];
    if (stock !== undefined && stock.count > 0) actions.select(stock.unitType);
  });

  // -------------------------------------------------------------------------
  // The frame loop
  // -------------------------------------------------------------------------

  let lastTime: number | null = null;
  let lastTick = -1;
  let frames = 0;
  let framesSince = 0;

  void renderer.setAnimationLoop((time: number) => {
    const elapsed = lastTime === null ? 0 : Math.min(250, time - lastTime);
    lastTime = time;

    const blend = session.advance(elapsed);
    const sim = session.sim;
    if (sim.world.tick !== lastTick) {
      lastTick = sim.world.tick;
      dirty = true;
    }

    const raid = sim.world.raids[0];
    if (raid?.phase === 'ended') {
      endedAt ??= time;
      if (session.autoplay && time - endedAt > REPLAY_DELAY_MS) restart(true);
    }

    frames += 1;
    if (time - framesSince >= 1000) {
      framesPerSecond = Math.round((frames * 1000) / (time - framesSince));
      frames = 0;
      framesSince = time;
      dirty = true;
    }

    entities.update(sim.world, blend, elapsed / 1000, time / 1000);
    controls.update();
    renderer.render(world.scene, world.camera);

    if (dirty) {
      dirty = false;
      const model = buildHudModel(session.sim.world, data, {
        backend,
        checksum: session.sim.checksum(),
        selfCheck,
        framesPerSecond,
        selected,
        autoplay: session.autoplay,
        log,
      });
      render(<Hud model={model} actions={actions} />, hudRoot);
    }
  });

  // Runs the reference raid once on this machine and compares the checksum
  // with the one every other machine gets.
  window.setTimeout(() => {
    selfCheck = runDemoReference() === DEMO_REFERENCE.checksum;
    dirty = true;
  }, 300);
}

main().catch((error: unknown) => {
  console.error(error);
  fail(
    'Shattersky could not start its 3D view. Please try a current version of Chrome, Edge, Firefox or Safari.',
  );
});
