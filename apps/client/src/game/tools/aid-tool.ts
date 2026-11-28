/**
 * The controls on a partner's stronghold while it is raided: the player's own
 * Warden powers, aimed at the partner's buildings and at the raiders there.
 *
 * Nothing else can be done on an island that is not the player's own, so this
 * tool is small: pick a power, then click a building or a spot. The powers
 * cost the player's own Aether and wake on the player's own time.
 */
import type { WardenPowerDef } from '@shattersky/data';
import { footprintOf, toVec2 } from '../ground.ts';
import { NO_OVERLAY, type HighlightMark, type OverlayState, type RingMark } from '../overlay.ts';
import type { GroundPoint } from '../stage.ts';
import { localPlayerOf, type PointerInfo, type Tool, type ToolHost } from './tool.ts';
import {
  raidOn,
  wardable,
  wardenAim,
  wardenCommand,
  wardenProbe,
  wardenRefusal,
} from './warden.ts';

/** Said when a power is asked for after the raid on the partner has ended. */
export const PARTNER_AT_PEACE = "The raid on your partner's stronghold is over.";

export class AidTool implements Tool {
  readonly #host: ToolHost;
  /** The Warden power in hand, waiting to be aimed. */
  #power: string | null = null;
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

  /**
   * Takes a Warden power in hand, to be aimed with the next click, or puts it
   * back if it is already there. Says why when it is not ready or not paid
   * for. Returns true when the power in hand changed.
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
    const world = session.sim.world;
    const probe = wardenProbe(world, def, island.id);
    const reason = probe === null ? 'unknownTarget' : session.check(probe);
    if (reason !== null) {
      this.#host.say(wardenRefusal(world, data, player, def, reason, true));
      return false;
    }
    this.#power = id;
    this.#host.changed();
    return true;
  }

  wantsPress(): boolean {
    return this.power !== null;
  }

  hover(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  leave(): void {
    this.#hover = null;
  }

  press(info: PointerInfo): void {
    // A power is used where the button comes up, so the press itself does nothing.
    this.#hover = info.ground;
  }

  drag(info: PointerInfo): void {
    this.#hover = info.ground;
  }

  release(info: PointerInfo): void {
    this.#hover = info.ground;
    const power = this.power;
    if (power !== null && info.ground !== null) this.#use(power, info.ground);
    this.#host.changed();
  }

  click(): void {
    // With no power in hand a click on a partner's island does nothing.
  }

  secondary(): void {
    this.cancel();
  }

  cancel(): boolean {
    if (this.#power === null) return false;
    this.#power = null;
    this.#host.changed();
    return true;
  }

  abandon(): void {
    // A press holds nothing here: there is no stroke or carry to drop.
  }

  act(action: string): boolean {
    const warden = /^wardenPower([1-9])$/.exec(action);
    if (warden === null) return false;
    const def = this.#host.data.data.wardenPowers[Number(warden[1]) - 1];
    if (def === undefined) return false;
    this.armPower(def.id);
    return true;
  }

  /** The marks while a power is aimed: the building it would fall on, or the circle it would fill. */
  overlay(): OverlayState {
    const id = this.power;
    const { session, data, island } = this.#host;
    const def = id === null ? undefined : data.data.wardenPowers.find((entry) => entry.id === id);
    if (def === undefined || this.#hover === null) return { ...NO_OVERLAY, showGrid: false };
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

  /** Uses the power in hand where the player clicked. It stays in hand when the click missed. */
  #use(id: string, point: GroundPoint): void {
    const { session, data, island } = this.#host;
    const def: WardenPowerDef | undefined = data.data.wardenPowers.find((entry) => entry.id === id);
    const player = localPlayerOf(this.#host);
    if (def === undefined || player === undefined) return;
    const world = session.sim.world;
    const target = wardenAim(world, data, def, island.id, session.localPlayer, point);
    const reason =
      target === null ? 'unknownTarget' : session.check(wardenCommand(def, island.id, target));
    if (target === null || reason !== null) {
      this.#host.say(wardenRefusal(world, data, player, def, reason ?? 'unknownTarget', true));
      // Out of Aether or still waking: there is nothing left to aim.
      if (reason !== 'unknownTarget') this.#power = null;
      return;
    }
    session.send(wardenCommand(def, island.id, target));
    this.#power = null;
  }
}
