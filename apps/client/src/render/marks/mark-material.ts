/**
 * The programs that draw the controls' marks on the ground: soft lines of
 * light that lie on the grass.
 *
 * Each mark is a flat square laid on the ground and stretched to fit. For
 * each point of it, the graphics card works out how far the point is from the
 * mark's line, in tiles, and lights it by that distance: a crisp core, a soft
 * glow round it, and a faint wash on the side the mark encloses. The line is
 * kept at least about a pixel and a half wide, so a mark seen from high up
 * stays smooth and does not flicker.
 *
 * Every number a mark needs is handed over as a uniform, never written into
 * the program, so that all the marks of one shape share one program on the
 * graphics card (see entities/crowd.ts on why that matters).
 */
import {
  abs,
  atan,
  exp,
  float,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  positionGeometry,
  positionViewDirection,
  normalView,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  dot,
} from 'three/tsl';
import {
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicNodeMaterial,
  Vector2,
  Vector4,
  type Node,
  type UniformNode,
} from 'three/webgpu';

type FloatNode = Node<'float'>;
type Vec2Node = Node<'vec2'>;

/** The shapes a mark can take. */
export type MarkShape = 'ring' | 'frame' | 'wedge' | 'arrow';

/** One mark's program and the numbers that set it. */
export interface MarkMaterial {
  readonly material: MeshBasicNodeMaterial;
  readonly colour: UniformNode<'color', Color>;
  /** How strongly it shows, 0 to 1. */
  readonly alpha: UniformNode<'float', number>;
  /** Half the size of the square it is drawn on, in tiles, across and along. */
  readonly half: UniformNode<'vec2', Vector2>;
  /** The shape's own measures. What each number means is set out with each shape. */
  readonly shape: UniformNode<'vec4', Vector4>;
  /** How it is painted. What each number means is set out with each shape. */
  readonly look: UniformNode<'vec4', Vector4>;
}

/**
 * How much of a line a point is in: 1 on the line, 0 off it, smooth at its
 * edges. `d` is how far the point is from the middle of the line, and
 * `width` how wide the line is, both in tiles. A line thinner than about a
 * pixel and a half is drawn that wide, but fainter, so it neither vanishes nor
 * shimmers.
 */
function stroke(d: FloatNode, width: FloatNode): FloatNode {
  const pixel = max(fwidth(d), float(0.0005));
  const wanted = width.mul(0.5);
  const drawn = max(wanted, pixel.mul(0.75));
  const inside = smoothstep(drawn.sub(pixel), drawn.add(pixel), abs(d)).oneMinus();
  return inside.mul(wanted.div(drawn).clamp(0.35, 1));
}

/** A soft glow round a line, fading over `reach` tiles from its edge. */
function halo(d: FloatNode, width: FloatNode, reach: FloatNode): FloatNode {
  return exp(
    max(abs(d).sub(width.mul(0.5)), 0)
      .div(reach)
      .negate(),
  );
}

/** Dashes round a centre: 1 on a dash, 0 between. `count` dashes go once round, turning at `spin`. */
function dashes(p: Vec2Node, count: FloatNode, spin: FloatNode): FloatNode {
  const round = atan(p.y, p.x)
    .div(Math.PI * 2)
    .add(0.5);
  const along = fract(round.mul(count).add(spin));
  const pixel = max(fwidth(along), float(0.001));
  return smoothstep(float(0.22).sub(pixel), float(0.22).add(pixel), abs(along.sub(0.5)));
}

/**
 * Makes the program for one mark. `time` is shared by every mark and counts
 * seconds, for whatever moves.
 */
export function markMaterial(kind: MarkShape, time: UniformNode<'float', number>): MarkMaterial {
  const colour = uniform(new Color(1, 1, 1));
  const alpha = uniform(1);
  const half = uniform(new Vector2(1, 1));
  const shape = uniform(new Vector4());
  const look = uniform(new Vector4());

  // Where this point is on the mark, in tiles from its middle. The square lies
  // flat, so its own x runs across and its own z along.
  const flat = varying(positionGeometry);
  const p: Vec2Node = vec2(flat.x, flat.z).mul(half.mul(2));

  let amount: FloatNode;
  let bright: FloatNode;
  switch (kind) {
    case 'ring': {
      // shape: radius, line width, radius of an inner ring of dashes (0 for none), how many dashes.
      // look: wash inside, glow, how fast the dashes turn, how strongly it pulses.
      const d = length(p).sub(shape.x);
      const line = stroke(d, shape.y);
      const glow = halo(d, shape.y, max(shape.y.mul(2.5), 0.12)).mul(look.y);
      const inner = length(p).sub(shape.x.mul(shape.z));
      const dashed = stroke(inner, shape.y.mul(0.55))
        .mul(dashes(p, shape.w, time.mul(look.z)))
        .mul(shape.z.greaterThan(0).select(float(0.75), float(0)));
      // A faint wash inside, strongest just inside the line.
      const inside = smoothstep(0, 0.02, d.negate());
      const wash = inside
        .mul(mix(float(0.35), float(1), length(p).div(max(shape.x, 0.01))))
        .mul(look.x);
      const pulse = sin(time.mul(4)).mul(look.w).add(1);
      amount = max(max(line, dashed), max(glow, wash)).mul(pulse);
      bright = line.mul(0.6).add(1);
      break;
    }
    case 'frame': {
      // A line all round a rectangle, a set distance out from its edges, with round corners.
      // shape: half the rectangle across and along, how far out the line is, line width.
      // look: wash inside, how bright its corners are, dashes all round (0 for none), glow.
      const q = abs(p).sub(vec2(shape.x, shape.y));
      const fromBox = length(max(q, vec2(0, 0))).add(min(max(q.x, q.y), 0));
      const d = fromBox.sub(shape.z);
      const line = stroke(d, shape.w);
      const glow = halo(d, shape.w, float(0.22)).mul(look.w);
      // The corners are picked out a little brighter, like brackets.
      const reach = float(0.55);
      const corners = smoothstep(shape.x.sub(reach), shape.x.sub(reach).add(0.06), abs(p.x)).mul(
        smoothstep(shape.y.sub(reach), shape.y.sub(reach).add(0.06), abs(p.y)),
      );
      const dashed = look.z.greaterThan(0).select(dashes(p, look.z, time.mul(0.05)), float(1));
      // The wash inside deepens toward the line, so the area reads as a whole.
      const inside = smoothstep(0, 0.03, d.negate());
      const wash = inside.mul(exp(d.div(1.4)).mul(0.7).add(0.3)).mul(look.x);
      amount = max(line.mul(dashed).mul(mix(float(0.7), float(1), corners)), max(glow, wash));
      bright = line.mul(corners.mul(look.y).add(0.4)).add(1);
      break;
    }
    case 'wedge': {
      // A wedge from a point, widening along x. shape: length, half its width at the far end, line width.
      // look: wash inside, how strongly gusts run out along it, glow.
      const slope = shape.y.div(max(shape.x, 0.01));
      const across = abs(p.y).sub(p.x.mul(slope)).div(slope.mul(slope).add(1).sqrt());
      const d = max(max(across, p.x.sub(shape.x)), p.x.negate());
      const line = stroke(d, shape.z);
      const glow = halo(d, shape.z, float(0.2)).mul(look.z);
      const inside = smoothstep(0, 0.03, d.negate());
      const share = p.x.div(max(shape.x, 0.01)).clamp(0, 1);
      // Bands of wind travel out from the point and fade as they go.
      const gust = pow(
        max(
          sin(p.x.mul(1.6).sub(time.mul(3.2)))
            .mul(0.5)
            .add(0.5),
          1e-5,
        ),
        float(6),
      )
        .mul(look.y)
        .mul(share.oneMinus().mul(0.7).add(0.3));
      const wash = inside.mul(share.mul(-0.55).add(1).mul(look.x).add(gust));
      amount = max(line, max(glow, wash));
      bright = line.mul(0.4).add(1);
      break;
    }
    case 'arrow': {
      // An arrow along x, from -length/2 to +length/2.
      // shape: length, half the shaft's width, the head's length, how fast chevrons run along it (0 for none).
      // look: how much of the start fades in, glow, the head's half width, wash in the shaft.
      const along = p.x.add(shape.x.mul(0.5));
      const neck = shape.x.sub(shape.z);
      // The shaft: a band, rounded at its back.
      const shaft = max(abs(p.y).sub(shape.y), max(along.sub(neck), along.negate()));
      // The head: a triangle from the neck to the tip.
      const slope = look.z.div(max(shape.z, 0.01));
      const side = abs(p.y).sub(shape.x.sub(along).mul(slope)).div(slope.mul(slope).add(1).sqrt());
      const head = max(side, neck.sub(along));
      const d = min(shaft, head);
      const pixel = max(fwidth(d), float(0.0005));
      const solid = smoothstep(pixel.negate(), pixel, d).oneMinus();
      // Chevrons run along the shaft toward the tip.
      const chevron = fract(along.sub(abs(p.y).mul(1.3)).mul(1.4).sub(time.mul(shape.w)));
      const flow = shape.w
        .greaterThan(0)
        .select(
          smoothstep(0.0, 0.12, chevron).mul(smoothstep(0.4, 0.55, chevron).oneMinus()),
          float(1),
        );
      const inShaft = smoothstep(pixel.negate(), pixel, shaft).oneMinus();
      const body = solid.mul(mix(float(1), flow.mul(0.75).add(look.w), inShaft));
      const glow = halo(d, float(0), float(0.18)).mul(look.y);
      const start = smoothstep(0, max(look.x, 0.001), along);
      amount = max(body, glow).mul(start);
      bright = body.mul(0.5).add(1);
      break;
    }
  }

  const material = new MeshBasicNodeMaterial();
  material.colorNode = colour.rgb.mul(bright);
  material.opacityNode = amount.mul(alpha).clamp(0, 1);
  material.transparent = true;
  material.depthWrite = false;
  material.side = DoubleSide;
  // Light on the ground: the haze does not dim it, as it does not the glows.
  material.fog = false;
  return { material, colour, alpha, half, shape, look };
}

/** A building in the player's hand, drawn as a pale see-through likeness of itself. */
export interface GhostMaterial {
  readonly material: MeshBasicNodeMaterial;
  readonly colour: UniformNode<'color', Color>;
}

/**
 * The likeness is clearest at its outline, as light caught at its edges, and
 * a thin bright band climbs it again and again, so it reads as not yet built.
 * It brightens toward its foot, where it meets its plot.
 */
export function ghostMaterial(time: UniformNode<'float', number>): GhostMaterial {
  const colour = uniform(new Color(1, 1, 1));
  const facing = abs(dot(normalView, positionViewDirection));
  const outline = pow(max(facing.oneMinus(), 1e-5), float(2.2));
  const height: FloatNode = positionWorld.y;
  const climb = fract(height.mul(0.55).sub(time.mul(0.45)));
  const band = smoothstep(0.86, 0.97, climb)
    .mul(smoothstep(0.97, 1, climb).oneMinus())
    .mul(0.45);
  const foot = smoothstep(0, 0.7, height).oneMinus().mul(0.25);
  const material = new MeshBasicNodeMaterial();
  material.colorNode = colour.rgb.mul(outline.mul(0.7).add(band).add(0.85));
  material.opacityNode = outline.mul(0.55).add(band).add(foot).add(0.2).clamp(0, 0.95);
  material.transparent = true;
  // Its own far side is hidden, so it reads as one shape, not a tangle of lines.
  material.depthWrite = true;
  material.side = FrontSide;
  material.fog = false;
  return { material, colour };
}
