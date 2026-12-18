import { GAME_DATA, indexGameData } from '@shattersky/data';
import { EVENT_TYPES, fixedFromFloat, type SimEvent, type WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  BIOME_HAZARD_SOUNDS,
  CHAIN_SOUNDS,
  COMBO_ACCENT_SOUNDS,
  CONE_SOUNDS,
  cuesFor,
  IMPACT_SOUNDS,
  INVOCATION_SOUNDS,
  PARAGON_POWER_SOUNDS,
  PULSE_SOUNDS,
  SHOT_SOUNDS,
  WINDUP_SOUNDS,
  type Hearer,
} from './cues.ts';
import { SOUND_NAMES } from './sounds.ts';

const data = indexGameData(GAME_DATA);

/** A world with one raid: seat 0 raids seat 1 on island 1, and a Bolt Turret stands there. */
const world = {
  raids: [{ id: 5, attackers: [0], defender: 1, island: 1, phase: 'assault' }],
  structures: [{ id: 40, type: 'boltTurret', owner: 1, island: 1, tile: { tx: 10, ty: 20 } }],
} as unknown as WorldView;

function hearer(change: Partial<Hearer> = {}): Hearer {
  return { world, localPlayer: 0, island: 1, data, ...change };
}

const at = { x: fixedFromFloat(12), y: fixedFromFloat(30) };
const up = { ...at, z: fixedFromFloat(2) };

function sounds(event: object, who: Hearer = hearer()): string[] {
  return cuesFor({ tick: 1, ...event } as SimEvent, who).map((cue) => cue.sound);
}

describe('which sound goes with which event', () => {
  it('names only sounds that exist and gives every Paragon power and Invocation a bespoke voice', () => {
    for (const table of [
      SHOT_SOUNDS,
      IMPACT_SOUNDS,
      CONE_SOUNDS,
      PULSE_SOUNDS,
      WINDUP_SOUNDS,
      CHAIN_SOUNDS,
      INVOCATION_SOUNDS,
      PARAGON_POWER_SOUNDS,
      COMBO_ACCENT_SOUNDS,
      BIOME_HAZARD_SOUNDS,
    ]) {
      for (const sound of Object.values(table)) expect(SOUND_NAMES).toContain(sound);
    }
    for (const paragon of GAME_DATA.paragons) {
      for (const power of paragon.powers) {
        expect(Object.hasOwn(PARAGON_POWER_SOUNDS, power.id), power.id).toBe(true);
      }
    }
    for (const invocation of GAME_DATA.invocations) {
      expect(Object.hasOwn(INVOCATION_SOUNDS, invocation.id), invocation.id).toBe(true);
    }
  });

  it('takes any event the simulation can send without complaint', () => {
    for (const type of EVENT_TYPES) {
      // An event with nothing in it but its name: whatever is missing, nothing may throw.
      expect(() => {
        try {
          cuesFor({ type, tick: 1, island: 9 } as unknown as SimEvent, hearer());
        } catch (error) {
          // Reading a field that a real event always has may fail. Anything else is a bug.
          if (!(error instanceof TypeError)) throw error;
        }
      }).not.toThrow();
    }
  });

  it('gives each defense its own voice, and a plain one to a shot it does not know', () => {
    const shot = (visual: string): string[] =>
      sounds({ type: 'projectileFired', visual, island: 1, from: up, to: up });
    expect(shot('bolt')).toEqual(['shotBolt']);
    expect(shot('spireShot')).toEqual(['shotSpire']);
    expect(shot('cometShot')).toEqual(['shotComet']);
    expect(shot('somethingNew')).toEqual(['shotPlain']);
    // A name that every object has must not be taken for a sound.
    expect(shot('constructor')).toEqual(['shotPlain']);
    expect(sounds({ type: 'projectileLanded', visual: 'cometShot', island: 1, at: up })).toEqual([
      'explosion',
    ]);
    expect(
      sounds({ type: 'coneStruck', visual: 'galeWind', island: 1, from: up, direction: 0 }),
    ).toEqual(['coneGale']);
    expect(
      sounds({ type: 'pulseStruck', visual: 'repulsorWave', island: 1, source: 40, at, radius: 0 }),
    ).toEqual(['pulseWave']);
  });

  it('plays the fight only for the island on screen', () => {
    const hit = { type: 'unitDamaged', unit: 3, island: 1, at, amount: 5, hp: 10, source: null };
    expect(sounds(hit)).toEqual(['hitUnit']);
    expect(sounds(hit, hearer({ island: 0 }))).toEqual([]);
  });

  it('places a sound where it happened', () => {
    const [cue] = cuesFor(
      { type: 'unitDamaged', tick: 1, unit: 3, island: 1, at, amount: 5, hp: 10, source: null },
      hearer(),
    );
    expect(cue?.at).toEqual({ x: 12, y: 0, z: 30 });
    const [struck] = cuesFor(
      { type: 'structureDamaged', tick: 1, structure: 40, island: 1, amount: 5, hp: 10, source: 3 },
      hearer(),
    );
    expect(struck?.sound).toBe('hitStone');
    expect(struck?.at).toEqual({ x: 10.5, y: 0, z: 20.5 });
  });

  it('sounds a swing for a troop that strikes by hand, and leaves a shot to the shot', () => {
    const attack = (unitType: string): string[] =>
      sounds({ type: 'unitAttacked', unit: 3, unitType, island: 1, at, target: 40 });
    expect(attack('kindling')).toEqual(['swingLight']);
    expect(attack('cragback')).toEqual(['swingHeavy']);
    expect(attack('orrinVale')).toEqual(['swingHeavy']);
    expect(attack('glintshot')).toEqual([]);
  });

  it('warns the defender with one horn and calls the raider with another', () => {
    const started = { type: 'raidStarted', raid: 5, attackers: [0], defender: 1, island: 1 };
    expect(sounds(started, hearer({ localPlayer: 1, island: 0 }))).toEqual(['hornScouted']);
    expect(sounds(started, hearer({ localPlayer: 0, island: 0 }))).toEqual(['hornRaid']);
    expect(sounds(started, hearer({ localPlayer: 2, island: 0 }))).toEqual([]);
  });

  it('chimes higher for each Sigil, wherever the player is looking', () => {
    const sigil = (name: string): string[] =>
      sounds({ type: 'sigilEarned', raid: 5, island: 1, sigil: name }, hearer({ island: 0 }));
    expect(sigil('breach')).toEqual(['sigil1']);
    expect(sigil('heartfall')).toEqual(['sigil2']);
    expect(sigil('ruin')).toEqual(['sigil3']);
  });

  it('ends a raid well for whoever got what they wanted', () => {
    const ended = (sigils: string[]): object => ({
      type: 'raidEnded',
      raid: 5,
      attackers: [0],
      defender: 1,
      island: 1,
      reason: 'timeUp',
      sigils,
      loot: {},
    });
    expect(sounds(ended(['breach']))).toEqual(['victory']);
    expect(sounds(ended([]))).toEqual(['raidOver']);
    expect(sounds(ended([]), hearer({ localPlayer: 1 }))).toEqual(['victory']);
    expect(sounds(ended(['breach']), hearer({ localPlayer: 1 }))).toEqual(['raidOver']);
    expect(sounds(ended(['breach']), hearer({ localPlayer: 3 }))).toEqual([]);
  });

  it('tells a wall from a building, and the Starheart from both', () => {
    const fell = (structureType: string): string[] =>
      sounds({
        type: 'structureDestroyed',
        structure: 40,
        structureType,
        owner: 1,
        island: 1,
        tile: { tx: 1, ty: 1 },
        toppleDirection: null,
      });
    expect(fell('wall')).toEqual(['collapseWall']);
    expect(fell('boltTurret')).toEqual(['collapse']);
    expect(fell('starheart')).toEqual(['collapseHeart']);
    expect(fell('snapmine')).toEqual([]);
  });

  it('snaps a trap and then does what the trap does', () => {
    const sprung = (structureType: string): string[] =>
      sounds({ type: 'trapSprung', structure: 41, structureType, island: 1, at });
    expect(sprung('snapmine')).toEqual(['trapSnap', 'explosion']);
    expect(sprung('launchPlate')).toEqual(['trapSnap', 'spring']);
  });

  it('sounds a death for a troop that falls, and nothing for one that flew home or faded', () => {
    const died = (cause: string): string[] =>
      sounds({ type: 'unitDied', unit: 9, unitType: 'kindling', owner: 0, island: 1, at, cause });
    expect(died('slain')).toEqual(['death']);
    expect(died('fell')).toEqual(['fall']);
    expect(died('retreated')).toEqual([]);
    // A phantom whose time was up.
    expect(died('faded')).toEqual([]);
  });

  it('holds the slam back until it lands', () => {
    const [cue] = cuesFor(
      {
        type: 'paragonPowerUsed',
        tick: 1,
        player: 0,
        paragon: 'orrinVale',
        unit: 9,
        power: 'groundSlam',
        slot: 1,
        island: 1,
        from: at,
        at: null,
      },
      hearer(),
    );
    expect(cue?.sound).toBe('powerSlam');
    expect(cue?.delay).toBeGreaterThan(0.3);
  });

  it('lets a defense be heard getting ready, when it takes long enough to hear', () => {
    const windup = (structureType: string, ticks: number): string[] =>
      sounds({
        type: 'structureWindup',
        structure: 40,
        structureType,
        island: 1,
        target: 3,
        strikeTick: 1 + ticks,
      });
    expect(windup('galeHorn', 10)).toEqual(['windupBreath']);
    expect(windup('repulsorPylon', 8)).toEqual(['windupCharge']);
    expect(windup('cometcaster', 10)).toEqual(['windupLoad']);
    // A Bolt Turret takes aim in a tenth of a second: its shot speaks for it.
    expect(windup('boltTurret', 2)).toEqual([]);
    // A defense nobody has named yet still gets a sound.
    expect(windup('somethingNew', 10)).toEqual(['windupLoad']);
    expect(windup('galeHorn', 10).length).toBe(1);
    expect(
      cuesFor(
        {
          type: 'structureWindup',
          tick: 1,
          structure: 40,
          structureType: 'galeHorn',
          island: 2,
          target: 3,
          strikeTick: 11,
        },
        hearer(),
      ),
    ).toEqual([]);
  });

  it('gives lightning that leaps its crackle, and a hidden defense the sound of its rising', () => {
    const chain = (visual: string): string[] =>
      sounds({
        type: 'chainStruck',
        visual,
        island: 1,
        source: 40,
        links: [{ unit: 3, from: up, at: up }],
      });
    expect(chain('coilLightning')).toEqual(['chainArc']);
    expect(chain('prismBeam')).toEqual(['chainBeam']);
    expect(chain('somethingNew')).toEqual(['chainArc']);
    const woke = { type: 'structureWoke', structure: 40, structureType: 'ambushCoil', island: 1 };
    expect(sounds(woke)).toEqual(['woke']);
    expect(sounds({ ...woke, island: 2 })).toEqual([]);
  });

  it('tells a player of their own squads coming and going, and nobody else', () => {
    const home = {
      type: 'squadsReturned',
      player: 0,
      raid: 5,
      unitType: 'kindling',
      count: 2,
      readyTick: 90,
    };
    expect(sounds(home)).toEqual(['returned']);
    expect(sounds(home, hearer({ localPlayer: 1 }))).toEqual([]);
    const lodged = { type: 'squadGarrisoned', player: 2, host: 0, unitType: 'kindling' };
    expect(sounds(lodged)).toEqual(['garrisoned']);
    expect(sounds({ ...lodged, type: 'squadLoaded' }, hearer({ localPlayer: 2 }))).toEqual([
      'garrisoned',
    ]);
    expect(sounds(lodged, hearer({ localPlayer: 1 }))).toEqual([]);
  });

  it('says no only to the player who was refused', () => {
    const refused = { type: 'commandRejected', player: 0, seq: 1, command: 'place', reason: 'x' };
    expect(sounds(refused)).toEqual(['uiDenied']);
    expect(sounds(refused, hearer({ localPlayer: 1 }))).toEqual([]);
  });

  it('maps all 9 Shattersky 2.0 events to bespoke procedural cues', () => {
    expect(
      sounds({
        type: 'comboTriggered',
        kind: 'singularity',
        owner: 0,
        island: 1,
        at,
        radius: fixedFromFloat(5),
        affected: [1, 2],
      }),
    ).toEqual(['comboBlast', 'impactGravity']);
    expect(
      sounds({
        type: 'comboTriggered',
        kind: 'arcOverload',
        owner: 0,
        island: 1,
        at,
        radius: fixedFromFloat(5),
        affected: [1],
      }),
    ).toEqual(['comboBlast', 'chainArc']);
    expect(
      sounds({
        type: 'comboTriggered',
        kind: 'firestormSweep',
        owner: 0,
        island: 1,
        at,
        radius: fixedFromFloat(5),
        affected: [1],
      }),
    ).toEqual(['comboBlast', 'explosionFire']);

    expect(
      sounds({
        type: 'perfectWard',
        defender: 1,
        island: 1,
        structure: 40,
        at,
        refundedAether: 50,
        knockedBack: [3],
      }),
    ).toEqual(['perfectWard', 'knockback']);

    expect(
      sounds({
        type: 'rallyFlareUsed',
        player: 0,
        raid: 5,
        island: 1,
        at,
        target: 40,
      }),
    ).toEqual(['rallyHorn']);
    expect(
      sounds(
        { type: 'rallyFlareUsed', player: 0, raid: 5, island: 1, at, target: null },
        hearer({ island: 0 }),
      ),
    ).toEqual(['rallyHorn']);

    expect(
      sounds({
        type: 'bossPhaseShift',
        boss: 99,
        bossId: 'verdantWarden',
        island: 1,
        phase: 2,
        weakPointExposed: false,
        at,
      }),
    ).toEqual(['bossShift']);

    expect(
      sounds({
        type: 'rimCrumble',
        crumble: 50,
        island: 1,
        at,
        radius: fixedFromFloat(2),
      }),
    ).toEqual(['rimCrumble']);

    expect(
      sounds({
        type: 'chainTopple',
        fromStructure: 40,
        toStructure: 41,
        island: 1,
        at,
        direction: 0,
      }),
    ).toEqual(['collapse', 'rimCrumble']);

    expect(
      sounds({
        type: 'biomeHazardPulse',
        hazard: 60,
        kind: 'tailwindGust',
        island: 1,
        at,
        radius: fixedFromFloat(4),
        direction: 0,
      }),
    ).toEqual(['coneGale']);
    expect(
      sounds({
        type: 'biomeHazardPulse',
        hazard: 61,
        kind: 'magmaFissure',
        island: 1,
        at,
        radius: fixedFromFloat(4),
        direction: null,
      }),
    ).toEqual(['explosionFire']);
    expect(
      sounds({
        type: 'biomeHazardPulse',
        hazard: 62,
        kind: 'frostSquall',
        island: 1,
        at,
        radius: fixedFromFloat(4),
        direction: null,
      }),
    ).toEqual(['castStasis']);
    expect(
      sounds({
        type: 'biomeHazardPulse',
        hazard: 63,
        kind: 'lightningConduit',
        island: 1,
        at,
        radius: fixedFromFloat(4),
        direction: null,
      }),
    ).toEqual(['chainArc']);

    const [worldSpawn] = cuesFor(
      {
        type: 'worldEventTriggered',
        tick: 10,
        eventId: 70,
        kind: 'starheartMeteor',
        island: 1,
        at,
        claimedBy: null,
        renownReward: 2,
      },
      hearer(),
    );
    expect(worldSpawn?.sound).toBe('worldEvent');
    expect(worldSpawn?.urgent).toBe(true);
    expect(
      sounds(
        {
          type: 'worldEventTriggered',
          eventId: 70,
          kind: 'bountySurge',
          island: 2,
          at,
          claimedBy: null,
          renownReward: 2,
        },
        hearer({ island: 1 }),
      ),
    ).toEqual(['worldEvent']);

    const [relicCue] = cuesFor(
      { type: 'relicDrafted', tick: 12, player: 0, relicId: 'aetherLens', stage: 2 },
      hearer({ localPlayer: 0 }),
    );
    expect(relicCue?.sound).toBe('relicDraft');
    expect(relicCue?.bus).toBe('ui');
    expect(
      sounds(
        { type: 'relicDrafted', player: 0, relicId: 'aetherLens', stage: 2 },
        hearer({ localPlayer: 1 }),
      ),
    ).toEqual([]);
  });

  it('attaches 3D flight velocity vectors for Doppler shifting on fast projectiles and squad launches', () => {
    const dest = { x: fixedFromFloat(32), y: fixedFromFloat(30), z: fixedFromFloat(0) };
    for (const visual of ['cometShot', 'boulder', 'wreckage', 'skyfall'] as const) {
      const [cue] = cuesFor(
        {
          type: 'projectileFired',
          tick: 10,
          projectile: 80,
          visual,
          island: 1,
          source: 40,
          from: up,
          to: dest,
          landTick: 30,
        },
        hearer(),
      );
      expect(cue?.velocity, visual).toBeDefined();
      expect(cue?.velocity?.x, visual).toBeCloseTo(20, 4);
    }

    const [launchCue] = cuesFor(
      {
        type: 'squadLaunched',
        tick: 10,
        squad: 5,
        unitType: 'kindling',
        owner: 0,
        island: 1,
        at,
        landTick: 30,
      },
      hearer(),
    );
    expect(launchCue?.sound).toBe('launch');
    expect(launchCue?.velocity).toBeDefined();
    expect(launchCue?.velocity?.y).toBeLessThan(-10);
  });
});
