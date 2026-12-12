import { GAME_DATA, indexGameData } from '@shattersky/data';
import { EVENT_TYPES, fixedFromFloat, type SimEvent, type WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import type { Hearer } from './cues.ts';
import { LINE_IDS, VOICE_LINES } from './lines.ts';
import { linesFor } from './speech.ts';

const data = indexGameData(GAME_DATA);

/** Seat 0 raids seat 1 on island 1. */
const world = {
  raids: [{ id: 5, attackers: [0], defender: 1, island: 1, phase: 'assault' }],
  structures: [],
} as unknown as WorldView;

function hearer(change: Partial<Hearer> = {}): Hearer {
  return { world, localPlayer: 0, island: 1, data, ...change };
}

const raider = hearer();
const defender = hearer({ localPlayer: 1 });
const stranger = hearer({ localPlayer: 2, island: 2 });
const at = { x: fixedFromFloat(12), y: fixedFromFloat(30) };

function said(event: object, who: Hearer): readonly string[] {
  return linesFor({ tick: 1, ...event } as SimEvent, who)?.lines ?? [];
}

describe('who says what', () => {
  it('takes any event the simulation can send without complaint', () => {
    for (const type of EVENT_TYPES) {
      expect(() => {
        try {
          linesFor({ type, tick: 1, island: 9 } as unknown as SimEvent, raider);
        } catch (error) {
          // Reading a field that a real event always has may fail. Anything else is a bug.
          if (!(error instanceof TypeError)) throw error;
        }
      }).not.toThrow();
    }
  });

  it('tells each side of a raid its own news, and a stranger nothing', () => {
    const started = { type: 'raidStarted', raid: 5, attackers: [0], defender: 1, island: 1 };
    expect(said(started, raider)).toEqual(['raidAway']);
    expect(said(started, defender)).toEqual(['scouted']);
    expect(said(started, stranger)).toEqual([]);

    const assault = { type: 'raidAssaultStarted', raid: 5, island: 1 };
    expect(said(assault, raider)).toEqual(['assault']);
    expect(said(assault, defender)).toEqual(['underRaid']);
    expect(said(assault, stranger)).toEqual([]);

    const sigil = (name: string): object => ({
      type: 'sigilEarned',
      raid: 5,
      island: 1,
      sigil: name,
    });
    expect(said(sigil('breach'), raider)).toEqual(['sigilBreach']);
    expect(said(sigil('heartfall'), raider)).toEqual(['sigilHeartfall']);
    expect(said(sigil('ruin'), raider)).toEqual(['sigilRuin']);
    expect(said(sigil('heartfall'), defender)).toEqual(['heartLost']);
    expect(said(sigil('breach'), defender)).toEqual([]);
    expect(said(sigil('ruin'), stranger)).toEqual([]);

    const ended = (sigils: string[]): object => ({
      type: 'raidEnded',
      raid: 5,
      attackers: [0],
      defender: 1,
      island: 1,
      reason: 'timeUp',
      sigils,
    });
    expect(said(ended(['breach']), raider)).toEqual(['victory']);
    expect(said(ended([]), raider)).toEqual(['raidFailed']);
    expect(said(ended([]), defender)).toEqual(['defended']);
    expect(said(ended(['breach']), defender)).toEqual(['raidOver']);
    expect(said(ended(['breach']), stranger)).toEqual([]);
  });

  it('tells everyone how the match stands, and a player their own news from home', () => {
    const phase = (name: string): object => ({ type: 'matchPhaseChanged', phase: name });
    expect(said(phase('openWar'), stranger)).toEqual(['openWar']);
    expect(said(phase('starfall'), stranger)).toEqual(['starfall']);
    expect(said(phase('ended'), stranger)).toEqual(['matchOver']);
    expect(said(phase('founding'), stranger)).toEqual([]);

    expect(said({ type: 'ascended', player: 0, tier: 2 }, raider)).toEqual(['ascended']);
    expect(said({ type: 'ascended', player: 0, tier: 2 }, defender)).toEqual([]);
    expect(said({ type: 'shieldRaised', player: 1, endsTick: 9 }, defender)).toEqual(['shield']);
    const research = { type: 'researchCompleted', player: 0, subject: 'kindling', level: 2 };
    expect(said(research, raider)).toEqual(['research']);
    expect(said(research, defender)).toEqual([]);
  });

  it('lets a Paragon speak for itself on the island on screen', () => {
    const landed = (unitType: string): object => ({
      type: 'squadLanded',
      squad: 1,
      unitType,
      owner: 0,
      island: 1,
      at,
      units: [],
    });
    expect(said(landed('orrinVale'), raider)).toEqual(['orrinLands1', 'orrinLands2']);
    expect(said(landed('orrinVale'), stranger)).toEqual([]);
    expect(said(landed('kindling'), raider)).toEqual([]);
    // A Paragon nobody has given a voice yet, or a name every object has, says nothing.
    expect(said(landed('somebodyNew'), raider)).toEqual([]);
    expect(said(landed('constructor'), raider)).toEqual([]);

    const power = (name: string): object => ({
      type: 'paragonPowerUsed',
      player: 0,
      paragon: 'orrinVale',
      unit: 9,
      power: name,
      slot: 0,
      island: 1,
      from: at,
      at: null,
    });
    expect(said(power('groundSlam'), raider)).toEqual(['orrinSlam1', 'orrinSlam2']);
    expect(said(power('titanform'), defender)).toEqual(['orrinTitan1', 'orrinTitan2']);
    expect(said(power('somethingNew'), raider)).toEqual([]);
    expect(said(power('constructor'), raider)).toEqual([]);
    expect(said(power('toString'), raider)).toEqual([]);

    const died = (cause: string): object => ({
      type: 'unitDied',
      unit: 9,
      unitType: 'orrinVale',
      owner: 0,
      island: 1,
      at,
      cause,
    });
    expect(said(died('killed'), raider)).toEqual(['orrinFalls']);
    expect(said(died('retreated'), raider)).toEqual([]);
    expect(said(died('faded'), raider)).toEqual([]);

    const revived = {
      type: 'paragonRevived',
      player: 0,
      paragon: 'orrinVale',
      unit: 9,
      island: 0,
      at,
    };
    expect(said(revived, hearer({ island: 0 }))).toEqual(['orrinRises']);
    // Away from home, the announcer brings the news instead.
    expect(said(revived, raider)).toEqual(['paragonBack']);
    expect(said(revived, defender)).toEqual([]);
  });

  it('gives Vessa Kirin, Isolde Wren, and Sol Maren full spoken landing, power, fall, and rise lines', () => {
    const cases = [
      {
        paragon: 'vessaKirin',
        lands: ['vessaLands1', 'vessaLands2'],
        powers: [
          ['lightningDash', ['vessaDash1', 'vessaDash2']],
          ['staticField', ['vessaStatic1', 'vessaStatic2']],
          ['tempestRun', ['vessaTempest1', 'vessaTempest2']],
        ],
        falls: ['vessaFalls'],
        rises: ['vessaRises'],
      },
      {
        paragon: 'isoldeWren',
        lands: ['isoldeLands1', 'isoldeLands2'],
        powers: [
          ['gravityWell', ['isoldeWell1', 'isoldeWell2']],
          ['wreckageHurl', ['isoldeHurl1', 'isoldeHurl2']],
          ['skyfall', ['isoldeSkyfall1', 'isoldeSkyfall2']],
        ],
        falls: ['isoldeFalls'],
        rises: ['isoldeRises'],
      },
      {
        paragon: 'solMaren',
        lands: ['solLands1', 'solLands2'],
        powers: [
          ['hardlightWall', ['solWall1', 'solWall2']],
          ['radiance', ['solRadiance1', 'solRadiance2']],
          ['dawnbreak', ['solDawnbreak1', 'solDawnbreak2']],
        ],
        falls: ['solFalls'],
        rises: ['solRises'],
      },
    ] as const;

    for (const hero of cases) {
      expect(
        said(
          {
            type: 'squadLanded',
            squad: 1,
            unitType: hero.paragon,
            owner: 0,
            island: 1,
            at,
            units: [],
          },
          raider,
        ),
      ).toEqual(hero.lands);
      for (const [power, expected] of hero.powers) {
        expect(
          said(
            {
              type: 'paragonPowerUsed',
              player: 0,
              paragon: hero.paragon,
              unit: 9,
              power,
              slot: 0,
              island: 1,
              from: at,
              at: null,
            },
            raider,
          ),
        ).toEqual(expected);
      }
      expect(
        said(
          {
            type: 'unitDied',
            unit: 9,
            unitType: hero.paragon,
            owner: 0,
            island: 1,
            at,
            cause: 'slain',
          },
          raider,
        ),
      ).toEqual(hero.falls);
      expect(
        said(
          { type: 'paragonRevived', player: 0, paragon: hero.paragon, unit: 9, island: 1, at },
          raider,
        ),
      ).toEqual(hero.rises);
    }
  });

  it('gives every line of the announcer an event that calls for it', () => {
    const heard = new Set<string>();
    const events: object[] = [
      { type: 'raidStarted', raid: 5, attackers: [0], defender: 1, island: 1 },
      { type: 'raidAssaultStarted', raid: 5, island: 1 },
      ...['breach', 'heartfall', 'ruin'].map((sigil) => ({
        type: 'sigilEarned',
        raid: 5,
        island: 1,
        sigil,
      })),
      ...[[], ['breach']].map((sigils) => ({
        type: 'raidEnded',
        raid: 5,
        attackers: [0],
        defender: 1,
        island: 1,
        reason: 'timeUp',
        sigils,
      })),
      ...['openWar', 'starfall', 'ended'].map((phase) => ({ type: 'matchPhaseChanged', phase })),
      ...[0, 1].flatMap((player) => [
        { type: 'ascended', player, tier: 2 },
        { type: 'shieldRaised', player, endsTick: 9 },
        { type: 'researchCompleted', player, subject: 'kindling', level: 2 },
        { type: 'paragonRevived', player, paragon: 'orrinVale', unit: 9, island: 7, at },
      ]),
    ];
    for (const event of events) {
      for (const who of [raider, defender]) for (const line of said(event, who)) heard.add(line);
    }
    for (const line of LINE_IDS) {
      if (VOICE_LINES[line].speaker === 'announcer') expect(heard, line).toContain(line);
    }
  });
});
