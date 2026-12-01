/**
 * How a match ended: who won, the standings, what each Warden did in it, an
 * award for whoever did the most of each thing, and the raid most worth
 * watching again.
 *
 * Plain data and arithmetic over the readable state. Every raid of the match
 * is still in the world when it ends, so nothing has to be kept on the way.
 */
import type { MatchEndReason, PlayerView, WorldView } from '@shattersky/protocol';
import { matchStandings } from '@shattersky/sim';
import { bestRaidModelOf, type BestRaidModel } from './replay.ts';

/** What a Warden did in a match. */
export interface SeatRecord {
  /** Raids their skyship flew. */
  readonly raids: number;
  /** Sigils those raids earned. */
  readonly sigils: number;
  /** Buildings those raids brought down. */
  readonly destroyed: number;
  /**
   * What those raids took, all three resources added together. Partners in
   * one raid split it evenly, and the first of them gets what does not divide.
   */
  readonly loot: number;
  /** Raids on their own stronghold that earned no Sigil: clean defenses. */
  readonly cleanDefenses: number;
}

/** The things a Warden can have done the most of, in the order they are shown. */
export const AWARD_KINDS = ['sigils', 'destroyed', 'loot', 'cleanDefenses'] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];

/** One award: who did the most of something, and how much. */
export interface AwardModel {
  readonly kind: AwardKind;
  readonly seat: number;
  readonly local: boolean;
  /** True when it went to a partner of the player. */
  readonly partner: boolean;
  readonly amount: number;
}

export interface StandingModel extends SeatRecord {
  readonly seat: number;
  /** The Renown this Warden earned. */
  readonly renown: number;
  /**
   * The Renown that places them: their own, or their team's where partners
   * share it.
   */
  readonly teamRenown: number;
  /**
   * How many rows their side takes, said on its first row: 1 for a Warden
   * alone, 2 for the first of two partners. 0 on a partner's later row, whose
   * place and Renown stand in the row above.
   */
  readonly teamRows: number;
  readonly place: number;
  readonly local: boolean;
  /** True for a partner of the player. */
  readonly partner: boolean;
}

export interface MatchOverModel {
  readonly outcome: 'won' | 'lost' | 'drawn';
  /** Why the match ended: someone reached the Renown goal, or the time limit ran out. */
  readonly endReason: MatchEndReason | null;
  /** The Renown goal of the match, when there was one. */
  readonly renownTarget: number | null;
  /** True where Wardens fought in teams: the player's side is "your team". */
  readonly teams: boolean;
  /** Every seat, the leader first. Partners stand together. */
  readonly standings: readonly StandingModel[];
  /**
   * One for each thing somebody did more of than everyone else. A thing
   * nobody did, or that two Wardens did equally, has no award.
   */
  readonly awards: readonly AwardModel[];
  /** The raid of the match most worth watching again. Null when nobody raided. */
  readonly bestRaid: BestRaidModel | null;
}

/** What a seat did in the match so far. */
export function recordOf(world: WorldView, seat: number): SeatRecord {
  let raids = 0;
  let sigils = 0;
  let destroyed = 0;
  let loot = 0;
  let cleanDefenses = 0;
  for (const raid of world.raids) {
    const place = raid.attackers.indexOf(seat);
    if (place >= 0) {
      raids += 1;
      sigils += raid.sigils.length;
      destroyed += raid.destroyed;
      const taken = raid.loot.skystone + raid.loot.aether + raid.loot.starshards;
      const share = Math.floor(taken / raid.attackers.length);
      loot += place === 0 ? taken - share * (raid.attackers.length - 1) : share;
    }
    if (raid.defender === seat && raid.phase === 'ended' && raid.sigils.length === 0) {
      cleanDefenses += 1;
    }
  }
  return { raids, sigils, destroyed, loot, cleanDefenses };
}

/** The award for each thing one Warden did more of than all the others. */
function awardsOf(standings: readonly StandingModel[]): AwardModel[] {
  const awards: AwardModel[] = [];
  for (const kind of AWARD_KINDS) {
    const best = Math.max(0, ...standings.map((entry) => entry[kind]));
    const winners = standings.filter((entry) => entry[kind] === best);
    const winner = winners[0];
    if (best <= 0 || winners.length !== 1 || winner === undefined) continue;
    awards.push({
      kind,
      seat: winner.seat,
      local: winner.local,
      partner: winner.partner,
      amount: best,
    });
  }
  return awards;
}

/** How the match ended for a seat. Null while it is still being played. */
export function matchOverOf(world: WorldView, player: PlayerView): MatchOverModel | null {
  if (world.match.phase !== 'ended') return null;
  const teams = matchStandings(world);
  const own = teams.find((team) => team.players.includes(player.id));
  const shared = teams.filter((team) => team.place === own?.place).length > 1;
  const standings = teams.flatMap((team) =>
    team.players.map((seat, i): StandingModel => ({
      seat,
      renown: world.players[seat]?.renown ?? 0,
      teamRenown: team.renown,
      teamRows: i === 0 ? team.players.length : 0,
      place: team.place,
      local: seat === player.id,
      partner: seat !== player.id && team === own,
      ...recordOf(world, seat),
    })),
  );
  return {
    outcome: own?.place !== 1 ? 'lost' : shared ? 'drawn' : 'won',
    endReason: world.match.endReason,
    renownTarget: world.match.renownTarget,
    teams: teams.some((team) => team.players.length > 1),
    standings,
    awards: awardsOf(standings),
    bestRaid: bestRaidModelOf(world, player.id),
  };
}
