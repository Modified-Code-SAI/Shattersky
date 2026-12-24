/**
 * The Aegis: the dome of light over a stronghold that cannot be raided.
 *
 * After a raid the simulation shields the stronghold for a while. The dome is
 * how a player sees that in the world: it rises from the island's rim to its
 * crown, drifts faintly while it holds, beats slowly in its last seconds as a
 * warning, and thins away when it ends.
 *
 * It is meant to be looked through, so it is clear where it faces the camera
 * and shows only at its edge and at its foot.
 */
import {
  abs,
  dot,
  float,
  fract,
  max,
  mix,
  normalView,
  positionViewDirection,
  pow,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  SphereGeometry,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { WorldView } from '@shattersky/protocol';
import { LAYER_FINE } from '../layers.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import { SHOULDER_REACH } from '../terrain/island-shape.ts';

type FloatNode = Node<'float'>;
type Vec4Node = Node<'vec4'>;

/** Simulation steps in a second. */
const TICKS_A_SECOND = 20;
/** Seconds the dome takes to rise from the rim to its crown. */
export const AEGIS_RISE_SECONDS = 1.4;
/** Seconds it takes to thin away once the shield has ended. */
export const AEGIS_FADE_SECONDS = 1.6;
/** In its last seconds the dome beats, so that its owner sees the end coming. */
export const AEGIS_WARNING_SECONDS = 10;
/** How far past the island's wooded shoulder the dome stands, and how tall it is for its width. */
const BEYOND_SHOULDER = 1.5;
const HEIGHT_SHARE = 0.56;
/** The dome's own gold, which some of its owner's colour is mixed into. */
const GOLD = 0xffe6a0;
const OWNERS_SHARE = 0.4;

/**
 * How many seconds of shield the seat still has, or null when it has none.
 * `now` is the moment being drawn, in simulation steps.
 */
export function shieldSeconds(world: WorldView, seat: number, now = world.tick): number | null {
  const byId = world.players.find((each) => each.id === seat);
  const byIndex = world.players[seat];
  const player = byId ?? (byIndex?.id === undefined ? byIndex : undefined);
  const ends = player?.shieldEndsTick ?? null;
  if (ends === null || ends <= now) return null;
  return (ends - now) / TICKS_A_SECOND;
}

/** How the dome stands this frame: how far it has risen and how much of it shows. */
export interface AegisPose {
  /** 0 at the rim, 1 at the crown. */
  raised: number;
  /** 0 is gone, 1 is whole. */
  shown: number;
}

/**
 * Moves a dome on by `seconds`. `left` is the seconds of shield that remain,
 * or null when there is no shield. A dome that is not up at all starts again
 * from the rim the next time one is raised.
 */
export function stepAegis(pose: AegisPose, seconds: number, left: number | null): void {
  if (left !== null) {
    if (pose.shown <= 0) pose.raised = 0;
    pose.raised = Math.min(1, pose.raised + seconds / AEGIS_RISE_SECONDS);
    pose.shown = Math.min(1, pose.shown + seconds / 0.3);
  } else {
    pose.shown = Math.max(0, pose.shown - seconds / AEGIS_FADE_SECONDS);
  }
}

export class Aegis {
  readonly mesh: Mesh;

  readonly #material: MeshBasicNodeMaterial;
  readonly #colour = uniform(new Color(GOLD));
  readonly #raised = uniform(0);
  readonly #shown = uniform(0);
  readonly #time = uniform(0);
  readonly #pose: AegisPose = { raised: 0, shown: 0 };
  #seat = 0;
  /** True until the first frame after the dome was stood over an island. */
  #first = true;

  constructor(noise: Texture) {
    // The upper half of a ball: its `uv.y` runs from 0 at the foot to 1 at the crown.
    const geometry = new SphereGeometry(1, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    const material = new MeshBasicNodeMaterial();
    material.transparent = true;
    material.depthWrite = false;
    material.side = DoubleSide;
    // It is light, so the haze does not dim it.
    material.fog = false;

    const height: FloatNode = uv().y;
    const round: FloatNode = uv().x;
    // Brightest where the dome turns away from the eye: its outline against the sky.
    const facing = abs(dot(normalView, positionViewDirection));
    const edge = pow(max(facing.oneMinus(), 1e-5), float(3.2));
    // Two soft noises drifting round and upward: the slow shimmer of the film.
    const drift: Vec4Node = texture(
      noise,
      vec2(round.mul(5).add(this.#time.mul(0.011)), height.mul(1.6).sub(this.#time.mul(0.023))),
    );
    const weave: Vec4Node = texture(
      noise,
      vec2(round.mul(9).sub(this.#time.mul(0.017)), height.mul(3.1).add(this.#time.mul(0.009))),
    );
    const veil = smoothstep(0.3, 0.7, drift.r.mul(0.6).add(weave.g.mul(0.4)));
    // Delicate gilded diamond-astrolabe lattice catching light strictly along the dome's rim.
    const latticeU = abs(
      fract(round.mul(36).add(height.mul(9)).add(this.#time.mul(0.04))).sub(0.5),
    );
    const latticeV = abs(
      fract(round.mul(36).sub(height.mul(9)).sub(this.#time.mul(0.03))).sub(0.5),
    );
    const latticeLine = smoothstep(0.03, 0.09, latticeU.min(latticeV)).oneMinus();
    // A band of light where it meets the air beyond the rim (ascending smoothstep for ANGLE/WebGL2 safety).
    const foot = smoothstep(0, 0.1, height).oneMinus();
    // While it rises, only what lies below the rising edge shows, and the edge itself is bright.
    const below = step(height, this.#raised);
    const rising = smoothstep(this.#raised.sub(0.07), this.#raised, height)
      .mul(below)
      .mul(smoothstep(0.92, 1, this.#raised).oneMinus());
    // Seen straight through, as from above, the dome is clear: it must never
    // lay a haze over the stronghold it guards.
    const rimLattice = edge.mul(latticeLine).mul(0.24);
    const amount = edge
      .mul(veil.mul(0.3).add(0.26))
      .add(rimLattice)
      .add(foot.mul(0.18))
      .add(rising.mul(0.6));

    material.colorNode = mix(
      this.#colour,
      vec3(1, 0.96, 0.84),
      rising.mul(0.5).add(edge.mul(0.18)).add(rimLattice.mul(0.85)),
    );
    material.opacityNode = amount.mul(below).mul(this.#shown).clamp(0, 1);
    this.#material = material;

    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'aegis';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FINE);
    // Drawn after everything solid and after the water, so it lies over them.
    this.mesh.renderOrder = 5;
  }

  /** Stands the dome over an island, in its owner's colour. Any dome that was up is dropped. */
  place(centreX: number, centreZ: number, rimRadius: number, seat: number): void {
    const radius = rimRadius + SHOULDER_REACH + BEYOND_SHOULDER;
    this.mesh.position.set(centreX, -1.5, centreZ);
    this.mesh.scale.set(radius, radius * HEIGHT_SHARE, radius);
    this.#seat = seat;
    this.#colour.value
      .setHex(GOLD)
      .lerp(_owner.setHex(TEAM_COLOURS[seat % TEAM_COLOURS.length] ?? GOLD), OWNERS_SHARE);
    this.#pose.raised = 0;
    this.#pose.shown = 0;
    this.#first = true;
  }

  /** `now` is the moment being drawn in simulation steps, `time` the seconds the stage has run. */
  update(world: WorldView, now: number, seconds: number, time: number): void {
    const left = shieldSeconds(world, this.#seat, now);
    if (this.#first) {
      // A dome that was already up when the island came on screen is simply there.
      this.#first = false;
      if (left !== null) {
        this.#pose.raised = 1;
        this.#pose.shown = 1;
      }
    }
    stepAegis(this.#pose, seconds, left);
    const pose = this.#pose;
    this.mesh.visible = pose.shown > 0;
    if (!this.mesh.visible) return;
    const warning =
      left !== null && left < AEGIS_WARNING_SECONDS ? 0.72 + 0.28 * Math.sin(time * 4.5) : 1;
    this.#raised.value = pose.raised;
    this.#shown.value = pose.shown * warning;
    this.#time.value = time;
  }

  /**
   * Draws the dome wholly clear in the next picture, when it is not up, so
   * that the graphics card has its program ready before the first shield.
   * The next `update` hides it again.
   */
  prime(): void {
    if (this.mesh.visible) return;
    this.#shown.value = 0;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.#material.dispose();
  }
}

const _owner = new Color();
