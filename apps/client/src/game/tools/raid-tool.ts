/**
 * The raid controls: plan, land, commit.
 *
 * Pick a squad card, then click the landing ring to drop the squad. Drag from
 * the landing spot to a building or a spot to give it a first target: a troop
 * that cannot fight takes a spot only. Hold Shift and drag to land several
 * squads of that kind in a line. Invocations and Paragon powers are armed the
 * same way and cast with a click. A right click orders the Paragon, or puts
 * down whatever is in hand.
 *
 * After the landing, troops fight on their own. Nothing here steers them.
 */
import type { AbilityDef, UnitDef } from '@shattersky/data';
import {
  angleFromRadians,
  type Command,
  type IslandId,
  type PlayerView,
  type SquadTarget,
  type UnitView,
  type WorldView,
} from '@shattersky/protocol';
import { rangeBonusPermilleAt } from '@shattersky/sim';
import {
  clampToIsland,
  distance,
  fixedReachOf,
  footprintCentre,
  footprintOf,
  landingLine,
  reachOf,
  shapeOf,
  structureAt,
  toVec2,
} from '../ground.ts';
import {
  NO_OVERLAY,
  type ConeMark,
  type OverlayState,
  type ReachMark,
  type RingMark,
} from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import {
  TARGET_REACH,
  checkParagonPowerReady,
  paragonNameOf,
  paragonOrderAt,
  paragonPowerCommand,
  paragonPowerOf,
  paragonUnitOf,
  powerRings,
} from './paragon.ts';
import {
  localPlayerOf,
  rejectionText,
  type PointerInfo,
  type Tool,
  type ToolHost,
} from './tool.ts';

/** What the player is holding, ready to place with a click. */
export type Armed =
  | { readonly kind: 'squad'; readonly unitType: string }
  | { readonly kind: 'paragon' }
  | { readonly kind: 'invocation'; readonly invocation: string }
  | { readonly kind: 'power'; readonly slot: 0 | 1 | 2 }
  | { readonly kind: 'rallyFlare' };

/** Where a raider's Paragon is: still to be sent down, on its way, in the fight, or fallen. */
export type ParagonStatus = 'ready' | 'landing' | 'fighting' | 'fallen';

/**
 * Where a seat's Paragon is, for a raid on `island`. It waits at home until it
 * is sent, falls as a comet like a squad, and then fights on the island. Null
 * when the seat brought no Paragon.
 */
export function paragonStatus(
  world: WorldView,
  player: PlayerView,
  island: IslandId,
): ParagonStatus | null {
  const own = player.paragon;
  if (own === null) return null;
  if (own.revivesTick !== null) return 'fallen';
  const falling = world.landings.some(
    (landing) => landing.owner === player.id && landing.unitType === own.type,
  );
  if (falling) return 'landing';
  const unit = own.unit === null ? undefined : world.units.find((entry) => entry.id === own.unit);
  return unit?.island === island ? 'fighting' : 'ready';
}

/** A press on the ground that has not been let go yet. */
interface Aim {
  readonly start: GroundPoint;
  current: GroundPoint;
  /** Shift is held: several squads in a line. */
  line: boolean;
}

/** A drag shorter than this, in tiles, is still a plain click. */
const AIM_THRESHOLD = 1;

/**
 * True for a troop that can harm the other side, as the simulation tells it:
 * one with an attack. A healer has none.
 */
export function fights(def: UnitDef | undefined): boolean {
  return def?.attack !== undefined;
}

export function sameArmed(a: Armed | null, b: Armed | null): boolean {
  if (a === null || b === null) return a === b;
  switch (a.kind) {
    case 'squad':
      return b.kind === 'squad' && a.unitType === b.unitType;
    case 'invocation':
      return b.kind === 'invocation' && a.invocation === b.invocation;
    case 'power':
      return b.kind === 'power' && a.slot === b.slot;
    case 'paragon':
      return b.kind === 'paragon';
    case 'rallyFlare':
      return b.kind === 'rallyFlare';
  }
}

export class RaidTool implements Tool {
  readonly #host: ToolHost;
  #armed: Armed | null = null;
  #aim: Aim | null = null;
  #hover: GroundPoint | null = null;
  #hoveredStructureId: number | null = null;

  constructor(host: ToolHost) {
    this.#host = host;
  }

  /** What is in hand. */
  get armed(): Armed | null {
    return this.#armed;
  }

  /** Enemy structure currently under the pointer during a raid, or null. */
  get hoveredStructureId(): number | null {
    return this.#hoveredStructureId;
  }

  /** Raids have no pieces to turn. */
  readonly placing = false;

  /** Picks something up, or puts it down if it is already in hand. */
  arm(armed: Armed): void {
    this.#aim = null;
    this.#armed = sameArmed(this.#armed, armed) ? null : armed;
    this.#host.changed();
  }

  /** The cards the number keys pick, in order: the squads, then the Paragon. */
  deck(): Armed[] {
    const player = localPlayerOf(this.#host);
    if (player === undefined) return [];
    const cards: Armed[] = player.squads.map((stock) => ({
      kind: 'squad',
      unitType: stock.unitType,
    }));
    if (player.paragon !== null) cards.push({ kind: 'paragon' });
    return cards;
  }

  wantsPress(): boolean {
    return this.#armed !== null;
  }

  hover(info: PointerInfo): void {
    this.#hover = info.ground;
    const hit =
      info.ground === null
        ? null
        : structureAt(
            this.#host.session.sim.world,
            this.#host.data,
            this.#host.island.id,
            info.ground,
            {
              viewer: this.#host.session.localPlayer,
              standingOnly: true,
              reach: 0.65,
            },
          );
    const nextId = hit?.id ?? null;
    if (nextId !== this.#hoveredStructureId) {
      this.#hoveredStructureId = nextId;
      this.#host.changed();
    }
  }

  leave(): void {
    this.#hover = null;
    if (this.#hoveredStructureId !== null) {
      this.#hoveredStructureId = null;
      this.#host.changed();
    }
  }

  press(info: PointerInfo): void {
    this.#hover = info.ground;
    if (this.#armed === null || info.ground === null) return;
    this.#aim = { start: info.ground, current: info.ground, line: info.shift };
  }

  drag(info: PointerInfo): void {
    this.#hover = info.ground;
    if (this.#aim === null || info.ground === null) return;
    this.#aim.current = info.ground;
    this.#aim.line = info.shift;
  }

  release(info: PointerInfo, dragged: boolean): void {
    const aim = this.#aim;
    const armed = this.#armed;
    this.#aim = null;
    if (armed === null) return;
    if (aim === null) {
      // The press began off the ground, on the sky.
      if (armed.kind === 'squad') this.#host.say(rejectionText('outsideLandingRing'));
      this.#host.changed();
      return;
    }
    if (info.ground !== null) aim.current = info.ground;
    const far = dragged && distance(aim.start, aim.current) >= AIM_THRESHOLD;

    switch (armed.kind) {
      case 'squad':
        this.#landSquads(armed.unitType, aim, far);
        break;
      case 'paragon':
        if (this.#send({ type: 'landParagon', at: toVec2(aim.start) })) this.#armed = null;
        break;
      case 'invocation':
        this.#cast(armed.invocation, aim, far);
        break;
      case 'power':
        this.#usePower(armed.slot, aim);
        break;
      case 'rallyFlare': {
        const hit = structureAt(
          this.#host.session.sim.world,
          this.#host.data,
          this.#host.island.id,
          aim.start,
          {
            viewer: this.#host.session.localPlayer,
            standingOnly: true,
            reach: TARGET_REACH,
          },
        );
        if (
          this.#send({
            type: 'rallyFlare',
            at: toVec2(aim.start),
            target: hit?.id ?? null,
          })
        ) {
          this.#armed = null;
        }
        break;
      }
    }
    this.#host.changed();
  }

  click(): void {
    // Nothing in hand: a click on the world selects nothing during a raid.
  }

  secondary(info: PointerInfo): void {
    if (this.cancel()) return;
    this.#orderParagon(info);
  }

  cancel(): boolean {
    if (this.#aim !== null) {
      this.#aim = null;
      this.#host.changed();
      return true;
    }
    if (this.#armed !== null) {
      this.#armed = null;
      this.#host.changed();
      return true;
    }
    return false;
  }

  abandon(): void {
    this.#aim = null;
  }

  act(action: string): boolean {
    const slot = /^slot([1-9])$/.exec(action);
    if (slot !== null) {
      const card = this.deck()[Number(slot[1]) - 1];
      if (card === undefined) return false;
      if (card.kind === 'squad' && this.#stockOf(card.unitType) < 1) return false;
      // A Paragon that is already down, or fallen, cannot be sent again.
      if (card.kind === 'paragon' && this.#paragonStatus() !== 'ready') return false;
      this.arm(card);
      return true;
    }
    const power = /^paragonPower([1-3])$/.exec(action);
    if (power !== null) return this.pickPower((Number(power[1]) - 1) as 0 | 1 | 2);
    const invocation = /^invocation([1-5])$/.exec(action);
    if (invocation !== null) {
      const stock = localPlayerOf(this.#host)?.invocations[Number(invocation[1]) - 1];
      if (stock === undefined || stock.count < 1) return false;
      this.arm({ kind: 'invocation', invocation: stock.invocation });
      return true;
    }
    return false;
  }

  /**
   * Readies one of the Paragon's powers. A power with nothing to aim goes off
   * at once. One that cannot be used just now says why and is not picked up.
   * Returns false when there is no such power at all.
   */
  pickPower(slot: 0 | 1 | 2): boolean {
    const def = this.#powerDef(slot);
    if (def === undefined) return false;
    const armed = this.#armed;
    if (armed?.kind === 'power' && armed.slot === slot) {
      // The same key again puts it down.
      this.arm(armed);
      return true;
    }
    const unit = this.#paragonUnit();
    if (unit === null) {
      const name = this.#paragonName();
      this.#host.say(
        this.#paragonStatus() === 'fallen'
          ? `${name} has fallen.`
          : `${name} is not on the island yet.`,
      );
    } else if (def.targeting === 'none') {
      this.#send({ type: 'useParagonPower', slot, at: null, target: null });
    } else {
      // Asked as if aimed at the Paragon's own feet: is the power itself ready?
      const reason = checkParagonPowerReady(this.#host, slot, unit.pos);
      if (reason !== null) {
        this.#host.say(rejectionText(reason));
      } else {
        this.arm({ kind: 'power', slot });
      }
    }
    this.#host.changed();
    return true;
  }

  overlay(): OverlayState {
    const armed = this.#armed;
    if (armed === null) return this.#hoverThreatOverlay();
    const aim = this.#aim;

    if (armed.kind === 'squad') {
      if (aim === null) {
        return this.#hover === null
          ? NO_OVERLAY
          : { ...NO_OVERLAY, landings: [this.#landingMark(armed.unitType, this.#hover)] };
      }
      const far = distance(aim.start, aim.current) >= AIM_THRESHOLD;
      if (aim.line) {
        return {
          ...NO_OVERLAY,
          landings: this.#lineSpots(armed.unitType, aim).map((spot) =>
            this.#landingMark(armed.unitType, spot),
          ),
        };
      }
      const landing = this.#landingMark(armed.unitType, aim.start);
      if (!far || !landing.valid) return { ...NO_OVERLAY, landings: [landing] };
      const target = this.#targetAt(armed.unitType, aim.current);
      return {
        ...NO_OVERLAY,
        landings: [landing],
        arrow: { fromX: aim.start.x, fromZ: aim.start.z, toX: target.at.x, toZ: target.at.z },
        highlights: target.highlight === null ? [] : [target.highlight],
      };
    }

    const spot = aim?.start ?? this.#hover;
    if (spot === null) return NO_OVERLAY;
    if (armed.kind === 'paragon') {
      const valid = this.#host.session.check({ type: 'landParagon', at: toVec2(spot) }) === null;
      return { ...NO_OVERLAY, landings: [{ x: spot.x, z: spot.z, valid }] };
    }
    if (armed.kind === 'rallyFlare') {
      const hit = structureAt(
        this.#host.session.sim.world,
        this.#host.data,
        this.#host.island.id,
        spot,
        {
          viewer: this.#host.session.localPlayer,
          standingOnly: true,
          reach: TARGET_REACH,
        },
      );
      const def = hit === null ? undefined : this.#host.data.structure(hit.type);
      const highlight =
        hit !== null && def !== undefined
          ? {
              structure: hit.id,
              tile: hit.tile,
              size: footprintOf(def, hit.facing),
              tone: 'target' as const,
            }
          : null;
      return {
        ...NO_OVERLAY,
        rings: [{ x: spot.x, z: spot.z, radius: 2.2, tone: 'guide' }],
        highlights: highlight === null ? [] : [highlight],
      };
    }
    const def =
      armed.kind === 'invocation'
        ? this.#host.data.invocation(armed.invocation)
        : this.#powerDef(armed.slot);
    const far = aim !== null && distance(aim.start, aim.current) >= AIM_THRESHOLD;
    // A power reaches only so far from the Paragon: its rings show how far,
    // and where a click beyond that will really strike.
    const rings: RingMark[] =
      armed.kind === 'power'
        ? powerRings(this.#host, armed.slot, spot)
        : [{ x: spot.x, z: spot.z, radius: (def?.radiusMilli ?? 1000) / 1000, tone: 'cast' }];
    return {
      ...NO_OVERLAY,
      rings,
      arrow:
        aim !== null && far && def?.targeting === 'direction'
          ? { fromX: aim.start.x, fromZ: aim.start.z, toX: aim.current.x, toZ: aim.current.z }
          : null,
    };
  }

  /** Draws the hovered enemy building's outline and exact firing reach / cone (with High-Ground +15% scaling). */
  #hoverThreatOverlay(): OverlayState {
    if (this.#hoveredStructureId === null) return NO_OVERLAY;
    const world = this.#host.session.sim.world;
    const island = this.#host.island;
    const hit = world.structures.find(
      (entry) =>
        entry.id === this.#hoveredStructureId &&
        entry.island === island.id &&
        entry.state !== 'destroyed' &&
        !entry.hidden &&
        entry.hp > 0,
    );
    if (hit === undefined) return NO_OVERLAY;
    const def = this.#host.data.structure(hit.type);
    if (def === undefined) return NO_OVERLAY;
    const size = footprintOf(def, hit.facing);
    const elevScale =
      rangeBonusPermilleAt(
        island.topology ?? 'plateau',
        island.sizeTiles,
        hit.tile.tx,
        hit.tile.ty,
      ) / 1000;
    const cones: ConeMark[] = [];
    const reaches: ReachMark[] = [];
    const wedge = fixedReachOf(def, hit.tile, hit.facing, hit.mode);
    if (wedge !== null) {
      const across = hit.facing % 2 === 0 ? size.w : size.h;
      const baseRange = Math.max(0, wedge.length - across / 2);
      cones.push({
        ...wedge,
        length: across / 2 + baseRange * elevScale,
        facing: hit.facing,
        tone: 'bad',
      });
    } else {
      const reach = reachOf(def, hit.tile, hit.facing, hit.mode);
      if (reach !== null) {
        reaches.push({
          ...reach,
          range: reach.range * elevScale,
          tone: 'bad',
        });
      }
    }
    return {
      ...NO_OVERLAY,
      highlights: [{ structure: hit.id, tile: hit.tile, size, tone: 'hover' }],
      cones,
      reaches,
    };
  }

  // -------------------------------------------------------------------------
  // Squads
  // -------------------------------------------------------------------------

  #stockOf(unitType: string): number {
    const squads = localPlayerOf(this.#host)?.squads ?? [];
    return squads.find((entry) => entry.unitType === unitType)?.count ?? 0;
  }

  /** Max squads of `unitType` that may still be landed in one drag (respecting joint-raid half cap). */
  #maxLandable(unitType: string): number {
    let limit = this.#stockOf(unitType);
    if (limit <= 0) return 0;
    const { session, data, island } = this.#host;
    const player = localPlayerOf(this.#host);
    const def = data.unit(unitType);
    if (player === undefined || def?.slot !== 'army' || def.capacity <= 0) {
      return limit;
    }
    const raid = session.sim.world.raids.find(
      (entry) =>
        entry.island === island.id &&
        entry.phase !== 'ended' &&
        entry.attackers.includes(player.id),
    );
    if (raid === undefined || raid.attackers.length <= 1) return limit;
    const capOf = (id: string): number => {
      const unit = data.unit(id);
      return unit?.slot === 'army' ? unit.capacity : 0;
    };
    let atHomeCap = 0;
    for (const stock of player.squads) atHomeCap += stock.count * capOf(stock.unitType);
    for (const entry of player.training) atHomeCap += capOf(entry.unitType);
    for (const entry of player.healing) atHomeCap += entry.count * capOf(entry.unitType);
    const landedCap = Math.max(0, player.armyUsed - atHomeCap);
    const halfCap = Math.floor((data.tier(player.tier)?.armyCapacity ?? 0) / 2);
    const room = Math.max(0, Math.floor((halfCap - landedCap) / def.capacity));
    limit = Math.min(limit, room);
    return limit;
  }

  #landCommand(unitType: string, spot: GroundPoint, firstTarget: SquadTarget | null): Command {
    return { type: 'landSquad', unitType, at: toVec2(spot), firstTarget };
  }

  #landingMark(unitType: string, spot: GroundPoint) {
    const valid = this.#host.session.check(this.#landCommand(unitType, spot, null)) === null;
    return { x: spot.x, z: spot.z, valid };
  }

  #lineSpots(unitType: string, aim: Aim): GroundPoint[] {
    const shape = shapeOf(this.#host.island);
    return landingLine(shape, aim.start, aim.current, this.#maxLandable(unitType));
  }

  /**
   * What a drag that ends here points the squad at: a building, or the spot
   * itself. A troop that cannot fight, such as a healer, has no use for a
   * building: the only order it takes is to go to a spot.
   */
  #targetAt(unitType: string, point: GroundPoint) {
    const { session, data, island } = this.#host;
    const structure = fights(data.unit(unitType))
      ? structureAt(session.sim.world, data, island.id, point, {
          viewer: session.localPlayer,
          standingOnly: true,
          reach: TARGET_REACH,
        })
      : null;
    const def = structure === null ? undefined : data.structure(structure.type);
    if (structure !== null && def !== undefined) {
      const size = footprintOf(def, structure.facing);
      return {
        target: { kind: 'structure', structure: structure.id } satisfies SquadTarget,
        at: footprintCentre(structure.tile, size),
        highlight: {
          structure: structure.id,
          tile: structure.tile,
          size,
          tone: 'target' as const,
        },
      };
    }
    const at = clampToIsland(shapeOf(island), point);
    return {
      target: { kind: 'point', at: toVec2(at) } satisfies SquadTarget,
      at,
      highlight: null,
    };
  }

  #landSquads(unitType: string, aim: Aim, far: boolean): void {
    const before = this.#stockOf(unitType);
    let landed = 0;
    if (far && aim.line) {
      const spots = this.#lineSpots(unitType, aim);
      // One word of explanation is enough for a whole line that cannot land.
      let refusal: string | null = null;
      for (const spot of spots) {
        const command = this.#landCommand(unitType, spot, null);
        const reason = this.#host.session.check(command);
        if (reason === null) {
          this.#host.session.send(command);
          landed += 1;
        } else {
          refusal ??= rejectionText(reason);
        }
      }
      if (landed === 0 && refusal !== null) this.#host.say(refusal);
    } else {
      const target = far ? this.#targetAt(unitType, aim.current).target : null;
      if (this.#send(this.#landCommand(unitType, aim.start, target))) landed = 1;
    }
    // That was the last squad of its kind.
    if (landed > 0 && before - landed <= 0) this.#armed = null;
  }

  // -------------------------------------------------------------------------
  // Powers
  // -------------------------------------------------------------------------

  #powerDef(slot: 0 | 1 | 2): AbilityDef | undefined {
    return paragonPowerOf(this.#host, slot);
  }

  /** The way a drag points, as the simulation writes directions. */
  #directionOf(aim: Aim, far: boolean): number {
    const shape = shapeOf(this.#host.island);
    // With no drag, a directed power points at the middle of the island.
    const to = far ? aim.current : { x: shape.centreX, z: shape.centreZ };
    return angleFromRadians(Math.atan2(to.z - aim.start.z, to.x - aim.start.x));
  }

  #cast(invocation: string, aim: Aim, far: boolean): void {
    const def = this.#host.data.invocation(invocation);
    const direction = def?.targeting === 'direction' ? this.#directionOf(aim, far) : null;
    const sent = this.#send({
      type: 'castInvocation',
      invocation,
      at: toVec2(aim.start),
      direction,
    });
    if (!sent) return;
    const left = localPlayerOf(this.#host)?.invocations.find(
      (entry) => entry.invocation === invocation,
    );
    if ((left?.count ?? 0) <= 1) this.#armed = null;
  }

  #usePower(slot: 0 | 1 | 2, aim: Aim): void {
    const command = paragonPowerCommand(this.#host, slot, aim.start);
    if (command !== null && this.#send(command)) this.#armed = null;
  }

  // -------------------------------------------------------------------------
  // The Paragon
  // -------------------------------------------------------------------------

  #paragonName(): string {
    return paragonNameOf(this.#host);
  }

  #paragonStatus(): ParagonStatus | null {
    const player = localPlayerOf(this.#host);
    if (player === undefined) return null;
    return paragonStatus(this.#host.session.sim.world, player, this.#host.island.id);
  }

  #paragonUnit(): UnitView | null {
    return paragonUnitOf(this.#host);
  }

  #orderParagon(info: PointerInfo): void {
    if (info.ground === null) return;
    const command = paragonOrderAt(this.#host, info.ground);
    if (command !== null) this.#send(command);
  }

  /** Sends a command if the simulation would take it. Says why when it would not. */
  #send(command: Command): boolean {
    const reason = this.#host.session.check(command);
    if (reason !== null) {
      this.#host.say(rejectionText(reason));
      return false;
    }
    this.#host.session.send(command);
    return true;
  }
}
