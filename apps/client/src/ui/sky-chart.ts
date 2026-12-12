/**
 * The sky chart: every rival of a seat, with what a raid there would find and
 * whether the skyship can go.
 *
 * Like the rest of the model this is plain data and arithmetic. Whether the
 * skyship may fly is never worked out here: the simulation is asked, with
 * `check`.
 */
import type { DataIndex } from '@shattersky/data';
import { SIGILS, type PlayerView, type ResourcesView, type WorldView } from '@shattersky/protocol';
import { renownSigilsAgainst } from '@shattersky/sim';
import {
  buildLaunch,
  secondsUntil,
  siegeOf,
  type Check,
  type LaunchModel,
  type SiegeModel,
} from './economy.ts';
import { partnerHallOf, type PartnerHallModel } from './services.ts';

/** One rival on the sky chart. */
export interface RivalModel {
  readonly seat: number;
  readonly renown: number;
  /** Ascension tier, 1 to 5. */
  readonly tier: number;
  /** Seconds its Aegis shield still holds. Zero when it has none. */
  readonly shield: number;
  /** What a raid would carry home if every store there fell. */
  readonly loot: ResourcesView;
  /**
   * How many of a raid's Sigils would earn Renown there: 3, or fewer while
   * the stronghold is barely built.
   */
  readonly renownSigils: number;
  /**
   * Squads that stand ready: the army it could raid with. While its skyship
   * is out they are aboard, until they land.
   */
  readonly squads: number;
  /** True while its skyship is out on a raid of its own, and its army with it. */
  readonly away: boolean;
  /** True while that raid is on the player's own stronghold. */
  readonly raidingYou: boolean;
  /** True while that raid is on the stronghold of a partner of the player. */
  readonly raidingPartner: boolean;
  /** Whether the player's skyship can go there now, and why not. */
  readonly launch: LaunchModel;
}

/** A Warden on the player's own team, in a team match. */
export interface PartnerModel {
  readonly seat: number;
  /** Ascension tier, 1 to 5. */
  readonly tier: number;
  /** Squads that stand ready, at home or aboard its skyship. */
  readonly squads: number;
  /** The seat whose stronghold its skyship is over. Null while it is home. */
  readonly raiding: number | null;
  /** The seats that raid its stronghold now. Empty while nobody does. */
  readonly raidedBy: readonly number[];
  /** Its Garrison Hall, and the squads the player could send in. Null while it has none. */
  readonly hall: PartnerHallModel | null;
  /** Its siege unit at home, and the squads the player could send aboard. Null while it has none. */
  readonly siege: SiegeModel | null;
  /** Seconds left before the player can send another resource chunk (0 when ready). */
  readonly resourceAidCooldown: number;
  /** Sender's current resources for enabling/disabling 100/250/500 gift buttons. */
  readonly senderResources: ResourcesView;
  /** Partner's current resources & storage caps so full stores are shown clearly. */
  readonly partnerResources: ResourcesView;
  readonly partnerStorage: ResourcesView;
  /** True when the player is currently lending a Builder Wisp to this partner. */
  readonly lentWispHere: boolean;
  /** True when the player can lend a Builder Wisp to this partner right now. */
  readonly canLendWisp: boolean;
}

export interface SkyChartModel {
  /** In seat order. */
  readonly rivals: readonly RivalModel[];
  /** The player's partners, in seat order. Empty where every Warden fights alone. */
  readonly partners: readonly PartnerModel[];
}

/**
 * What a raid would take from a Warden who holds so much, if every store
 * fell: the share the game's rules give, rounded down as the game rounds it.
 */
export function lootOnOffer(data: DataIndex, held: ResourcesView): ResourcesView {
  const share = data.data.rules.loot;
  return {
    skystone: Math.trunc((held.skystone * share.skystonePermille) / 1000),
    aether: Math.trunc((held.aether * share.aetherPermille) / 1000),
    starshards: Math.trunc((held.starshards * share.starshardsPermille) / 1000),
  };
}

/**
 * What a raid on a barely built stronghold is worth, in a few words, or null
 * when every Sigil there earns Renown.
 */
export function barelyBuiltLine(renownSigils: number): string | null {
  if (renownSigils >= SIGILS.length) return null;
  return renownSigils === 1
    ? 'Barely built: only 1 Sigil earns Renown there.'
    : `Barely built: only ${renownSigils} Sigils earn Renown there.`;
}

/**
 * The sky chart of a seat: every Warden of another team, and the player's
 * partners. Null when there is nobody to raid.
 */
export function skyChartOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  check: Check,
): SkyChartModel | null {
  const rivals = world.players.filter((other) => other.team !== player.team);
  if (rivals.length === 0) return null;
  /** The raid a seat's skyship is out on. */
  const raidOf = (seat: PlayerView) =>
    seat.raid === null ? undefined : world.raids.find((raid) => raid.id === seat.raid);
  const partners = world.players.filter(
    (other) => other.team === player.team && other.id !== player.id,
  );
  const resourceAidCooldown = secondsUntil(world, player.resourceAidReadyTick);
  return {
    rivals: rivals.map((rival): RivalModel => {
      const theirs = raidOf(rival);
      return {
        seat: rival.id,
        renown: rival.renown,
        tier: rival.tier,
        shield: secondsUntil(world, rival.shieldEndsTick),
        loot: lootOnOffer(data, rival.resources),
        renownSigils: renownSigilsAgainst(world, data, rival.id),
        squads: rival.squads.reduce((sum, stock) => sum + stock.count, 0),
        away: theirs !== undefined,
        raidingYou: theirs?.defender === player.id,
        raidingPartner: partners.some((partner) => partner.id === theirs?.defender),
        launch: buildLaunch(world, data, player, rival.id, check),
      };
    }),
    partners: partners.map((partner): PartnerModel => {
      const upon = world.raids.find(
        (raid) => raid.defender === partner.id && raid.phase !== 'ended',
      );
      const lentWispHere = player.lentWispTo === partner.id;
      const canLendWisp =
        !lentWispHere && check({ type: 'lendWisp', recipient: partner.id }) === null;
      return {
        seat: partner.id,
        tier: partner.tier,
        squads: partner.squads.reduce((sum, stock) => sum + stock.count, 0),
        raiding: raidOf(partner)?.defender ?? null,
        raidedBy: upon?.attackers ?? [],
        hall: partnerHallOf(world, data, player, partner, check),
        siege: siegeOf(data, player, check, partner),
        resourceAidCooldown,
        senderResources: player.resources,
        partnerResources: partner.resources,
        partnerStorage: partner.storage,
        lentWispHere,
        canLendWisp,
      };
    }),
  };
}
