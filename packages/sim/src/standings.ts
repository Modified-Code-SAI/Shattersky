/**
 * Who is winning: the teams of a match in order, by the rules in the Game
 * design tab. Renown decides, then the destruction a team has dealt, then
 * the loot it has taken.
 *
 * It reads the world and changes nothing, so the interface, the server and
 * the bots can all ask it at any moment, and at the end of the match.
 */
import type { DataIndex } from '@shattersky/data';
import { SIGILS, type PlayerId, type TeamId, type WorldView } from '@shattersky/protocol';

export interface TeamStanding {
  readonly team: TeamId;
  /** The seats on the team, in rising order. */
  readonly players: readonly PlayerId[];
  /** Partners share their Renown. */
  readonly renown: number;
  /**
   * The destruction dealt in the team's raids, added up: for each raid, the
   * share of the target's structures it destroyed, in thousandths.
   */
  readonly destructionPermille: number;
  /** Everything the team's raids took, all three resources added together. */
  readonly loot: number;
  /** 1 for the team in the lead. Teams that are level on everything share a place. */
  readonly place: number;
}

/** The teams of a match, the leader first. */
export function matchStandings(world: WorldView): TeamStanding[] {
  const teams: { -readonly [Key in keyof TeamStanding]: TeamStanding[Key] }[] = [];
  const seats = new Map<TeamId, PlayerId[]>();
  for (const player of world.players) {
    let members = seats.get(player.team);
    if (members === undefined) {
      members = [];
      seats.set(player.team, members);
      teams.push({
        team: player.team,
        players: members,
        renown: 0,
        destructionPermille: 0,
        loot: 0,
        place: 0,
      });
    }
    members.push(player.id);
    const standing = teams.find((entry) => entry.team === player.team);
    if (standing !== undefined) standing.renown += player.renown;
  }

  for (const raid of world.raids) {
    // Partners raid together, so a raid belongs to one team.
    const team = world.players[raid.attackers[0] ?? -1]?.team;
    const standing = teams.find((entry) => entry.team === team);
    if (standing === undefined) continue;
    if (raid.destructible > 0) {
      standing.destructionPermille += Math.floor((raid.destroyed * 1000) / raid.destructible);
    }
    standing.loot += raid.loot.skystone + raid.loot.aether + raid.loot.starshards;
  }

  const ahead = (a: TeamStanding, b: TeamStanding): number =>
    b.renown - a.renown || b.destructionPermille - a.destructionPermille || b.loot - a.loot;
  // Teams that are level stay in the order of their team numbers.
  teams.sort((a, b) => ahead(a, b) || a.team - b.team);
  teams.forEach((standing, i) => {
    const before = teams[i - 1];
    standing.place = before !== undefined && ahead(before, standing) === 0 ? before.place : i + 1;
  });
  return teams;
}

/**
 * How many Sigils of a raid on a Warden would earn Renown if it began now.
 * All three against a stronghold that has `renown.builtUpPermille` of the
 * buildings its tier allows, two against one with fewer, and one against one
 * with fewer than half as many. A raid on a stronghold that was barely built
 * cannot win the match on its own.
 *
 * Buildings are everything but walls and traps, as for the tier's structure
 * limit, and one counts while it is being built and while it rebuilds.
 */
export function renownSigilsAgainst(
  world: Pick<WorldView, 'players' | 'structures'>,
  data: DataIndex,
  defender: PlayerId,
): number {
  const player = world.players[defender];
  const limit = player === undefined ? 0 : (data.tier(player.tier)?.structureLimit ?? 0);
  const builtUp = data.data.rules.renown.builtUpPermille;
  if (limit <= 0 || builtUp <= 0) return SIGILS.length;
  let buildings = 0;
  for (const structure of world.structures) {
    if (structure.owner !== defender) continue;
    const category = data.structure(structure.type)?.category;
    if (category !== undefined && category !== 'wall' && category !== 'trap') buildings += 1;
  }
  // One more Sigil for every half of the built-up share.
  const halves = Math.trunc((2 * buildings * 1000) / (limit * builtUp));
  return Math.min(SIGILS.length, 1 + halves);
}
