/**
 * A short soak on every test run, and proof that the soak notices trouble.
 *
 * The long soak runs every night on several machines. This one is small enough
 * to run with the unit tests, so a change that breaks determinism, or that
 * lets a hostile command through, is caught before it is pushed.
 */
import { GAME_DATA, RESOURCES, type ResourceAmounts } from '@shattersky/data';
import {
  fixedFromMilli,
  type PlayerCommand,
  type ResourcesView,
  type Simulation,
} from '@shattersky/protocol';
import { createSim, restoreSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { createDice, fold } from './dice.ts';
import { scenarioFor } from './scenarios.ts';
import { runSoak, type SoakEngine } from './soak.ts';

describe('the soak dice', () => {
  it('roll the same numbers on every machine', () => {
    const dice = createDice(1);
    expect([dice.u32(), dice.u32(), dice.u32()]).toEqual([2693262067, 11749833, 2265367787]);
    expect(fold(0, 1)).toBe(4018512496);
    expect(fold(123456789, 4294967295)).toBe(2418708586);
  });

  it('stay inside the range they are asked for', () => {
    const dice = createDice(7);
    for (let i = 0; i < 2000; i++) {
      const roll = dice.between(-3, 3);
      expect(roll).toBeGreaterThanOrEqual(-3);
      expect(roll).toBeLessThanOrEqual(3);
      expect(Number.isSafeInteger(roll)).toBe(true);
    }
    expect(dice.below(1)).toBe(0);
  });
});

/**
 * A test that plays whole raids takes as long as the game is big, and a build
 * server is slower than a desk. The usual five seconds is not a fair limit.
 */
const PLAYS_RAIDS = { timeout: 60_000 };

/** The first seeds whose raid is the match of this name. */
function seedsThatPlay(name: string, count: number): number[] {
  const seeds: number[] = [];
  for (let seed = 1; seeds.length < count && seed <= 1000; seed++) {
    if (scenarioFor(seed).name === name) seeds.push(seed);
  }
  return seeds;
}

describe('the determinism soak', () => {
  it('finds every promise kept over a short run', PLAYS_RAIDS, () => {
    const report = runSoak({ firstSeed: 1, raids: 15 });
    expect(report.failures).toEqual([]);
    expect(report.failureCount).toBe(0);

    // The run has to reach the parts of a raid that matter, or it proves little.
    expect(report.commands).toBeGreaterThan(1000);
    expect(report.accepted).toBeGreaterThan(50);
    expect(report.refused.malformed).toBeGreaterThan(50);
    expect(report.events.squadLanded).toBeGreaterThan(10);
    expect(report.events.structureDestroyed).toBeGreaterThan(5);
    expect(report.events.raidEnded).toBeGreaterThan(3);

    // The Garrison Hall and the Research Spire, which two of the matches have:
    // squads come out to fight, more are sent in, and research is finished.
    expect(report.events.garrisonSallied).toBeGreaterThan(1);
    expect(report.events.squadGarrisoned).toBeGreaterThan(1);
    expect(report.events.researchCompleted).toBeGreaterThan(5);
    expect(report.refused.garrisonFull).toBeGreaterThan(0);
  });

  it('reaches the walls, siege units and flyers of the match with two raids', PLAYS_RAIDS, () => {
    // Counted over twelve raids of that match alone, so that it does not hang
    // on how many of them a short run happens to hold. None of these can
    // happen without the units the match gives its armies. Each count is
    // given as measured over these twelve, and over the weakest twelve in a
    // row among the first 36 raids of the match, which is what another roll
    // of the dice might leave.
    const events: Record<string, number> = {};
    const refused: Record<string, number> = {};
    const landed: Record<string, number> = {};
    const cones: Record<string, number> = {};
    const add = (to: Record<string, number>, from: Readonly<Record<string, number>>): void => {
      for (const [key, count] of Object.entries(from)) to[key] = (to[key] ?? 0) + count;
    };
    for (const seed of seedsThatPlay('twoRaids', 12)) {
      const report = runSoak({ firstSeed: seed, raids: 1 });
      expect(report.failures).toEqual([]);
      add(events, report.events);
      add(refused, report.refused);
      add(landed, report.landed);
      add(cones, report.cones);
    }

    // The walls round every Starheart, and the Vaulters and Phasewalkers the
    // armies have: they leap and blink past them. Measured: 33, and 24.
    expect(events.unitCrossedWall).toBeGreaterThan(3);

    // The Siege Tortoises: the Wardens at home send squads aboard, and a
    // raider's squad comes out where its Tortoise falls. Measured: 12 squads
    // sent aboard and 5 let out, and 24 and 42 commands refused. The weakest
    // twelve: 12 and 5, and 13 and 41.
    expect(events.squadLoaded).toBeGreaterThan(0);
    expect(events.squadReleased).toBeGreaterThan(0);
    expect(refused.siegeFull).toBeGreaterThan(0);
    expect(refused.noSiegeUnit).toBeGreaterThan(0);

    // The flyers every army of the match has. Thunder Mantas fly over the
    // walls, and Mendwings heal the squads that have to break them. Measured:
    // 15 and 13 landed, and 76 mends. The weakest twelve: 14, 13 and 76.
    expect(landed.thunderManta).toBeGreaterThan(3);
    expect(landed.mendwing).toBeGreaterThan(3);
    expect(events.unitMended).toBeGreaterThan(3);

    // The Skywhale, whose breath is a cone: it takes the place of squads in
    // these armies, because it is as large as four of them. Measured: 14
    // landed and 96 breaths. The weakest twelve: 9 and 54.
    expect(landed.skywhale).toBeGreaterThan(3);
    expect(cones.whaleBreath).toBeGreaterThan(3);
  });

  it(
    'reaches the defenses that strike a cone, a ring or a chain, the later Invocations and Sol Maren, in the garrison match',
    PLAYS_RAIDS,
    () => {
      // Counted over twelve raids of that match alone, like the test above. Cones
      // are counted by what they look like: a raider that raises its Starheart
      // far enough can train a Skywhale here, and its breath is the same kind of
      // event. Chains are counted the same way, to tell the coil's from the
      // tower's, and waves, to tell the pylon's from a Starheart's.
      // Invocations are counted by which one was cast, and a Paragon's powers
      // by which one was used.
      const cones: Record<string, number> = {};
      const chains: Record<string, number> = {};
      const casts: Record<string, number> = {};
      const pulses: Record<string, number> = {};
      const powers: Record<string, number> = {};
      let woke = 0;
      let blocked = 0;
      let bent = 0;
      for (const seed of seedsThatPlay('garrison', 12)) {
        const report = runSoak({ firstSeed: seed, raids: 1 });
        expect(report.failures).toEqual([]);
        for (const [visual, count] of Object.entries(report.cones)) {
          cones[visual] = (cones[visual] ?? 0) + count;
        }
        for (const [visual, count] of Object.entries(report.chains)) {
          chains[visual] = (chains[visual] ?? 0) + count;
        }
        for (const [invocation, count] of Object.entries(report.casts)) {
          casts[invocation] = (casts[invocation] ?? 0) + count;
        }
        for (const [visual, count] of Object.entries(report.pulses)) {
          pulses[visual] = (pulses[visual] ?? 0) + count;
        }
        for (const [power, count] of Object.entries(report.powers)) {
          powers[power] = (powers[power] ?? 0) + count;
        }
        woke += report.events.structureWoke ?? 0;
        blocked += report.events.shotBlocked ?? 0;
        bent += report.events.shotBent ?? 0;
      }

      // The two Gale Horns, whose wind is fixed to the way they face, and the
      // Shard Scatterer, whose burst turns to its target. Measured: the horns
      // blow 46 times and the scatterer bursts 43 times. The weakest twelve in
      // a row among the first 36 raids of the match: 38 and 43. A stronghold
      // without them has neither in any of the 36.
      expect(cones.galeWind).toBeGreaterThan(3);
      expect(cones.shardBurst).toBeGreaterThan(3);

      // The Repulsor Pylon, whose shockwave goes out all round it. Measured: 14
      // waves, and 12 in the weakest twelve. Nothing else in the game has its
      // look, so a stronghold without the pylon has none.
      expect(pulses.repulsorWave).toBeGreaterThan(3);

      // The Ambush Coil, which lies hidden until a raider comes close. Measured:
      // it wakes 6 times, and 5 times in the weakest twelve. Its lightning
      // strikes 30 times, and 23 times in the weakest twelve. The Prism Tower's
      // beam strikes 103 times, and 103 in the weakest twelve. Nothing else in
      // the game wakes or has a chain, so a stronghold without the two has none.
      expect(woke).toBeGreaterThan(3);
      expect(chains.coilLightning).toBeGreaterThan(3);
      expect(chains.prismBeam).toBeGreaterThan(3);

      // The Invocations of the later tiers. The match's raider carries two of
      // each and casts often. A Tremor does its harm on the tick it is cast. A
      // Battle Hymn and a Stasis lie on the island and change what the troops
      // and the defenses there do, with no event of their own. Measured: 12
      // hymns, 10 Stasis and 11 Tremors. The weakest twelve: 9, 10 and 10. In
      // the other matches a Warden has to prepare one at a forge first.
      expect(casts.battleHymn).toBeGreaterThan(3);
      expect(casts.stasis).toBeGreaterThan(3);
      expect(casts.tremor).toBeGreaterThan(3);

      // A Lightstep carries troops over walls, a Veil hides them from the
      // defenses, and a Gust throws whatever stands in it along. A Gust has
      // to be aimed, and half the casts the soak makes have no heading, so it
      // is cast less often. Measured: 13 Lightsteps, 14 Veils and 7 Gusts.
      // The weakest twelve: 11, 11 and 5.
      expect(casts.lightstep).toBeGreaterThan(3);
      expect(casts.veil).toBeGreaterThan(3);
      expect(casts.gust).toBeGreaterThan(3);

      // A Gust also bends the shots flying through it, of both sides, so the
      // soak blows it where a shot comes down. A Gale Horn bends its foes'
      // shots too, but few of this match's raiders fire shots that fly, and
      // seldom through a horn's wind as it blows. Measured: 3 shots bent, and
      // 3 in the weakest twelve. No other power or defense bends a shot, so a
      // match without the two bends none.
      expect(bent).toBeGreaterThan(1);

      // Sol Maren, whom the match's raider brings, and who is landed early
      // and told to use her powers often, half of them aimed at a unit near
      // her. A Hardlight Wall and a Dawnbreak lie on the island, and a
      // Radiance heals at once. A wall says so when it stops a shot.
      // Measured: 10 walls, 19 Radiances and 9 Dawnbreaks, and 11 shots
      // stopped. The weakest twelve: 10, 14, 9 and 5. No other Paragon raises
      // a wall or calls a Dawnbreak, so a raider without her has none, and
      // stops no shot.
      expect(powers.hardlightWall).toBeGreaterThan(3);
      expect(powers.radiance).toBeGreaterThan(3);
      expect(powers.dawnbreak).toBeGreaterThan(3);
      expect(blocked).toBeGreaterThan(3);
    },
  );

  it('reaches Vessa Kirin at home in the showcase', PLAYS_RAIDS, () => {
    // Counted over twelve raids of that match. She defends, and is told to use
    // her powers often. A Lightning Dash says where she streaked and what it
    // struck, and each leap of a Tempest Run does the same. A Static Field
    // lies on the island, with no event of its own: at home no defense of her
    // foes stands in it. A dash needs a spot, and half the powers the soak
    // orders have none.
    const powers: Record<string, number> = {};
    const dashes: Record<string, number> = {};
    for (const seed of seedsThatPlay('showcase', 12)) {
      const report = runSoak({ firstSeed: seed, raids: 1 });
      expect(report.failures).toEqual([]);
      for (const [power, count] of Object.entries(report.powers)) {
        powers[power] = (powers[power] ?? 0) + count;
      }
      for (const [power, count] of Object.entries(report.dashes)) {
        dashes[power] = (dashes[power] ?? 0) + count;
      }
    }
    // Measured: 27 dashes, 12 leaps and 22 fields. The weakest twelve in a row
    // among the first 36 raids of the match: 16, 7 and 19. No other Paragon
    // dashes, leaps or raises a field, so a match without her has none.
    expect(dashes.lightningDash).toBeGreaterThan(0);
    expect(dashes.tempestRun).toBeGreaterThan(3);
    expect(powers.staticField).toBeGreaterThan(3);
  });

  it(
    'reaches Isolde Wren at home in the garrison match and on a raid in the showcase',
    PLAYS_RAIDS,
    () => {
      // Counted over twelve raids of each match. She defends the garrison
      // match and raids in the showcase, and in both is told to use her powers
      // often. A Gravity Well lies on the island and draws her foes and their
      // shots in, with no event of its own. Her Hurl throws the wreckage of a
      // fallen building near her, and is refused when none lies near enough.
      // Her Skyfall's boulder is a shot, and so is the wreckage.
      const wells: Record<string, number> = {};
      const refused: Record<string, number> = {};
      let hurled = 0;
      let skyfalls = 0;
      for (const name of ['garrison', 'showcase']) {
        for (const seed of seedsThatPlay(name, 12)) {
          const report = runSoak({ firstSeed: seed, raids: 1 });
          expect(report.failures).toEqual([]);
          wells[name] = (wells[name] ?? 0) + (report.powers.gravityWell ?? 0);
          refused[name] = (refused[name] ?? 0) + (report.refused.noWreckage ?? 0);
          hurled += report.shots.wreckageHurl ?? 0;
          skyfalls += report.shots.skyfall ?? 0;
        }
      }
      // Measured: 16 wells at home and 16 on a raid. The weakest twelve in a
      // row among the first 36 raids of each match: 16 and 15. No other
      // Paragon raises a well, so a match without her has none.
      expect(wells.garrison).toBeGreaterThan(3);
      expect(wells.showcase).toBeGreaterThan(3);
      // Measured: 3 Hurls thrown at home and 6 on a raid, 3 and 3 in the
      // weakest twelve. Most of the soak's Hurls find no wreckage near her:
      // 26 refused at home and 21 on a raid, and 16 and 9 in the weakest twelve.
      expect(hurled).toBeGreaterThan(1);
      expect(refused.garrison).toBeGreaterThan(3);
      expect(refused.showcase).toBeGreaterThan(3);
      // Measured: 11 Skyfalls at home and 10 on a raid, 10 and 8 in the
      // weakest twelve.
      expect(skyfalls).toBeGreaterThan(6);
    },
  );

  it('trains squads and starts raids in the matches on the clock', PLAYS_RAIDS, () => {
    // There nobody has room for an army without a Muster Field, or raids
    // without a Sky Dock. In the other matches both are free, so the run above
    // cannot tell. These two are counted on their own, over six raids of
    // each: one raid alone varies more than the difference it has to show.
    //
    // Each bound lies between two sums measured over those six raids. With
    // strongholds that lack the two buildings 1 squad is trained in the
    // quick match and none in the research match, and no raid starts in
    // either: only what the commands happen to build for themselves. With the
    // buildings 27 and 32 squads are trained, and 11 and 7 raids start. The
    // weakest six in a row among the first 36 raids of each: 21 and 22, and 8
    // and 5.
    //
    // A War Hall trains only the troops of its level's tier and below. Two
    // Wardens of the quick match have one of level 1, and a Warden in either
    // match may ascend past theirs, so a Warden is refused a troop their War
    // Hall is too low for. Measured: 14 and 16 refusals. The weakest six: 10
    // and 3. Without the rule there are none.
    const least = {
      quickMatch: { trained: 8, raids: 5, tooLow: 3 },
      research: { trained: 8, raids: 2, tooLow: 0 },
    };
    for (const [name, bound] of Object.entries(least)) {
      let trained = 0;
      let raids = 0;
      let tooLow = 0;
      for (const seed of seedsThatPlay(name, 6)) {
        const report = runSoak({ firstSeed: seed, raids: 1 });
        expect(report.failures).toEqual([]);
        trained += report.events.squadTrained ?? 0;
        raids += report.events.raidStarted ?? 0;
        tooLow += report.refused.needsUpgrade ?? 0;
      }
      expect(trained, `squads trained in ${name}`).toBeGreaterThan(bound.trained);
      expect(raids, `raids started in ${name}`).toBeGreaterThan(bound.raids);
      expect(tooLow, `troops refused for the War Hall's level in ${name}`).toBeGreaterThan(
        bound.tooLow,
      );
    }
  });

  it(
    'reaches a busy Spire, a returning Paragon, partners on a raid, the Aether Repeaters and the Sunlances in the research match',
    PLAYS_RAIDS,
    () => {
      // Counted over twelve raids of that match alone. The short run above
      // holds two of them, and that is too few: a Paragon comes back in only
      // a third of the raids of this match, so two of them have none most of
      // the time. Neither count can be above nothing without its building.
      let busy = 0;
      let back = 0;
      let left = 0;
      let halfLanded = 0;
      let switched = 0;

      // Three things that no event tells, so the test looks at the world as
      // the raid is played: which mode a defense was in when it fired, a
      // Repeater whose Warden cannot pay for a shot holding its fire while a
      // raider is in its reach, and a Sunlance's beam striking again a raider
      // it has struck already.
      const paying = GAME_DATA.structures.filter((def) => def.shotCost !== undefined);
      const shotsIn: Record<string, number> = {};
      let grown = 0;
      const focusWas = new Map<number, number>();
      let dryRaids = 0;
      let dry = false;
      const canPay = (resources: ResourcesView, cost: ResourceAmounts): boolean =>
        RESOURCES.every((resource) => resources[resource] >= (cost[resource] ?? 0));
      const holdsFire = (sim: Simulation): boolean =>
        sim.world.structures.some((structure) => {
          const def = paying.find((entry) => entry.id === structure.type);
          const player = sim.world.players[structure.owner];
          if (def?.shotCost === undefined || player === undefined) return false;
          if (structure.state !== 'active' || structure.target !== null) return false;
          if (canPay(player.resources, def.shotCost)) return false;
          const weapon =
            def.modes?.find((mode) => mode.id === structure.mode)?.weapon ?? def.weapon;
          if (weapon === undefined) return false;
          // From its middle: its range, and half its side.
          const half = (def.footprint.w * 1000) / 2;
          const x = fixedFromMilli(structure.tile.tx * 1000 + half);
          const y = fixedFromMilli(structure.tile.ty * 1000 + half);
          const reach = fixedFromMilli(weapon.rangeMilli + half);
          return sim.world.units.some((unit) => {
            if (unit.island !== structure.island || unit.kind !== 'raider') return false;
            if (weapon.hits !== 'both' && unit.height > 0 !== (weapon.hits === 'air')) return false;
            const dx = unit.pos.x - x;
            const dy = unit.pos.y - y;
            return dx * dx + dy * dy <= reach * reach;
          });
        });
      const watching = (): SoakEngine =>
        engineWith((sim, made) => {
          // The replay and the restored simulation play the same ticks again.
          if (made > 1) return {};
          return {
            step: (commands: readonly PlayerCommand[]) => {
              const happened = sim.step(commands);
              for (const event of happened) {
                if (event.type !== 'projectileFired' && event.type !== 'chainStruck') continue;
                const source = sim.world.structures.find((entry) => entry.id === event.source);
                if (source?.mode === null || source?.mode === undefined) continue;
                shotsIn[source.mode] = (shotsIn[source.mode] ?? 0) + 1;
              }
              if (!dry && holdsFire(sim)) dry = true;
              // A beam's second strike in a row on a raider, and every one after.
              for (const structure of sim.world.structures) {
                const was = focusWas.get(structure.id) ?? 0;
                if (structure.focus > was && structure.focus >= 2) grown += 1;
                focusWas.set(structure.id, structure.focus);
              }
              return happened;
            },
          };
        });

      for (const seed of seedsThatPlay('research', 12)) {
        dry = false;
        focusWas.clear();
        const report = runSoak({ firstSeed: seed, raids: 1 }, watching());
        expect(report.failures).toEqual([]);
        busy += report.refused.alreadyResearching ?? 0;
        back += report.events.paragonRevived ?? 0;
        left += report.events.raidLeft ?? 0;
        halfLanded += report.refused.jointRaidLimit ?? 0;
        switched += report.events.structureModeSet ?? 0;
        if (dry) dryRaids += 1;
      }

      // The Research Spire: a Warden who starts research while it is busy is
      // refused. Measured: 56, and 31 over the weakest twelve in a row among
      // the first 36 raids of the match.
      expect(busy).toBeGreaterThan(0);

      // The Paragon Sanctum: a Paragon that fell comes back there. Measured: 4,
      // and 2 over the weakest twelve. Only this match reaches it. The quick
      // match has a Sanctum too, and in 36 raids of it no Paragon came back:
      // few fall there, and it is over before one that did could return.
      expect(back).toBeGreaterThan(0);

      // Two partners raid together from the start, and no other match has a
      // raid shared from the start. Either may sound the retreat and leave the
      // other to it, and each may land half their army: a squad more is
      // refused. Measured: 13 left, and 12 squads were refused. The weakest
      // twelve: 7 and 12.
      expect(left).toBeGreaterThan(3);
      expect(halfLanded).toBeGreaterThan(3);

      // The raided team has an Aether Repeater in each stronghold, in a mode
      // the dice choose, and no other match has one. The raided Warden's fires
      // in its mode: far along the ground, or nearer and at flyers too.
      // Measured: 187 shots in the first and 365 in the other. The weakest
      // twelve: 187 and 132.
      expect(shotsIn.longReach).toBeGreaterThan(3);
      expect(shotsIn.skyAndGround).toBeGreaterThan(3);

      // A Warden at home switches a defense to its other mode. Measured: 6
      // times. The weakest twelve: 2.
      expect(switched).toBeGreaterThan(0);

      // Every shot costs Aether in a match on the clock, and the raided
      // Warden has little. When they cannot pay, the Repeater holds its fire,
      // raiders in reach or not. Measured: in 8 raids. The weakest twelve: 3.
      expect(dryRaids).toBeGreaterThan(0);

      // The raided team has a Sunlance in each stronghold too, in a mode the
      // dice choose, and no other match has one. In its single mode its beam
      // strikes one raider harder every time in a row. Measured: 227 strikes,
      // 179 of them on a raider it had struck already. The weakest twelve: 227
      // and 179. In its split mode it reaches up to five at once. Measured: 220
      // times. The weakest twelve: 108.
      expect(shotsIn.single).toBeGreaterThan(3);
      expect(grown).toBeGreaterThan(3);
      expect(shotsIn.split).toBeGreaterThan(3);
    },
  );

  it('springs and re-arms the traps of the match that has them', PLAYS_RAIDS, () => {
    // Counted over twenty-four raids of that match alone. It takes that many
    // because some of these things are rare: a squad is thrown off an island
    // in about one raid in four, and a Great Charge goes off in about one raid
    // in two. No other match has a trap, or a weapon that is
    // for flyers alone, so every count here is nothing without this one.
    // Each is given as measured over these twenty-four, and over the weakest
    // twenty-four in a row among the first 72 raids of the match.
    const events: Record<string, number> = {};
    const losses: Record<string, number> = {};
    const sprung: Record<string, number> = {};
    const shots: Record<string, number> = {};
    const pulses: Record<string, number> = {};
    const add = (to: Record<string, number>, from: Readonly<Record<string, number>>): void => {
      for (const [key, count] of Object.entries(from)) to[key] = (to[key] ?? 0) + count;
    };

    // Four things that no event tells, so the test looks at the world as the
    // raid is played: a plate that goes off under a unit it does not throw, a
    // snare that holds a raider as it goes off, a blow struck by a phantom,
    // and a Warden who re-arms some of their traps and cannot pay for the rest.
    const traps = GAME_DATA.structures.filter((def) => def.trap !== undefined);
    const plates = traps.filter((def) => def.trap?.effect.kind === 'launch');
    const snares = traps.filter((def) => def.trap?.effect.kind === 'vortex');
    const unthrown = GAME_DATA.units.filter((unit) =>
      unit.traits.some((trait) => trait.kind === 'immuneToLaunch'),
    );
    let stoodOnPlate = 0;
    let heldInSnare = 0;
    let phantomBlows = 0;
    let armedInPart = 0;
    /** Every phantom seen so far: one that strikes may have fallen by the end of the tick. */
    const phantoms = new Set<number>();
    const seePhantoms = (sim: Simulation): void => {
      for (const unit of sim.world.units) if (unit.kind === 'phantom') phantoms.add(unit.id);
    };
    /** The real simulation, with a look at the world after each tick of a raid's first play. */
    const watching = (): SoakEngine =>
      engineWith((sim, made) => {
        // The replay and the restored simulation play the same ticks again.
        if (made > 1) return {};
        return {
          step: (commands: readonly PlayerCommand[]) => {
            seePhantoms(sim);
            const happened = sim.step(commands);
            seePhantoms(sim);
            for (const event of happened) {
              if (event.type === 'unitDamaged' && event.source !== null) {
                if (phantoms.has(event.source)) phantomBlows += 1;
              } else if (event.type === 'trapSprung') {
                const snare = snares.find((def) => def.id === event.structureType);
                if (snare?.trap !== undefined) {
                  // A raider whose middle is within the snare's reach is held.
                  const reach = fixedFromMilli(snare.trap.radiusMilli);
                  const owner = sim.world.structures.find((s) => s.id === event.structure)?.owner;
                  const held = sim.world.units.some((unit) => {
                    const dx = unit.pos.x - event.at.x;
                    const dy = unit.pos.y - event.at.y;
                    return (
                      unit.island === event.island &&
                      unit.owner !== owner &&
                      unit.state === 'stunned' &&
                      dx * dx + dy * dy <= reach * reach
                    );
                  });
                  if (held) heldInSnare += 1;
                  continue;
                }
                const plate = plates.find((def) => def.id === event.structureType);
                if (plate?.trap === undefined) continue;
                // Its middle is still within the plate's reach, and it is on its feet.
                const reach = fixedFromMilli(plate.trap.radiusMilli);
                const stood = sim.world.units.some((unit) => {
                  const dx = unit.pos.x - event.at.x;
                  const dy = unit.pos.y - event.at.y;
                  return (
                    unit.island === event.island &&
                    unit.state !== 'airborne' &&
                    unthrown.some((def) => def.id === unit.type) &&
                    dx * dx + dy * dy <= reach * reach
                  );
                });
                if (stood) stoodOnPlate += 1;
              } else if (event.type === 'trapsRearmed') {
                const left = sim.world.structures.some(
                  (structure) =>
                    structure.owner === event.player &&
                    structure.state === 'destroyed' &&
                    traps.some((def) => def.id === structure.type),
                );
                if (left) armedInPart += 1;
              }
            }
            return happened;
          },
        };
      });

    for (const seed of seedsThatPlay('traps', 24)) {
      const report = runSoak({ firstSeed: seed, raids: 1 }, watching());
      expect(report.failures).toEqual([]);
      add(events, report.events);
      add(losses, report.losses);
      add(sprung, report.sprung);
      add(shots, report.shots);
      add(pulses, report.pulses);
    }

    // The Snapmines and the Launch Plates on both raided islands go off.
    // Measured: 47 mines and 19 plates. The weakest twenty-four: 43 and 17.
    expect(sprung.snapmine).toBeGreaterThan(3);
    expect(sprung.launchPlate).toBeGreaterThan(3);

    // The plates by the rim throw light squads off the first island, and a
    // unit that comes down past the rim falls. Measured: 28 units fell, in 6
    // of the raids. The weakest twenty-four: 12, in 4.
    expect(losses.fell).toBeGreaterThan(0);

    // The first island has the later traps of Ascension III and IV as well,
    // where its raiders walk. A Great Charge is a bigger, slower Snapmine, and
    // a Whirlwind Snare holds the raiders it reaches for three seconds and
    // draws them in. No other match has either. Measured: 10 charges and 15
    // snares went off, and 15 of the snares held a raider as they did. The
    // weakest twenty-four: 9, 14 and 13.
    expect(sprung.greatCharge).toBeGreaterThan(3);
    expect(sprung.whirlwindSnare).toBeGreaterThan(3);
    expect(heldInSnare).toBeGreaterThan(3);

    // It has the Phantom Cages of Ascension V too. One lets out phantoms that
    // fight the raiders near it, and they fade when their time is up or the
    // raid is over. No other match has a cage. Measured: 14 cages went off,
    // their phantoms struck 91 blows, and 22 of them faded. The weakest
    // twenty-four: 12, 91 and 16.
    expect(sprung.phantomCage).toBeGreaterThan(3);
    expect(phantomBlows).toBeGreaterThan(3);
    expect(losses.faded).toBeGreaterThan(3);

    // The Colossi, the only troops on foot on the second island, are the
    // first to step on its plates, and a plate does not throw them. Measured:
    // 10 plates went off with one standing on it. The weakest twenty-four: 5.
    expect(stoodOnPlate).toBeGreaterThan(3);

    // Thunder Mantas fly over those Colossi, and the second island has what
    // is there for flyers alone. A Skyburst Mine goes off under a flyer and
    // under nothing on foot. Measured: 10 went off. The weakest twenty-four:
    // 8. With no flyer in the raid none does.
    expect(sprung.skyburstMine).toBeGreaterThan(3);

    // The Stormpiercer shoots at flyers and at nothing else, and no other
    // weapon in the game has its bolt. Measured: 54 shots. The weakest
    // twenty-four: 42. With no flyer in the raid it never shoots.
    expect(shots.stormBolt).toBeGreaterThan(3);

    // The second island has a Star Orrery too, which sleeps until the raiders
    // on its island are worth 40 army capacity, and two Colossi are. Then it
    // lets falling stars go at the thick of them. No other weapon in the game
    // has its star, and no other match has an Orrery. Measured: 52
    // stars. The weakest twenty-four: 38.
    expect(shots.starRain).toBeGreaterThan(3);

    // Both raided strongholds are at Ascension IV or more, so their Starhearts
    // send a wave out when raiders on foot come close. Measured: 44 waves. The
    // weakest twenty-four: 20. Below Ascension IV a Starheart has none.
    expect(pulses.starheartPulse).toBeGreaterThan(3);

    // Each raid is over in time for the raided Warden to re-arm what went
    // off. Measured: 26 times. The weakest twenty-four: 24.
    expect(events.trapsRearmed).toBeGreaterThan(3);

    // A trap costs Skystone to re-arm in a match on the clock, and these
    // Wardens have little. Measured: 12 times some traps were re-armed and
    // the rest were not. The weakest twenty-four: 10.
    expect(armedInPart).toBeGreaterThan(0);
  });

  it('gives the same digest when the same run is made twice', PLAYS_RAIDS, () => {
    const first = runSoak({ firstSeed: 40, raids: 5 });
    const second = runSoak({ firstSeed: 40, raids: 5 });
    expect(second).toEqual(first);
    expect(runSoak({ firstSeed: 41, raids: 5 }).digest).not.toBe(first.digest);
  });
});

/** The real simulation with one thing about it changed. */
function engineWith(change: (sim: Simulation, made: number) => Partial<Simulation>): SoakEngine {
  let made = 0;
  const wrap = (sim: Simulation): Simulation => {
    made += 1;
    const changed = change(sim, made);
    return {
      get world() {
        return sim.world;
      },
      step: changed.step ?? ((commands) => sim.step(commands)),
      check: changed.check ?? ((command) => sim.check(command)),
      checksum: changed.checksum ?? (() => sim.checksum()),
      snapshot: changed.snapshot ?? (() => sim.snapshot()),
    };
  };
  return {
    create: (setup, data) => wrap(createSim(setup, data)),
    restore: (snapshot, data) => wrap(restoreSim(snapshot, data)),
  };
}

function holdsFraction(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isSafeInteger(value);
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).some(holdsFraction);
}

describe('the soak notices', () => {
  it('a simulation that plays the same raid differently the second time', PLAYS_RAIDS, () => {
    // Every simulation after the first drifts once the raid is under way.
    const drifting = engineWith((sim, made) => ({
      checksum: () => (made > 1 && sim.world.tick > 100 ? sim.checksum() ^ 1 : sim.checksum()),
    }));
    const report = runSoak({ firstSeed: 1, raids: 3 }, drifting);
    expect(report.failureCount).toBe(3);
    expect(report.failures[0]?.what).toMatch(/replay gave a different checksum/);
    expect(report.digest).not.toBe(runSoak({ firstSeed: 1, raids: 3 }).digest);
  });

  it('a simulation that a hostile command can knock over', () => {
    const fragile = engineWith((sim) => ({
      step: (commands: readonly PlayerCommand[]) => {
        if (commands.some(holdsFraction)) throw new RangeError('not a whole number');
        return sim.step(commands);
      },
    }));
    const report = runSoak({ firstSeed: 1, raids: 3 }, fragile);
    expect(report.failureCount).toBeGreaterThan(0);
    expect(report.failures[0]?.what).toMatch(/threw RangeError/);
    expect(report.failures[0]?.tick).toBeGreaterThan(0);
  });

  it('a check that does not match what step then does', () => {
    const lying = engineWith(() => ({ check: () => null }));
    const report = runSoak({ firstSeed: 1, raids: 3 }, lying);
    expect(report.failureCount).toBeGreaterThan(0);
    expect(report.failures[0]?.what).toMatch(/check said the command was fine but step refused/);
  });

  it('a snapshot that does not bring the whole state back', PLAYS_RAIDS, () => {
    const forgetful = engineWith((sim) => ({
      snapshot: () => {
        const snapshot = sim.snapshot();
        const state = snapshot.state as { units: unknown[] };
        state.units = state.units.slice(1);
        return snapshot;
      },
    }));
    const report = runSoak({ firstSeed: 1, raids: 3 }, forgetful);
    expect(report.failureCount).toBeGreaterThan(0);
    expect(report.failures[0]?.what).toMatch(/snapshot|restored/);
  });
});
