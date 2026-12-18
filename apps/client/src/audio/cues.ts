/**
 * Which sound goes with which event.
 *
 * The simulation says what happened during a tick (`SimEvent`). This file
 * turns each event into the sounds a player should hear: none, one or a few.
 * It only decides. `index.ts` works out where each one is and plays it.
 *
 * Two kinds of sound come out of here:
 * - Sounds with a place (`at`): a hit, a shot, a collapse. They are only
 *   given for the island the player is looking at, and are heard from where
 *   they happen.
 * - Signals with no place (`at` is null): the horn when your stronghold is
 *   scouted, the chime of a Sigil. They are heard wherever the player looks.
 *
 * An event, a shot or a power that is not named here is not an error: an
 * event stays silent, and a shot or a power gets a plain sound of its kind.
 * So another thread can add one without touching this file, and give it a
 * voice of its own later.
 */
import type { DataIndex } from '@shattersky/data';
import {
  fixedToFloat,
  type SimEvent,
  type StructureView,
  type TilePos,
  type Vec2,
  type Vec3,
  type WorldView,
} from '@shattersky/protocol';
import type { SoundBus } from './engine.ts';
import type { SoundName } from './sounds.ts';

/** A place on the island, in tiles: `x` east, `z` south, `y` up. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Cue {
  readonly sound: SoundName;
  /** Where it is heard from. Null for a signal that has no place. */
  readonly at: Place | null;
  /** Louder or softer than the sound's own level. */
  readonly gain: number;
  /** Seconds to wait before it plays. */
  readonly delay: number;
  /** Optional playback rate multiplier (e.g., damage-scaled weight or Sunlance focus ramp). */
  readonly rate?: number;
  /** Optional cancellation tag for delayed windups tied to a caster or structure. */
  readonly tag?: string;
  /** Optional 3D velocity vector (tiles/sec) for radial velocity Doppler pitch shift. */
  readonly velocity?: Place;
  /** Optional explicit mix bus override (e.g., `'ui'` for dry interface foley). */
  readonly bus?: SoundBus;
  /** True for urgent combat/world events eligible for directional off-screen stereo alerts. */
  readonly urgent?: boolean;
}

/** Who is listening, and to what. */
export interface Hearer {
  readonly world: WorldView;
  /** The seat of the player at this screen. */
  readonly localPlayer: number;
  /** The island on screen. */
  readonly island: number;
  readonly data: DataIndex;
}

/** Fast projectile visuals that carry velocity-driven Doppler pitch shifts. */
export const DOPPLER_PROJECTILES: ReadonlySet<string> = new Set([
  'cometShot',
  'boulder',
  'wreckage',
  'skyfall',
]);

/** Elemental accent voices paired with `comboBlast` for each deterministic combo kind. */
export const COMBO_ACCENT_SOUNDS: Readonly<Record<string, SoundName>> = {
  singularity: 'impactGravity',
  arcOverload: 'chainArc',
  firestormSweep: 'explosionFire',
};

/** Procedural voices for each interactive biome environmental hazard pulse. */
export const BIOME_HAZARD_SOUNDS: Readonly<Record<string, SoundName>> = {
  tailwindGust: 'coneGale',
  magmaFissure: 'explosionFire',
  frostSquall: 'castStasis',
  lightningConduit: 'chainArc',
};

/** The voice of each kind of shot, by the name in the game data's `visual`. */
export const SHOT_SOUNDS: Readonly<Record<string, SoundName>> = {
  bolt: 'shotBolt',
  spireShot: 'shotSpire',
  stormBolt: 'shotStorm',
  cometShot: 'shotComet',
  starRain: 'shotStarRain',
  repeaterBolt: 'shotRepeater',
  sunlanceBeam: 'shotSunlance',
  glintBolt: 'shotGlint',
  flareShot: 'shotFlare',
  blastEgg: 'shotEgg',
  gravityMote: 'shotGravity',
  dawnRay: 'shotDawn',
};

/** What each kind of shot sounds like when it arrives. */
export const IMPACT_SOUNDS: Readonly<Record<string, SoundName>> = {
  bolt: 'impact',
  spireShot: 'impactSpark',
  stormBolt: 'impactSpark',
  cometShot: 'explosion',
  starRain: 'impactStarRain',
  repeaterBolt: 'impactSpark',
  sunlanceBeam: 'impactSpark',
  glintBolt: 'impact',
  flareShot: 'explosionFire',
  blastEgg: 'explosion',
  starstrike: 'explosion',
  gravityMote: 'impactGravity',
  dawnRay: 'impactSpark',
  boulder: 'explosion',
  wreckage: 'explosion',
  skyfall: 'impactSkyfall',
};

/** The voice of each breath or wave. */
export const CONE_SOUNDS: Readonly<Record<string, SoundName>> = {
  galeWind: 'coneGale',
  shardBurst: 'coneShard',
  whaleBreath: 'coneBreath',
};

/** The voice of each shockwave that goes out all round. */
export const PULSE_SOUNDS: Readonly<Record<string, SoundName>> = {
  repulsorWave: 'pulseWave',
  starheartPulse: 'pulseHeart',
};

/** The voice of each kind of lightning or beam that leaps from raider to raider. */
export const CHAIN_SOUNDS: Readonly<Record<string, SoundName>> = {
  coilLightning: 'chainArc',
  prismBeam: 'chainBeam',
  sunlanceSplit: 'chainSunlance',
};

/**
 * What a defense sounds like as it gets ready to strike, by the same name: a
 * Gale Horn draws breath, a Repulsor Pylon hums, a Starheart swells harmonically,
 * a Cometcaster is drawn back.
 */
export const WINDUP_SOUNDS: Readonly<Record<string, SoundName>> = {
  galeWind: 'windupBreath',
  repulsorWave: 'windupCharge',
  stormBolt: 'windupCharge',
  starheartPulse: 'windupStarheart',
  starRain: 'windupStarRain',
  cometShot: 'windupLoad',
  shardBurst: 'windupLoad',
};

/**
 * A wind-up shorter than this many ticks is over before it could be heard:
 * the shot that follows speaks for it. Five ticks are a quarter of a second.
 */
const WINDUP_HEARD = 5;

export const INVOCATION_SOUNDS: Readonly<Record<string, SoundName>> = {
  starstrike: 'castStarstrike',
  mendingLight: 'castMending',
  battleHymn: 'castHymn',
  stasis: 'castStasis',
  tremor: 'castTremor',
  lightstep: 'castLightstep',
  veil: 'castVeil',
  gust: 'castGust',
};

export const PARAGON_POWER_SOUNDS: Readonly<Record<string, SoundName>> = {
  boulderHurl: 'powerHurl',
  groundSlam: 'powerSlam',
  titanform: 'powerTitan',
  lightningDash: 'powerDash',
  staticField: 'powerStatic',
  tempestRun: 'powerTempest',
  gravityWell: 'powerGravity',
  wreckageHurl: 'powerWreckage',
  skyfall: 'powerSkyfall',
  hardlightWall: 'powerHardlight',
  radiance: 'powerRadiance',
  dawnbreak: 'powerDawnbreak',
};

const WARDEN_POWER_SOUNDS: Readonly<Record<string, SoundName>> = {
  mend: 'wardenMend',
  ward: 'wardenWard',
  thunderclap: 'thunderclap',
};

/** A troop this heavy swings with weight. A Cragback is 600, a Kindling 40. */
const HEAVY_MASS = 250;

/**
 * Scales hit gain and pitch smoothly by damage dealt: a 5-dmg Kindling poke
 * sounds light and crisp, while a 400-dmg Colossus smash lands loud and heavy.
 */
function damageDynamics(amount: number): { readonly gain: number; readonly rate: number } {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 15;
  const norm = Math.max(0, Math.min(1, Math.log10(safe / 5 + 1) / Math.log10(400 / 5 + 1)));
  return {
    gain: 0.68 + norm * 0.64,
    rate: 1.1 - norm * 0.26,
  };
}

function ground(spot: Vec2): Place {
  return { x: fixedToFloat(spot.x), y: 0, z: fixedToFloat(spot.y) };
}

function air(spot: Vec3): Place {
  return { x: fixedToFloat(spot.x), y: fixedToFloat(spot.z), z: fixedToFloat(spot.y) };
}

function tile(spot: TilePos): Place {
  return { x: spot.tx + 0.5, y: 0, z: spot.ty + 0.5 };
}

function structureOf(world: WorldView, id: number): StructureView | undefined {
  return world.structures.find((structure) => structure.id === id);
}

const TICKS_PER_SECOND = 20;

function flightVelocity(from: Place, to: Place, ticks: number): Place {
  const safeTicks = Number.isFinite(ticks) && ticks > 0 ? ticks : 10;
  const seconds = Math.max(0.1, safeTicks / TICKS_PER_SECOND);
  return {
    x: (to.x - from.x) / seconds,
    y: (to.y - from.y) / seconds,
    z: (to.z - from.z) / seconds,
  };
}

function cometLaunchVelocity(target: Place, ticks: number): Place {
  const start: Place = {
    x: target.x + (target.x >= 22 ? 6 : -6),
    y: 28,
    z: target.z + (target.z >= 22 ? 6 : -6),
  };
  return flightVelocity(start, target, Number.isFinite(ticks) && ticks > 0 ? ticks : 16);
}

/** Looks a name up in a table. A name the table lacks, or one like `constructor`, gets the plain sound. */
function pick(
  table: Readonly<Record<string, SoundName>>,
  name: string,
  plain: SoundName,
): SoundName {
  return Object.hasOwn(table, name) ? table[name]! : plain;
}

/** The sounds one event calls for. */
export function cuesFor(event: SimEvent, hearer: Hearer): Cue[] {
  const { world, localPlayer, data } = hearer;
  const cues: Cue[] = [];
  const play = (
    sound: SoundName,
    at: Place | null,
    gain = 1,
    delay = 0,
    extra?: {
      readonly rate?: number;
      readonly tag?: string;
      readonly velocity?: Place;
      readonly bus?: SoundBus;
      readonly urgent?: boolean;
    },
  ): void => {
    const cue: Cue =
      extra === undefined
        ? { sound, at, gain, delay }
        : {
            sound,
            at,
            gain,
            delay,
            ...(extra.rate === undefined ? {} : { rate: extra.rate }),
            ...(extra.tag === undefined ? {} : { tag: extra.tag }),
            ...(extra.velocity === undefined ? {} : { velocity: extra.velocity }),
            ...(extra.bus === undefined ? {} : { bus: extra.bus }),
            ...(extra.urgent === undefined ? {} : { urgent: extra.urgent }),
          };
    cues.push(cue);
  };
  /** True if it happened on the island on screen. */
  const seen = (island: number): boolean => island === hearer.island;
  /** True if the player at this screen flies or suffers the raid. */
  const mine = (raid: number): boolean => {
    const found = world.raids.find((entry) => entry.id === raid);
    return (
      found !== undefined &&
      (found.defender === localPlayer || found.attackers.includes(localPlayer))
    );
  };

  switch (event.type) {
    case 'commandRejected':
      if (event.player === localPlayer) play('uiDenied', null);
      break;

    case 'matchPhaseChanged':
      if (event.phase === 'openWar') play('phaseWar', null);
      else if (event.phase === 'starfall') play('phaseStarfall', null);
      else if (event.phase === 'ended') play('matchEnd', null);
      break;

    case 'structurePlaced': {
      if (!seen(event.island)) break;
      const category = data.structure(event.structureType)?.category;
      play(category === 'wall' ? 'placeWall' : 'place', tile(event.tile));
      break;
    }
    case 'structureMoved':
      if (seen(event.island)) play('move', tile(event.tile));
      break;
    case 'structureModeSet': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      play('modeToggle', structure === undefined ? null : tile(structure.tile));
      break;
    }
    case 'structureRemoved':
      if (seen(event.island)) play('remove', tile(event.tile));
      break;
    case 'structureUpgradeStarted': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      play('buildStart', structure === undefined ? null : tile(structure.tile));
      break;
    }
    case 'structureCompleted': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      // Walls go up by the dozen: one chime for the lot is plenty.
      const wall = data.structure(event.structureType)?.category === 'wall';
      play('complete', structure === undefined ? null : tile(structure.tile), wall ? 0.5 : 1);
      break;
    }
    case 'ascended':
      if (event.player === localPlayer) play('ascended', null);
      break;
    case 'structureDamaged': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      const dyn = damageDynamics(event.amount);
      play('hitStone', structure === undefined ? null : tile(structure.tile), dyn.gain, 0, {
        rate: dyn.rate,
      });
      break;
    }
    case 'structureDestroyed': {
      if (!seen(event.island)) break;
      const category = data.structure(event.structureType)?.category;
      // A trap that has gone off made its own noise.
      if (category === 'trap') break;
      const sound: SoundName =
        category === 'core' ? 'collapseHeart' : category === 'wall' ? 'collapseWall' : 'collapse';
      play(sound, tile(event.tile), 1, 0, category === 'core' ? { urgent: true } : undefined);
      break;
    }
    case 'structureRebuilt': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      play('rebuilt', structure === undefined ? null : tile(structure.tile));
      break;
    }
    case 'trapSprung': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      play('trapSnap', at);
      const effect = data.structure(event.structureType)?.trap?.effect.kind;
      if (effect === 'blast') play('explosion', at, 1, 0.04);
      else if (effect === 'launch') play('spring', at, 1, 0.02);
      else if (effect === 'vortex') play('trapVortex', at, 1, 0.02);
      else if (effect === 'phantoms') play('trapPhantoms', at, 1, 0.03);
      break;
    }
    case 'trapsRearmed':
      if (event.player === localPlayer) play('rearm', null);
      break;

    case 'raidStarted':
      if (event.defender === localPlayer) play('hornScouted', null);
      else if (event.attackers.includes(localPlayer)) play('hornRaid', null);
      break;
    case 'raidAssaultStarted':
      if (seen(event.island) || mine(event.raid)) play('assault', null);
      break;
    case 'raidJoined':
      if (seen(event.island) || mine(event.raid) || event.player === localPlayer) {
        play('raidJoined', null);
      }
      break;
    case 'raidLeft':
      if (seen(event.island) || mine(event.raid) || event.player === localPlayer) {
        play('raidLeft', null);
      }
      break;
    case 'sigilEarned':
      if (seen(event.island) || mine(event.raid)) {
        play(
          event.sigil === 'ruin' ? 'sigil3' : event.sigil === 'heartfall' ? 'sigil2' : 'sigil1',
          null,
        );
      }
      break;
    case 'lootTaken': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      play('loot', structure === undefined ? null : tile(structure.tile));
      break;
    }
    case 'raidEnded': {
      const raiding = event.attackers.includes(localPlayer);
      if (!raiding && event.defender !== localPlayer) break;
      // A raider wants Sigils. A defender wants the raider to leave with none.
      const won = raiding ? event.sigils.length > 0 : event.sigils.length === 0;
      play(won ? 'victory' : 'raidOver', null);
      break;
    }
    case 'shieldRaised':
      if (event.player === localPlayer) play('shield', null);
      break;

    case 'squadTrained':
      if (event.player === localPlayer) play('trained', null);
      break;
    case 'invocationPrepared':
      if (event.player === localPlayer) play('prepared', null);
      break;
    case 'researchCompleted':
      if (event.player === localPlayer) play('research', null);
      break;

    case 'squadLaunched': {
      if (!seen(event.island)) break;
      const target = ground(event.at);
      const velocity = cometLaunchVelocity(target, event.landTick - event.tick);
      play('launch', target, 1, 0, { velocity });
      break;
    }
    case 'squadLanded': {
      if (!seen(event.island)) break;
      const paragon = data.paragon(event.unitType) !== undefined;
      play(paragon ? 'landingParagon' : 'landing', ground(event.at), 1, 0, { urgent: true });
      break;
    }
    case 'squadGarrisoned':
    case 'squadLoaded':
      if (event.player === localPlayer || event.host === localPlayer) play('garrisoned', null);
      break;
    case 'squadsReturned':
      // After the horn that ends the raid, not on top of it.
      if (event.player === localPlayer) play('returned', null, 1, 0.6);
      break;
    case 'garrisonSallied':
      if (seen(event.island)) play('sally', ground(event.at));
      break;
    case 'squadReleased':
      if (seen(event.island)) play('release', ground(event.at));
      break;

    case 'unitAttacked': {
      if (!seen(event.island)) break;
      // A shot or a breath makes its own sound when it leaves. A swing is heard here.
      const def = data.unit(event.unitType) ?? data.paragon(event.unitType);
      if (def?.attack?.delivery.kind !== 'melee') break;
      play(def.mass >= HEAVY_MASS ? 'swingHeavy' : 'swingLight', ground(event.at));
      break;
    }
    case 'unitMended':
      if (seen(event.island)) play('mend', ground(event.at));
      break;
    case 'unitDamaged': {
      if (!seen(event.island)) break;
      const dyn = damageDynamics(event.amount);
      play('hitUnit', ground(event.at), dyn.gain, 0, { rate: dyn.rate });
      break;
    }
    case 'unitKnockedBack':
      if (seen(event.island)) play('knockback', ground(event.at));
      break;
    case 'unitCrossedWall':
      if (seen(event.island)) play(event.way === 'blink' ? 'blink' : 'leap', ground(event.from));
      break;
    case 'unitDied':
      // A troop that flew home, or a phantom whose time was up, did not die.
      if (!seen(event.island) || event.cause === 'retreated' || event.cause === 'faded') break;
      play(
        event.cause === 'fell' ? 'fall' : event.cause === 'crushed' ? 'crushed' : 'death',
        ground(event.at),
      );
      break;

    case 'projectileFired': {
      if (!seen(event.island)) break;
      const sound = pick(SHOT_SOUNDS, event.visual, 'shotPlain');
      const from = air(event.from);
      const velocity =
        DOPPLER_PROJECTILES.has(event.visual) && event.to !== undefined
          ? flightVelocity(from, air(event.to), event.landTick - event.tick)
          : undefined;
      if (event.visual === 'sunlanceBeam') {
        const focus = Math.max(0, Math.min(10, structureOf(world, event.source)?.focus ?? 0));
        const rate = 0.94 + focus * 0.054;
        const gain = 0.86 + focus * 0.042;
        play(sound, from, gain, 0, { rate, velocity });
      } else {
        play(sound, from, 1, 0, velocity === undefined ? undefined : { velocity });
      }
      break;
    }
    case 'projectileLanded': {
      if (!seen(event.island)) break;
      const projectiles = world.projectiles;
      const proj =
        DOPPLER_PROJECTILES.has(event.visual) &&
        projectiles !== undefined &&
        typeof projectiles.find === 'function'
          ? projectiles.find((entry) => entry.id === event.projectile)
          : undefined;
      const velocity =
        proj !== undefined
          ? flightVelocity(air(proj.from), air(proj.to), proj.landTick - proj.launchTick)
          : undefined;
      play(
        pick(IMPACT_SOUNDS, event.visual, 'impact'),
        air(event.at),
        1,
        0,
        velocity === undefined ? undefined : { velocity },
      );
      break;
    }
    case 'shotBlocked':
      if (seen(event.island)) play('shotBlocked', air(event.at));
      break;
    case 'shotBent':
      if (seen(event.island)) play('shotBent', air(event.at));
      break;
    case 'coneStruck':
      if (seen(event.island)) play(pick(CONE_SOUNDS, event.visual, 'coneGale'), air(event.from));
      break;

    case 'pulseStruck':
      if (seen(event.island)) play(pick(PULSE_SOUNDS, event.visual, 'pulseWave'), ground(event.at));
      break;
    case 'chainStruck': {
      if (!seen(event.island)) break;
      const first = event.links[0];
      play(
        pick(CHAIN_SOUNDS, event.visual, 'chainArc'),
        first === undefined ? null : air(first.from),
      );
      break;
    }
    case 'structureWoke': {
      if (!seen(event.island)) break;
      const structure = structureOf(world, event.structure);
      play('woke', structure === undefined ? null : tile(structure.tile));
      break;
    }
    case 'structureWindup': {
      if (!seen(event.island) || event.strikeTick - event.tick < WINDUP_HEARD) break;
      const delivery = data.structure(event.structureType)?.weapon?.delivery;
      const visual = delivery !== undefined && 'visual' in delivery ? delivery.visual : '';
      const structure = structureOf(world, event.structure);
      play(
        pick(WINDUP_SOUNDS, visual, 'windupLoad'),
        structure === undefined ? null : tile(structure.tile),
        1,
        0,
        { tag: `structure:${event.structure}` },
      );
      break;
    }

    case 'invocationCast':
      if (seen(event.island))
        play(pick(INVOCATION_SOUNDS, event.invocation, 'cast'), ground(event.at));
      break;
    case 'paragonPowerUsed': {
      if (!seen(event.island)) break;
      const sound = pick(PARAGON_POWER_SOUNDS, event.power, 'power');
      // The slam is heard when it lands, a wind-up after the cast begins; tag by caster so it can be cancelled if interrupted.
      const windup =
        sound === 'powerSlam'
          ? (data.paragon(event.paragon)?.powers.find((power) => power.id === event.power)
              ?.windupMs ?? 0)
          : 0;
      play(
        sound,
        ground(event.at ?? event.from),
        1,
        windup / 1000,
        windup > 0 ? { tag: `caster:${event.unit}` } : undefined,
      );
      break;
    }
    case 'paragonDashed':
      if (seen(event.island)) play('dashStrike', ground(event.to));
      break;
    case 'wardenPowerUsed': {
      if (!seen(event.island)) break;
      const structure = event.structure === null ? undefined : structureOf(world, event.structure);
      const at =
        event.at !== null
          ? ground(event.at)
          : structure !== undefined
            ? tile(structure.tile)
            : null;
      play(pick(WARDEN_POWER_SOUNDS, event.power, 'wardenPower'), at);
      break;
    }
    case 'paragonRevived':
      if (seen(event.island)) play('revive', ground(event.at));
      else if (event.player === localPlayer) play('revive', null, 0.7);
      break;

    case 'skyDropLanded':
      if (event.island === localPlayer) play('skyDropLand', null, seen(event.island) ? 1 : 0.65);
      break;
    case 'skyDropClaimed':
      if (event.player === localPlayer) play('skyDropClaim', null, 1);
      break;
    case 'warOrderCompleted':
      if (event.player === localPlayer) play('warOrderDone', null, 1);
      break;

    case 'comboTriggered': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      const rate = event.kind === 'singularity' ? 0.9 : event.kind === 'arcOverload' ? 1.1 : 1;
      play('comboBlast', at, 1.05, 0, { rate, urgent: true });
      play(pick(COMBO_ACCENT_SOUNDS, event.kind, 'explosion'), at, 0.62, 0.035, { rate });
      break;
    }
    case 'perfectWard': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      play('perfectWard', at, 1.05, 0, { urgent: true });
      if (Array.isArray(event.knockedBack) && event.knockedBack.length > 0) {
        play('knockback', at, 0.65, 0.03);
      }
      break;
    }
    case 'rallyFlareUsed': {
      if (seen(event.island)) {
        play('rallyHorn', ground(event.at), 1, 0, { urgent: true });
      } else if (mine(event.raid) || event.player === localPlayer) {
        play('rallyHorn', null, 0.85);
      }
      break;
    }
    case 'bossPhaseShift': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      const gain = event.weakPointExposed ? 0.88 : event.phase >= 2 ? 1.06 : 0.72;
      const rate = event.weakPointExposed ? 1.08 : 1 - (event.phase - 1) * 0.05;
      play('bossShift', at, gain, 0, { rate, urgent: true });
      break;
    }
    case 'rimCrumble': {
      if (!seen(event.island)) break;
      play('rimCrumble', ground(event.at), 1, 0, { urgent: true });
      break;
    }
    case 'chainTopple': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      play('collapse', at, 1.05, 0, { rate: 0.92 });
      play('rimCrumble', at, 0.72, 0.06, { rate: 1.08 });
      break;
    }
    case 'biomeHazardPulse': {
      if (!seen(event.island)) break;
      const at = ground(event.at);
      const rate =
        event.kind === 'magmaFissure'
          ? 0.88
          : event.kind === 'tailwindGust'
            ? 1.08
            : event.kind === 'frostSquall'
              ? 1.06
              : 0.96;
      play(pick(BIOME_HAZARD_SOUNDS, event.kind, 'pulseWave'), at, 0.84, 0, { rate });
      break;
    }
    case 'worldEventTriggered': {
      const claimed = event.claimedBy !== null && event.claimedBy !== undefined;
      if (seen(event.island)) {
        play('worldEvent', ground(event.at), claimed ? 0.95 : 1.05, 0, {
          rate: claimed ? 1.12 : 1,
          urgent: !claimed,
        });
      } else {
        play('worldEvent', null, claimed ? 0.68 : 0.82, 0, { rate: claimed ? 1.1 : 1 });
      }
      break;
    }
    case 'relicDrafted':
      if (event.player === localPlayer) play('relicDraft', null, 1, 0, { bus: 'ui' });
      break;

    default:
      // Everything else is silent: Renown, and whatever is added later.
      break;
  }
  return cues;
}
