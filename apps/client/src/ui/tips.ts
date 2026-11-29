/**
 * The pop-up that opens over a card when the player rests the pointer on it:
 * what the building or troop is for, when to use it and what beats it, then
 * its numbers from the game data and, last, what stops the player using it
 * now. One model for every kind of card, so every pop-up reads alike.
 */
import type { StructureCategory } from '@shattersky/data';
import { aboutParagon, aboutStructure, aboutUnit, type About } from './about.ts';
import type { TrainCardModel } from './economy.ts';
import { roman } from './format.ts';
import type { DrawerCardModel, SquadCardModel } from './model.ts';
import { priceInWords, secondsInWords } from './Price.tsx';
import { SIGN_MEANINGS } from './signs.ts';

export interface TipModel {
  readonly name: string;
  /** What kind of piece it is, such as "Defense" or "Melee swarm". */
  readonly kind: string;
  /** What it is for. Null for a piece with no words yet. */
  readonly about: About | null;
  /** Its numbers, as short sentences: reach and damage, size, cost. */
  readonly facts: readonly string[];
  /** Why the player cannot use it now, or null. */
  readonly why: string | null;
}

/** What kind of building each category holds, as the pop-up names it. */
const KIND_NAMES: Record<StructureCategory, string> = {
  core: 'The core of your stronghold',
  defense: 'Defense',
  wall: 'Wall',
  trap: 'Trap, hidden from raiders',
  resource: 'Economy',
  army: 'Army building',
};

/** The labels of the parts of a pop-up, shared by the page and its words aloud. */
export const TIP_LABELS = { use: 'Use it:', weak: 'Weak against:' } as const;

function sentences(parts: readonly (string | null)[]): string[] {
  return parts.filter((part): part is string => part !== null && part !== '');
}

/** The pop-up of a card in the build drawer. */
export function pieceTip(card: DrawerCardModel): TipModel {
  const locked = card.lockedUntilTier !== null;
  const cost = sentences([
    card.price.length > 0 ? `Costs ${priceInWords(card.price)}.` : null,
    card.buildSeconds > 0 ? `A Wisp builds it in ${secondsInWords(card.buildSeconds)}.` : null,
  ]).join(' ');
  return {
    name: card.name,
    kind: KIND_NAMES[card.category],
    about: aboutStructure(card.type),
    facts: sentences([
      card.weapon === null ? null : `${card.weapon}.`,
      card.modes,
      // A piece of a later tier has no room yet: "0 of 0" would say nothing.
      `${card.footprint.w} by ${card.footprint.h} tiles.` +
        (locked ? '' : ` You have ${card.owned} of ${card.limit}.`),
      locked ? null : cost,
    ]),
    why: locked ? `Unlocks at tier ${roman(card.lockedUntilTier ?? 1)}.` : card.blocked,
  };
}

/** How big a squad of a troop is and the room it takes, as a sentence. */
function squadFact(squadSize: number, slot: 'army' | 'siege', capacity: number): string {
  return `${squadSize} to a squad, ${slot === 'siege' ? 'the siege slot and no army capacity' : `${capacity} army capacity`}.`;
}

/** The pop-up of a troop in the Army list, which trains a squad of it. */
export function troopTip(card: TrainCardModel): TipModel {
  const locked = card.lockedUntilTier !== null;
  return {
    name: card.name,
    kind: card.role,
    about: aboutUnit(card.unitType),
    facts: sentences([
      `${SIGN_MEANINGS[card.sign]}.`,
      squadFact(card.squadSize, card.slot, card.capacity),
      card.carries > 0
        ? 'It takes one squad along, which comes out to fight where it falls.'
        : null,
      card.price.length > 0 && !locked
        ? `A squad costs ${priceInWords(card.price)}` +
          (card.seconds > 0 ? ` and trains in ${secondsInWords(card.seconds)}.` : '.')
        : null,
      card.ready ? 'Click to train a squad.' : null,
    ]),
    why: locked ? `Unlocks at tier ${roman(card.lockedUntilTier ?? 1)}.` : card.blocked,
  };
}

/** The pop-up of a squad card on a raid, which lands it. */
export function squadTip(squad: SquadCardModel): TipModel {
  return {
    name: squad.name,
    kind: squad.role,
    about: aboutUnit(squad.unitType),
    facts: sentences([
      `${SIGN_MEANINGS[squad.sign]}.`,
      `${squad.squadSize} to a squad. ${squad.count} ready to land.`,
      squad.fights ? null : 'It fights nothing: the raid is over once nobody who fights is left.',
      squad.carrying === null
        ? null
        : `A ${squad.carrying} squad rides in it, and comes out to fight where it falls.`,
    ]),
    why: null,
  };
}

/**
 * The pop-up of a troop on a card that sends a squad of it somewhere: into
 * the Garrison Hall, aboard a siege unit or to a partner. `what` says what a
 * click does.
 */
export function sendTip(
  card: { readonly unitType: string; readonly name: string; readonly blocked: string | null },
  kind: string,
  what: readonly string[],
): TipModel {
  return {
    name: card.name,
    kind,
    about: aboutUnit(card.unitType),
    facts: what,
    why: card.blocked,
  };
}

/** The pop-up of the player's Paragon, at home or on a raid. */
export function paragonTip(
  type: string,
  name: string,
  facts: readonly string[],
  why: string | null = null,
): TipModel {
  return { name, kind: 'Your Paragon', about: aboutParagon(type), facts, why };
}

/** The words of a pop-up as one run of text, for a screen reader and the browser tests. */
export function tipText(tip: TipModel): string {
  const about = tip.about;
  return sentences([
    `${tip.name}. ${tip.kind}.`,
    about?.does ?? null,
    about === null ? null : `${TIP_LABELS.use} ${about.use}`,
    about?.weak === null || about === null ? null : `${TIP_LABELS.weak} ${about.weak}`,
    ...tip.facts,
    tip.why,
  ]).join(' ');
}

/** Where a pop-up would rather open: above its card, or to its left. */
export type TipSide = 'above' | 'left';

export interface TipSpot {
  readonly left: number;
  readonly top: number;
  /** Where it opened, for the little arrow that points at the card. */
  readonly side: 'above' | 'below' | 'left';
}

/** Room left between a pop-up and its card, and between it and the edge of the view, in pixels. */
const GAP = 10;
const MARGIN = 8;

/**
 * Where a pop-up of a size opens beside a card, in pixels from the top left
 * of the view. It opens on the side asked for when it fits there, else above,
 * else below, and never past the edge of the view.
 */
export function placeTip(
  card: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  size: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
  side: TipSide,
): TipSpot {
  const clamp = (value: number, room: number, length: number): number =>
    Math.round(Math.min(Math.max(value, MARGIN), Math.max(MARGIN, room - length - MARGIN)));
  const across = clamp(card.left + card.width / 2 - size.width / 2, view.width, size.width);
  if (side === 'left') {
    const left = card.left - GAP - size.width;
    if (left >= MARGIN) {
      const top = clamp(card.top + card.height / 2 - size.height / 2, view.height, size.height);
      return { left: Math.round(left), top, side: 'left' };
    }
  }
  const above = card.top - GAP - size.height;
  if (above >= MARGIN) return { left: across, top: Math.round(above), side: 'above' };
  return {
    left: across,
    top: clamp(card.top + card.height + GAP, view.height, size.height),
    side: 'below',
  };
}
