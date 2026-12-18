/**
 * Who says what, and when.
 *
 * The announcer tells a player the news of their own match: their stronghold
 * is scouted, their raid has won a Sigil, Starfall has begun. A Paragon
 * speaks for itself on the island on screen: as it lands, as it uses a power,
 * as it falls. This file only decides. `voice.ts` speaks.
 *
 * A Paragon with no lines here says nothing, and an event with no line is
 * silent, so a new Paragon or a new event needs nothing from this file.
 */
import type { SimEvent } from '@shattersky/protocol';
import type { Hearer } from './cues.ts';
import type { LineId } from './lines.ts';

/** Something to be said: one of `lines`, taken in turn so that no line is worn out. */
export interface Spoken {
  readonly lines: readonly LineId[];
  /** News that matters more is said first, and is the last to be left out. 1 to 3. */
  readonly weight: number;
}

interface ParagonLines {
  readonly lands: readonly LineId[];
  readonly falls: readonly LineId[];
  readonly rises: readonly LineId[];
  /** By the power's id in the game data. */
  readonly powers: Readonly<Record<string, readonly LineId[]>>;
}

/** What each Paragon says, by its id in the game data. */
export const PARAGON_LINES: Readonly<Record<string, ParagonLines>> = {
  orrinVale: {
    lands: ['orrinLands1', 'orrinLands2'],
    falls: ['orrinFalls'],
    rises: ['orrinRises'],
    powers: {
      boulderHurl: ['orrinHurl1', 'orrinHurl2'],
      groundSlam: ['orrinSlam1', 'orrinSlam2'],
      titanform: ['orrinTitan1', 'orrinTitan2'],
    },
  },
  vessaKirin: {
    lands: ['vessaLands1', 'vessaLands2'],
    falls: ['vessaFalls'],
    rises: ['vessaRises'],
    powers: {
      lightningDash: ['vessaDash1', 'vessaDash2'],
      staticField: ['vessaStatic1', 'vessaStatic2'],
      tempestRun: ['vessaTempest1', 'vessaTempest2'],
    },
  },
  isoldeWren: {
    lands: ['isoldeLands1', 'isoldeLands2'],
    falls: ['isoldeFalls'],
    rises: ['isoldeRises'],
    powers: {
      gravityWell: ['isoldeWell1', 'isoldeWell2'],
      wreckageHurl: ['isoldeHurl1', 'isoldeHurl2'],
      skyfall: ['isoldeSkyfall1', 'isoldeSkyfall2'],
    },
  },
  solMaren: {
    lands: ['solLands1', 'solLands2'],
    falls: ['solFalls'],
    rises: ['solRises'],
    powers: {
      hardlightWall: ['solWall1', 'solWall2'],
      radiance: ['solRadiance1', 'solRadiance2'],
      dawnbreak: ['solDawnbreak1', 'solDawnbreak2'],
    },
  },
};

function linesOf(paragon: string): ParagonLines | undefined {
  return Object.hasOwn(PARAGON_LINES, paragon) ? PARAGON_LINES[paragon] : undefined;
}

function say(lines: readonly LineId[] | undefined, weight: number): Spoken | null {
  return lines === undefined || lines.length === 0 ? null : { lines, weight };
}

/** What one event gives someone to say. Null for most events. */
export function linesFor(event: SimEvent, hearer: Hearer): Spoken | null {
  const { world, localPlayer } = hearer;
  const seen = (island: number): boolean => island === hearer.island;
  const raidOf = (id: number) => world.raids.find((raid) => raid.id === id);

  switch (event.type) {
    case 'raidStarted':
      if (event.defender === localPlayer) return say(['scouted'], 3);
      if (event.attackers.includes(localPlayer)) return say(['raidAway'], 2);
      return null;
    case 'raidAssaultStarted': {
      const raid = raidOf(event.raid);
      if (raid?.defender === localPlayer) return say(['underRaid'], 3);
      if (raid?.attackers.includes(localPlayer) === true) return say(['assault'], 2);
      return null;
    }
    case 'sigilEarned': {
      const raid = raidOf(event.raid);
      if (raid?.attackers.includes(localPlayer) === true) {
        return say(
          event.sigil === 'ruin'
            ? ['sigilRuin']
            : event.sigil === 'heartfall'
              ? ['sigilHeartfall']
              : ['sigilBreach'],
          3,
        );
      }
      if (raid?.defender === localPlayer && event.sigil === 'heartfall') {
        return say(['heartLost'], 3);
      }
      return null;
    }
    case 'raidEnded':
      if (event.attackers.includes(localPlayer)) {
        return say(event.sigils.length > 0 ? ['victory'] : ['raidFailed'], 3);
      }
      if (event.defender === localPlayer) {
        return say(event.sigils.length === 0 ? ['defended'] : ['raidOver'], 3);
      }
      return null;

    case 'matchPhaseChanged':
      if (event.phase === 'openWar') return say(['openWar'], 3);
      if (event.phase === 'starfall') return say(['starfall'], 3);
      if (event.phase === 'ended') return say(['matchOver'], 3);
      return null;

    case 'ascended':
      return event.player === localPlayer ? say(['ascended'], 2) : null;
    case 'shieldRaised':
      return event.player === localPlayer ? say(['shield'], 1) : null;
    case 'researchCompleted':
      return event.player === localPlayer ? say(['research'], 1) : null;

    case 'squadLanded':
      return seen(event.island) ? say(linesOf(event.unitType)?.lands, 2) : null;
    case 'paragonPowerUsed': {
      if (!seen(event.island)) return null;
      const powers = linesOf(event.paragon)?.powers;
      return powers !== undefined && Object.hasOwn(powers, event.power)
        ? say(powers[event.power], 1)
        : null;
    }
    case 'unitDied':
      // A troop that flew home, or a phantom whose time was up, did not die.
      if (!seen(event.island) || event.cause === 'retreated' || event.cause === 'faded') {
        return null;
      }
      return say(linesOf(event.unitType)?.falls, 2);
    case 'paragonRevived':
      // On screen the Paragon speaks for itself. Away from it, the announcer brings the news.
      if (seen(event.island)) return say(linesOf(event.paragon)?.rises, 2);
      return event.player === localPlayer ? say(['paragonBack'], 1) : null;

    // Shattersky 2.0 tactical & Boss Titan events delegate to bespoke formant herald
    // callouts in `callouts.ts` (using authentic Titan `phaseLines` & Relic names).
    case 'comboTriggered':
    case 'perfectWard':
    case 'rallyFlareUsed':
    case 'bossPhaseShift':
    case 'rimCrumble':
    case 'chainTopple':
    case 'biomeHazardPulse':
    case 'worldEventTriggered':
    case 'relicDrafted':
      return null;

    default:
      return null;
  }
}
