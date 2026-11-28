/**
 * The raid controls: plan, land, commit.
 *
 * Pick a squad card, then click the landing ring to drop the squad. Drag from
 * the landing spot to a building or a spot to give it a first target. Hold
 * Shift and drag to land several squads of that kind in a line. Invocations
 * and Paragon powers are armed the same way and cast with a click. A right
 * click orders the Paragon, or puts down whatever is in hand.
 *
 * After the landing, troops fight on their own. Nothing here steers them.
 */
import type { AbilityDef } from '@shattersky/data';
import {
  angleFromRadians,
  type Command,
  type ParagonOrder,
  type SquadTarget,
  type UnitView,
} from '@shattersky/protocol';
import {
  clampToIsland,
  distance,
  footprintCentre,
  footprintOf,
  landingLine,
  shapeOf,
  structureAt,
  toVec2,
  unitAt,
} from '../ground.ts';
import { NO_OVERLAY, type OverlayState } from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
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
  | { readonly kind: 'power'; readonly slot: 0 | 1 | 2 };

/** A press on the ground that has not been let go yet. */
interface Aim {
  readonly start: GroundPoint;
  current: GroundPoint;
  /** Shift is held: several squads in a line. */
  line: boolean;
}

/** A drag shorter than this, in tiles, is still a plain click. */
const AIM_THRESHOLD = 1;
/** How close to a building the pointer must be to mean that building, in tiles. */
const TARGET_REACH = 0.5;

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
  }
}

export class RaidTool implements Tool {
  readonly #host: ToolHost;
  #armed: Armed | null = null;
  #aim: Aim | null = null;
  #hover: GroundPoint | null = null;

  constructor(host: ToolHost) {
    this.#host = host;
  }

  /** What is in hand. */
  get armed(): Armed | null {
    return this.#armed;
  }

  /** Raids have no pieces to turn. */
  readonly placing = false;

  /** Picks something up, or puts it down if it is already in hand. */
  arm(armed: Armed): void {
    this.#aim = null;
    this.#armed = sameArmed(this.#armed, armed) ? null : armed;
    this.#host.changed();
  }

  /** The cards the number keys pick, in order: squads that are left, then the Paragon. */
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
  }

  leave(): void {
    this.#hover = null;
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
   * at once. Returns false when there is no such power to use.
   */
  pickPower(slot: 0 | 1 | 2): boolean {
    const def = this.#powerDef(slot);
    if (def === undefined) return false;
    if (def.targeting === 'none') {
      this.#send({ type: 'useParagonPower', slot, at: null, target: null });
      this.#host.changed();
    } else {
      this.arm({ kind: 'power', slot });
    }
    return true;
  }

  overlay(): OverlayState {
    const armed = this.#armed;
    if (armed === null) return NO_OVERLAY;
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
      const target = this.#targetAt(aim.current);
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
    const def =
      armed.kind === 'invocation'
        ? this.#host.data.invocation(armed.invocation)
        : this.#powerDef(armed.slot);
    const radius = (def?.radiusMilli ?? 1000) / 1000;
    const far = aim !== null && distance(aim.start, aim.current) >= AIM_THRESHOLD;
    return {
      ...NO_OVERLAY,
      rings: [{ x: spot.x, z: spot.z, radius, tone: 'cast' }],
      arrow:
        aim !== null && far && def?.targeting === 'direction'
          ? { fromX: aim.start.x, fromZ: aim.start.z, toX: aim.current.x, toZ: aim.current.z }
          : null,
    };
  }

  // -------------------------------------------------------------------------
  // Squads
  // -------------------------------------------------------------------------

  #stockOf(unitType: string): number {
    const squads = localPlayerOf(this.#host)?.squads ?? [];
    return squads.find((entry) => entry.unitType === unitType)?.count ?? 0;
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
    return landingLine(shape, aim.start, aim.current, this.#stockOf(unitType));
  }

  /** What a drag that ends here points the squad at: a building, or the spot itself. */
  #targetAt(point: GroundPoint) {
    const { session, data, island } = this.#host;
    const structure = structureAt(session.sim.world, data, island.id, point, {
      viewer: session.localPlayer,
      standingOnly: true,
      reach: TARGET_REACH,
    });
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
      const target = far ? this.#targetAt(aim.current).target : null;
      if (this.#send(this.#landCommand(unitType, aim.start, target))) landed = 1;
    }
    // That was the last squad of its kind.
    if (landed > 0 && before - landed <= 0) this.#armed = null;
  }

  // -------------------------------------------------------------------------
  // Powers
  // -------------------------------------------------------------------------

  #powerDef(slot: 0 | 1 | 2): AbilityDef | undefined {
    const paragon = localPlayerOf(this.#host)?.paragon;
    if (paragon == null) return undefined;
    return this.#host.data.paragon(paragon.type)?.powers[slot];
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
    const def = this.#powerDef(slot);
    if (def === undefined) return;
    const { session, data, island } = this.#host;
    let target: number | null = null;
    if (def.targeting === 'structure') {
      target =
        structureAt(session.sim.world, data, island.id, aim.start, {
          viewer: session.localPlayer,
          standingOnly: true,
          reach: TARGET_REACH,
        })?.id ?? null;
    } else if (def.targeting === 'unit') {
      target = unitAt(session.sim.world, data, island.id, aim.start, TARGET_REACH)?.id ?? null;
    }
    const aimed = def.targeting === 'point' || def.targeting === 'direction';
    const sent = this.#send({
      type: 'useParagonPower',
      slot,
      at: aimed ? toVec2(aim.start) : null,
      target,
    });
    if (sent) this.#armed = null;
  }

  // -------------------------------------------------------------------------
  // The Paragon
  // -------------------------------------------------------------------------

  #paragonUnit(): UnitView | null {
    const world = this.#host.session.sim.world;
    const id = localPlayerOf(this.#host)?.paragon?.unit ?? null;
    if (id === null) return null;
    const unit = world.units.find((entry) => entry.id === id);
    return unit?.island === this.#host.island.id ? unit : null;
  }

  #orderParagon(info: PointerInfo): void {
    if (info.ground === null || this.#paragonUnit() === null) return;
    const { session, data, island } = this.#host;
    const world = session.sim.world;
    const team = world.players[session.localPlayer]?.team;
    const isRival = (owner: number): boolean => world.players[owner]?.team !== team;

    let order: ParagonOrder | null = null;
    const unit = unitAt(world, data, island.id, info.ground, TARGET_REACH);
    if (unit !== null && isRival(unit.owner)) order = { kind: 'attack', target: unit.id };
    if (order === null) {
      const structure = structureAt(world, data, island.id, info.ground, {
        viewer: session.localPlayer,
        standingOnly: true,
        reach: 0,
      });
      if (structure !== null && isRival(structure.owner)) {
        order = { kind: 'attack', target: structure.id };
      }
    }
    order ??= { kind: 'move', to: toVec2(clampToIsland(shapeOf(island), info.ground)) };
    this.#send({ type: 'orderParagon', order });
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
