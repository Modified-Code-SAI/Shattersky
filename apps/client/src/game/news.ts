/**
 * How the log tells of the other Wardens and their raids.
 *
 * In a duel there is one other Warden, "the rival". With more seats each is
 * named by their seat, and a raid between two of them is news as well: it
 * moves the standings, and a stronghold under raid cannot be raided.
 */
import type { RaidEndedEvent, RaidStartedEvent, SquadLoadedEvent } from '@shattersky/protocol';

/** Another Warden as the log names them, in a match with so many seats. */
export function wardenName(seat: number, seats: number): string {
  return seats <= 2 ? 'the rival' : `Warden ${seat + 1}`;
}

/** The Wardens who fly a raid together, named as one. */
function raidersName(attackers: readonly number[], seats: number): string {
  if (seats <= 2) return 'the rival';
  return attackers.map((seat) => `Warden ${seat + 1}`).join(' and ');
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

/** A skyship has set out: the player's own, one that comes for them, or one between two others. */
export function raidStartedLine(event: RaidStartedEvent, local: number, seats: number): string {
  if (event.attackers.includes(local)) {
    return seats <= 2
      ? 'Your skyship is over the rival. Scouting before the assault.'
      : `Your skyship is over Warden ${event.defender + 1}'s stronghold. Scouting before the assault.`;
  }
  if (event.defender === local) {
    return seats <= 2
      ? 'A rival skyship is scouting your stronghold.'
      : `${raidersName(event.attackers, seats)}'s skyship is scouting your stronghold.`;
  }
  return `${raidersName(event.attackers, seats)}'s skyship set out for Warden ${event.defender + 1}'s stronghold.`;
}

/** A Sigil was earned on the player's own stronghold. */
export function sigilLostLine(attackers: readonly number[], sigil: string, seats: number): string {
  return `${capital(raidersName(attackers, seats))} earned the ${sigil} Sigil.`;
}

/** The raid on the player's own stronghold is over. `loot` is what was taken, in words, or empty. */
export function homeRaidEndedLine(
  attackers: readonly number[],
  loot: string,
  seats: number,
): string {
  const who = capital(raidersName(attackers, seats));
  return `The raid on your stronghold is over. ${
    loot === '' ? `${who} took nothing.` : `${who} took ${loot}.`
  } What fell will be rebuilt.`;
}

/** A raid between two other Wardens is over, with what it earned. */
export function otherRaidEndedLine(event: RaidEndedEvent, seats: number): string {
  const count = event.sigils.length;
  const earned = count === 0 ? 'no Sigils' : count === 1 ? '1 Sigil' : `${count} Sigils`;
  return `${capital(raidersName(event.attackers, seats))}'s raid on Warden ${event.defender + 1} is over: ${earned}.`;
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
): string {
  if (event.player === local && event.host === local) {
    return `A ${squad} squad went aboard your ${carrier}. It rides along on your next raid.`;
  }
  if (event.player === local) {
    return `Your ${squad} squad went aboard Warden ${event.host + 1}'s ${carrier}.`;
  }
  return `Warden ${event.player + 1} sent a ${squad} squad aboard your ${carrier}.`;
}

/** A siege unit died on a raid, and the squad it carried came out where it stood. */
export function squadReleasedLine(carrier: string, squad: string): string {
  return `The ${carrier} has fallen, and its ${squad} squad came out to fight.`;
}
