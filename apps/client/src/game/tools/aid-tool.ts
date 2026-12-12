/**
 * The controls on a partner's stronghold: visiting at peace, or actively
 * helping defend during a raid with Warden powers, your Champion (Paragon)
 * with full steering & powers, and up to 35% of your army as reinforcement
 * squads — with one-click recall anytime.
 */
import type { WardenPowerDef } from '@shattersky/data';
import type { Command } from '@shattersky/protocol';
import { footprintOf, toVec2 } from '../ground.ts';
import {
  NO_OVERLAY,
  type HighlightMark,
  type LandingMark,
  type OverlayState,
  type RingMark,
} from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import {
  checkParagonPowerReady,
  paragonNameOf,
  paragonOrderAt,
  paragonPowerCommand,
  paragonPowerOf,
  paragonUnitOf,
  powerRings,
  type PowerSlot,
} from './paragon.ts';
import {
  localPlayerOf,
  rejectionText,
  type PointerInfo,
  type Tool,
  type ToolHost,
} from './tool.ts';
import {
  checkWardenPowerArm,
  executeWardenPower,
  raidOn,
  wardable,
  wardenCommand,
} from './warden.ts';

/** Said when a power or reinforcement is asked for after the raid on the partner has ended. */
export const PARTNER_AT_PEACE = "The raid on your partner's stronghold is over.";

export class AidTool implements Tool {
  readonly #host: ToolHost;
  /** The Warden power in hand, waiting to be aimed. */
  #power: string | null = null;
  /** True when placing our Paragon onto the partner's island. */
  #armParagon = false;
  /** Ready squad type in hand to reinforce the partner's defense. */
  #squad: string | null = null;
  /** Paragon active power slot in hand while our Paragon is on the partner's island. */
  #heroPower: PowerSlot | null = null;
  #hover: GroundPoint | null = null;

  constructor(host: ToolHost) {
    this.#host = host;
  }

  /** Nothing is ever placed on a partner's island. */
  readonly placing = false;

  /** True while the island on screen is raided: scouted, or under assault. */
  get defending(): boolean {
    return raidOn(this.#host.session.sim.world, this.#host.island.id) !== undefined;
  }

  /** The Warden power in hand. Null when there is none, and whenever no raid is on. */
  get power(): string | null {
    return this.#power !== null && this.defending ? this.#power : null;
  }

  /** True when the player is aiming to deploy their Champion onto the partner's island. */
  get paragonArmed(): boolean {
    return this.#armParagon && this.defending;
  }

  /** The reinforcement squad type armed for drop on the partner's island. */
  get squadArmed(): string | null {
    return this.#squad !== null && this.defending ? this.#squad : null;
  }

  /** The Paragon power slot armed while our Paragon defends the partner's island. */
  get heroPower(): PowerSlot | null {
    return this.#heroPower !== null && this.defending ? this.#heroPower : null;
  }

  /**
   * Takes a Warden power in hand, to be aimed with the next click, or puts it
   * back if it is already there.
   */
  armPower(id: string): boolean {
    const { session, data, island } = this.#host;
    const def = data.data.wardenPowers.find((entry) => entry.id === id);
    const player = localPlayerOf(this.#host);
    if (def === undefined || player === undefined) return false;
    if (!this.defending) {
      this.#host.say(PARTNER_AT_PEACE);
      return false;
    }
    if (this.#power === id) {
      this.#power = null;
      this.#host.changed();
      return true;
    }
    if (
      !checkWardenPowerArm(
        session.sim.world,
        data,
        player,
        def,
        island.id,
        (cmd) => session.check(cmd),
        (line) => this.#host.say(line),
        true,
      )
    ) {
      return false;
    }
    this.#clearHand();
    this.#power = id;
    this.#host.changed();
    return true;
  }

  /** Arms or unarms deploying the local player's Champion onto the partner's island. */
  armParagon(): boolean {
    if (!this.defending) {
      this.#host.say(PARTNER_AT_PEACE);
      return false;
    }
    if (this.#armParagon) {
      this.#armParagon = false;
      this.#host.changed();
      return true;
    }
    const { session, island } = this.#host;
    const probe: Command = {
      type: 'aidParagon',
      island: island.id,
      at: island.centre,
    };
    const reason = session.check(probe);
    if (reason !== null && reason !== 'tileOccupied') {
      this.#host.say(rejectionText(reason));
      return false;
    }
    this.#clearHand();
    this.#armParagon = true;
    this.#host.changed();
    return true;
  }

  /** Arms or unarms dropping a reinforcement squad onto the partner's island. */
  armSquad(unitType: string): boolean {
    if (!this.defending) {
      this.#host.say(PARTNER_AT_PEACE);
      return false;
    }
    if (this.#squad === unitType) {
      this.#squad = null;
      this.#host.changed();
      return true;
    }
    const { session, island } = this.#host;
    const probe: Command = {
      type: 'reinforceAlly',
      island: island.id,
      unitType,
      at: island.centre,
    };
    const reason = session.check(probe);
    if (reason !== null && reason !== 'tileOccupied') {
      this.#host.say(rejectionText(reason));
      return false;
    }
    this.#clearHand();
    this.#squad = unitType;
    this.#host.changed();
    return true;
  }

  /** Arms or casts one of the Champion's powers while it is defending the partner's island. */
  pickHeroPower(slot: PowerSlot): boolean {
    const def = paragonPowerOf(this.#host, slot);
    if (def === undefined || !this.defending) return false;
    if (this.#heroPower === slot) {
      this.#heroPower = null;
      this.#host.changed();
      return true;
    }
    const unit = paragonUnitOf(this.#host);
    if (unit === null) {
      const name = paragonNameOf(this.#host);
      this.#host.say(`${name} is not on your partner's island yet.`);
      return false;
    }
    if (def.targeting === 'none') {
      const cmd: Command = { type: 'useParagonPower', slot, at: null, target: null };
      const reason = this.#host.session.check(cmd);
      if (reason !== null) this.#host.say(rejectionText(reason));
      else this.#host.session.send(cmd);
    } else {
      const reason = checkParagonPowerReady(this.#host, slot, unit.pos);
      if (reason !== null) {
        this.#host.say(rejectionText(reason));
        return false;
      }
      this.#clearHand();
      this.#heroPower = slot;
    }
    this.#host.changed();
    return true;
  }

  /** Recalls the local player's aiding Champion and reinforcement squads back home. */
  recallAid(): boolean {
    const cmd: Command = { type: 'recallAid' };
    const reason = this.#host.session.check(cmd);
    if (reason !== null) {
      this.#host.say(rejectionText(reason));
      return false;
    }
    this.#clearHand();
    this.#host.session.send(cmd);
    this.#host.changed();
    return true;
  }

  wantsPress(): boolean {
    return (
      this.power !== null ||
      this.paragonArmed ||
      this.squadArmed !== null ||
      this.heroPower !== null
    );
  }

  hover(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  leave(): void {
    this.#hover = null;
  }

  press(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  drag(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  release(info: PointerInfo): void {
    this.#hover = info.ground;
    if (info.ground === null) {
      this.#host.changed();
      return;
    }
    const power = this.power;
    if (power !== null) {
      this.#use(power, info.ground);
      this.#host.changed();
      return;
    }
    const heroPower = this.heroPower;
    if (heroPower !== null) {
      const command = paragonPowerCommand(this.#host, heroPower, info.ground);
      if (command !== null) {
        const reason = this.#host.session.check(command);
        if (reason !== null) this.#host.say(rejectionText(reason));
        else {
          this.#host.session.send(command);
          this.#heroPower = null;
        }
      }
      this.#host.changed();
      return;
    }
    if (this.paragonArmed) {
      const cmd: Command = {
        type: 'aidParagon',
        island: this.#host.island.id,
        at: toVec2(info.ground),
      };
      const reason = this.#host.session.check(cmd);
      if (reason !== null) {
        this.#host.say(rejectionText(reason));
      } else {
        this.#host.session.send(cmd);
        this.#armParagon = false;
      }
      this.#host.changed();
      return;
    }
    const squad = this.squadArmed;
    if (squad !== null) {
      const cmd: Command = {
        type: 'reinforceAlly',
        island: this.#host.island.id,
        unitType: squad,
        at: toVec2(info.ground),
      };
      const reason = this.#host.session.check(cmd);
      if (reason !== null) {
        this.#host.say(rejectionText(reason));
      } else {
        this.#host.session.send(cmd);
        // Keep armed if another squad of this type is still ready and under cap.
        const again = this.#host.session.check(cmd);
        if (again === 'noSquadReady' || again === 'allyDefenseLimit') {
          this.#squad = null;
        }
      }
      this.#host.changed();
    }
  }

  click(): void {
    // With nothing armed a plain click on a partner's island does nothing.
  }

  secondary(info?: PointerInfo): void {
    if (this.cancel()) return;
    // Right-click steers our Champion while it is defending our partner's island.
    if (!this.defending || info?.ground == null) return;
    const command = paragonOrderAt(this.#host, info.ground);
    if (command !== null) {
      const reason = this.#host.session.check(command);
      if (reason === null) this.#host.session.send(command);
    }
  }

  cancel(): boolean {
    const had =
      this.#power !== null || this.#armParagon || this.#squad !== null || this.#heroPower !== null;
    if (!had) return false;
    this.#clearHand();
    this.#host.changed();
    return true;
  }

  abandon(): void {
    // Nothing dragged here.
  }

  act(action: string): boolean {
    const warden = /^wardenPower([1-9])$/.exec(action);
    if (warden !== null) {
      const def = this.#host.data.data.wardenPowers[Number(warden[1]) - 1];
      if (def === undefined) return false;
      this.armPower(def.id);
      return true;
    }
    const hero = /^paragonPower([1-3])$/.exec(action);
    if (hero !== null) return this.pickHeroPower((Number(hero[1]) - 1) as PowerSlot);
    return false;
  }

  /** Overlay marks for armed Warden powers, Champion drop, reinforcement squads, or Paragon powers. */
  overlay(): OverlayState {
    const { session, data, island } = this.#host;
    if (this.#hover === null) return { ...NO_OVERLAY, showGrid: false };

    const heroPower = this.heroPower;
    if (heroPower !== null) {
      return {
        ...NO_OVERLAY,
        rings: powerRings(this.#host, heroPower, this.#hover),
        showGrid: false,
      };
    }

    if (this.paragonArmed) {
      const cmd: Command = { type: 'aidParagon', island: island.id, at: toVec2(this.#hover) };
      const landings: LandingMark[] = [
        { x: this.#hover.x, z: this.#hover.z, valid: session.check(cmd) === null },
      ];
      return { ...NO_OVERLAY, landings, showGrid: false };
    }

    const squad = this.squadArmed;
    if (squad !== null) {
      const cmd: Command = {
        type: 'reinforceAlly',
        island: island.id,
        unitType: squad,
        at: toVec2(this.#hover),
      };
      const landings: LandingMark[] = [
        { x: this.#hover.x, z: this.#hover.z, valid: session.check(cmd) === null },
      ];
      return { ...NO_OVERLAY, landings, showGrid: false };
    }

    const id = this.power;
    const def = id === null ? undefined : data.data.wardenPowers.find((entry) => entry.id === id);
    if (def === undefined) return { ...NO_OVERLAY, showGrid: false };
    const highlights: HighlightMark[] = [];
    const rings: RingMark[] = [];
    if (def.targeting === 'structure') {
      const world = session.sim.world;
      const under = wardable(world, data, island.id, session.localPlayer, this.#hover);
      const shape = under === null ? undefined : data.structure(under.type);
      if (under !== null) {
        highlights.push({
          structure: under.id,
          tile: under.tile,
          size: shape === undefined ? { w: 1, h: 1 } : footprintOf(shape, under.facing),
          tone: 'target',
        });
      }
    } else {
      const command = wardenCommand(def, island.id, { at: toVec2(this.#hover) });
      rings.push({
        x: this.#hover.x,
        z: this.#hover.z,
        radius: (def.radiusMilli ?? 0) / 1000,
        tone: session.check(command) === null ? 'cast' : 'blocked',
      });
    }
    return { ...NO_OVERLAY, highlights, rings, showGrid: false };
  }

  #clearHand(): void {
    this.#power = null;
    this.#armParagon = false;
    this.#squad = null;
    this.#heroPower = null;
  }

  /** Uses the power in hand where the player clicked. It stays in hand when the click missed. */
  #use(id: string, point: GroundPoint): void {
    const { session, data, island } = this.#host;
    const def: WardenPowerDef | undefined = data.data.wardenPowers.find((entry) => entry.id === id);
    const player = localPlayerOf(this.#host);
    if (def === undefined || player === undefined) return;
    const outcome = executeWardenPower(
      session.sim.world,
      data,
      player,
      def,
      island.id,
      session.localPlayer,
      point,
      (cmd) => session.check(cmd),
      (cmd) => session.send(cmd),
      (line) => this.#host.say(line),
      true,
    );
    if (outcome !== 'keep') this.#power = null;
  }
}
