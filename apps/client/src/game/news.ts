/**
 * How the log tells of the other Wardens and their raids.
 *
 * In a duel there is one other Warden, "the rival". With more seats each is
 * named by their seat, and a raid between two of them is news as well: it
 * moves the standings, and a stronghold under raid cannot be raided. In a
 * team match the Warden on the player's side is "your partner".
 */
import type { StructureDef } from '@shattersky/data';
import type {
  RaidEndedEvent,
  RaidStartedEvent,
  SquadGarrisonedEvent,
  SquadLoadedEvent,
} from '@shattersky/protocol';
import { inWords } from '../ui/advice.ts';

/** Who is who in a match, as far as the log needs to know. */
export interface Cast {
  /** How many Wardens the match seats. */
  readonly seats: number;
  /** The seats on the player's own team, other than the player's own. */
  readonly partners: readonly number[];
  /**
   * The Wardens' names by seat, in a match played with other people. Null for
   * a seat nobody gave a name to. Left out in a match against the computer.
   */
  readonly names?: readonly (string | null)[] | undefined;
}

/** The cast of a match as one of its seats sees it. */
export function castOf(
  players: readonly { readonly id: number; readonly team: number }[],
  local: number,
  names?: readonly (string | null)[],
): Cast {
  const team = players.find((player) => player.id === local)?.team;
  return {
    names,
    seats: players.length,
    partners: players
      .filter((player) => player.id !== local && player.team === team)
      .map((player) => player.id),
  };
}

/** True in a duel against the computer, where the one other Warden is just "the rival". */
function nameless(cast: Cast): boolean {
  return cast.seats <= 2 && cast.names === undefined;
}

/** Another Warden as the log names them. */
export function wardenName(seat: number, cast: Cast): string {
  if (cast.partners.includes(seat)) return 'your partner';
  const name = cast.names?.[seat];
  if (name !== undefined && name !== null && name !== '') return name;
  return cast.seats <= 2 ? 'the rival' : `Warden ${seat + 1}`;
}

/** The Wardens who fly a raid together, named as one. */
function raidersName(attackers: readonly number[], cast: Cast): string {
  if (nameless(cast)) return 'the rival';
  return attackers.map((seat) => wardenName(seat, cast)).join(' and ');
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A Paragon by name, and whose it is when it is not the player's own: every
 * Warden may have the same hero. `whose` is the other Warden as the log names
 * them, such as "the rival", and null for the player's own Paragon.
 */
export function paragonName(name: string, whose: string | null): string {
  return whose === null ? name : `${capital(whose)}'s ${name}`;
}

/**
 * A squad as the log names it when it lands: a partner's is said to be theirs,
 * so that in a raid two Wardens fly the player can tell whose squad came down.
 */
export function squadName(unit: string, owner: number, cast: Cast): string {
  return cast.partners.includes(owner) ? `Your partner's ${unit} squad` : `A ${unit} squad`;
}

/** Said after a raid on a partner's stronghold sets out: the player can go and help. */
export const AID_FROM_CHART = 'You can help defend it from the sky chart.';

/**
 * A Warden power was used. The player's own use says what it was used on, a
 * partner's says so too, and a rival's is the defender of the raid in view.
 */
export function wardenUsedLine(
  event: { readonly player: number; readonly island: number },
  power: string,
  building: string | undefined,
  local: number,
  cast: Cast,
): string {
  const mine = event.player === local;
  if (!mine && !cast.partners.includes(event.player)) return `The defending Warden used ${power}.`;
  const who = mine ? 'You' : 'Your partner';
  // Whose stronghold it was used on, as the one who reads the line calls it.
  const whose =
    event.island === local
      ? 'your'
      : event.island === event.player
        ? 'their'
        : cast.partners.includes(event.island)
          ? "your partner's"
          : 'the';
  if (building !== undefined) return `${who} used ${power} on ${whose} ${building}.`;
  // On their own island it needs no place: that is where a Warden's powers belong.
  return event.island === event.player
    ? `${who} used ${power}.`
    : `${who} used ${power} on ${whose} stronghold.`;
}

/** Said after a partner's raid sets out, while the player's own skyship is home to join it. */
export const JOIN_FROM_CHART = 'You can join the raid from the sky chart.';

/** A skyship has set out: the player's own, one that comes for them, or one between two others. */
export function raidStartedLine(event: RaidStartedEvent, local: number, cast: Cast): string {
  const target = wardenName(event.defender, cast);
  if (event.attackers.includes(local)) {
    return nameless(cast)
      ? 'Your skyship is over the rival. Scouting before the assault.'
      : `Your skyship is over ${target}'s stronghold. Scouting before the assault.`;
  }
  if (event.defender === local) {
    return nameless(cast)
      ? 'A rival skyship is scouting your stronghold.'
      : `${capital(raidersName(event.attackers, cast))}'s skyship is scouting your stronghold.`;
  }
  return `${capital(raidersName(event.attackers, cast))}'s skyship set out for ${target}'s stronghold.`;
}

/**
 * A second skyship joined a raid that was under way: partners fly one raid
 * together. `joiner` is the seat that came, and `raid` the raid as it is now.
 */
export function raidJoinedLine(
  joiner: number,
  raid: { readonly attackers: readonly number[]; readonly defender: number },
  local: number,
  cast: Cast,
): string {
  const target = wardenName(raid.defender, cast);
  if (joiner === local) {
    const others = raid.attackers.filter((seat) => seat !== local);
    return `Your skyship joined ${raidersName(others, cast)}'s raid on ${target}.`;
  }
  const who = capital(wardenName(joiner, cast));
  if (raid.defender === local) return `${who}'s skyship joined the raid on your stronghold.`;
  if (raid.attackers.includes(local)) return `${who}'s skyship joined your raid on ${target}.`;
  return `${who}'s skyship joined the raid on ${target}'s stronghold.`;
}

/**
 * A Warden sounded the retreat from a raid shared with a partner and went home
 * alone, while the raid goes on. `raid.attackers` are those still on it.
 */
export function raidLeftLine(
  leaver: number,
  raid: { readonly attackers: readonly number[]; readonly defender: number },
  local: number,
  cast: Cast,
): string {
  const target = wardenName(raid.defender, cast);
  const stay = raidersName(raid.attackers, cast);
  const goesOn = raid.attackers.length === 1 ? 'raids on' : 'raid on';
  if (leaver === local) {
    return `You left the raid on ${target}. Your troops fly home, and ${stay} ${goesOn}.`;
  }
  const who = capital(wardenName(leaver, cast));
  if (raid.attackers.includes(local)) {
    // Alone on the raid now, the player may land all of their army, not half.
    return raid.attackers.length === 1
      ? `${who} left the raid and went home. You raid on, and can land your whole army now.`
      : `${who} left the raid and went home.`;
  }
  if (raid.defender === local) {
    return `${who} pulled out of the raid on your stronghold. ${capital(stay)} ${goesOn}.`;
  }
  return `${who} left the raid on ${target}'s stronghold.`;
}

/** A Sigil was earned on the player's own stronghold. */
export function sigilLostLine(attackers: readonly number[], sigil: string, cast: Cast): string {
  return `${capital(raidersName(attackers, cast))} earned the ${sigil} Sigil.`;
}

/** The raid on the player's own stronghold is over. `loot` is what was taken, in words, or empty. */
export function homeRaidEndedLine(attackers: readonly number[], loot: string, cast: Cast): string {
  const who = capital(raidersName(attackers, cast));
  return `The raid on your stronghold is over. ${
    loot === '' ? `${who} took nothing.` : `${who} took ${loot}.`
  } What fell will be rebuilt.`;
}

/** A raid the player took no part in is over, with what it earned. */
export function otherRaidEndedLine(event: RaidEndedEvent, cast: Cast): string {
  const count = event.sigils.length;
  const earned = count === 0 ? 'no Sigils' : count === 1 ? '1 Sigil' : `${count} Sigils`;
  return `${capital(raidersName(event.attackers, cast))}'s raid on ${wardenName(event.defender, cast)} is over: ${earned}.`;
}

/**
 * The player's own raid is over. `loot` is what was taken, in words, or
 * empty. Partners who flew it together share what it took.
 */
export function ownRaidEndedLine(attackers: readonly number[], loot: string): string {
  if (loot === '') return 'The raid is over.';
  return attackers.length > 1
    ? `The raid is over. Your team took ${loot}.`
    : `The raid is over. You took ${loot}.`;
}

/**
 * A squad went into a Garrison Hall: the player's own squad, or one a partner
 * sent into the player's hall. Null for any other: what stands in another
 * Warden's hall is not the player's to know.
 */
export function squadGarrisonedLine(
  event: SquadGarrisonedEvent,
  local: number,
  squad: string,
  cast: Cast,
): string | null {
  if (event.player === local && event.host === local) {
    return `A ${squad} squad went into the Garrison Hall.`;
  }
  if (event.player === local) {
    const host = wardenName(event.host, cast);
    return `Your ${squad} squad went into ${host}'s Garrison Hall. It stays there to defend.`;
  }
  if (event.host !== local) return null;
  return `${capital(wardenName(event.player, cast))} sent a ${squad} squad into your Garrison Hall.`;
}

/**
 * The squads in a Garrison Hall came out to fight. The player's own garrison
 * and a partner's are always told of, since the player may have squads in
 * either. A rival's only while the player is looking at that stronghold.
 */
export function garrisonSalliedLine(
  island: number,
  local: number,
  cast: Cast,
  onView: boolean,
): string | null {
  if (island === local) return 'Your garrison came out to fight.';
  if (cast.partners.includes(island)) return "Your partner's garrison came out to fight.";
  return onView ? 'The garrison came out of its hall to fight.' : null;
}

/**
 * A squad went aboard a siege unit: the player's own squad, or one a partner
 * sent aboard the player's. `squad` and `carrier` are the two units' names.
 */
export function squadLoadedLine(
  event: SquadLoadedEvent,
  local: number,
  squad: string,
  carrier: string,
  cast: Cast,
): string {
  if (event.player === local && event.host === local) {
    return `A ${squad} squad went aboard your ${carrier}. It rides along on your next raid.`;
  }
  if (event.player === local) {
    return `Your ${squad} squad went aboard ${wardenName(event.host, cast)}'s ${carrier}.`;
  }
  return `${capital(wardenName(event.player, cast))} sent a ${squad} squad aboard your ${carrier}.`;
}

/** A siege unit died on a raid, and the squad it carried came out where it stood. */
export function squadReleasedLine(carrier: string, squad: string): string {
  return `The ${carrier} has fallen, and its ${squad} squad came out to fight.`;
}

/**
 * A trap went off: on the player's own stronghold (`home`), or on another in
 * view. A cage that lets out phantoms says what they are for and how long
 * they last, so that the ghostly troops that come out make sense.
 */
export function trapSprungLine(def: StructureDef | undefined, type: string, home: boolean): string {
  const name = def?.name ?? type;
  const said = home ? `Your ${name} went off` : `A ${name} went off`;
  const effect = def?.trap?.effect;
  if (effect?.kind !== 'phantoms') return `${said}.`;
  const seconds = Math.round(effect.lifeMs / 1000);
  const time = `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const who = `${inWords(effect.count)} ${effect.count === 1 ? 'phantom rises' : 'phantoms rise'}`;
  return home
    ? `${said}: ${who} to guard your stronghold for ${time}.`
    : `${said}: ${who} to fight the raiders for ${time}.`;
}

const RESOURCE_LABEL: Record<'skystone' | 'aether' | 'starshards', string> = {
  skystone: 'Skystone',
  aether: 'Aether',
  starshards: 'Starshards',
};

/** Bulk wall/gate upgrade summary line. */
export function structuresUpgradedLine(upgraded: number, requested: number): string {
  if (upgraded === requested) {
    return `Upgraded ${upgraded} ${upgraded === 1 ? 'wall' : 'walls'}.`;
  }
  return `Upgraded ${upgraded} of ${requested} selected walls.`;
}

/** Resource aid sent between partners. */
export function resourcesSentLine(
  sender: number,
  recipient: number,
  resource: 'skystone' | 'aether' | 'starshards',
  delivered: number,
  local: number,
  cast: Cast,
): string | null {
  const label = RESOURCE_LABEL[resource];
  if (sender === local) {
    return `You sent ${delivered} ${label} to ${wardenName(recipient, cast)}.`;
  }
  if (recipient === local) {
    return `${capital(wardenName(sender, cast))} sent you ${delivered} ${label}.`;
  }
  return null;
}

/** Builder Wisp lent or recalled between partners. */
export function wispLentLine(
  sender: number,
  recipient: number | null,
  local: number,
  cast: Cast,
): string | null {
  if (recipient === null) {
    return sender === local ? 'Your Builder Wisp returned home.' : null;
  }
  if (sender === local) {
    return `You lent a Builder Wisp to ${wardenName(recipient, cast)} (+50% build speed).`;
  }
  if (recipient === local) {
    return `${capital(wardenName(sender, cast))} lent you a Builder Wisp (+50% build speed).`;
  }
  return null;
}

/** Active ally reinforcement squad dropped on a partner's raided island. */
export function allyReinforcedLine(
  sender: number,
  island: number,
  unitName: string,
  local: number,
  cast: Cast,
): string | null {
  if (sender === local) {
    return `Your ${unitName} squad dropped in to defend ${wardenName(island, cast)}.`;
  }
  if (island === local) {
    return `${capital(wardenName(sender, cast))} reinforced your island with a ${unitName} squad!`;
  }
  return null;
}

/** Partner recalled aiding Champion and squads. */
export function aidRecalledLine(sender: number, local: number, cast: Cast): string | null {
  if (sender === local) return 'You recalled your defending forces home.';
  if (cast.partners.includes(sender)) {
    return `${capital(wardenName(sender, cast))} recalled their defending forces.`;
  }
  return null;
}

/** Team Bond Combo Burst triggered during a joint raid. */
export function teamBondBurstLine(comboCount: number): string {
  return `Team Bond Surge #${comboCount}! Allied troops healed and hasted!`;
}
