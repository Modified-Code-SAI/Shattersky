import { BufferAttribute } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TROOP_LOOKS, buildStandInRig, rigMake, type Rig, type TroopLook } from './rig.ts';

const look = (id: string, height: number): TroopLook => {
  const own = TROOP_LOOKS[id];
  if (own === undefined) throw new Error(`no look for ${id}`);
  return { ...own, height };
};

describe('the make of a troop, which decides whether troops share programs', () => {
  it('is the same for troops that differ only in height, build and weapon', () => {
    const kindling = buildStandInRig(look('kindling', 1.1));
    const cragback = buildStandInRig(look('cragback', 1.6));
    expect(rigMake(cragback)).toBe(rigMake(kindling));
  });

  it('differs when more bones pull on each point', () => {
    const one = buildStandInRig(look('glintshot', 1));
    const two: Rig = { ...one, influences: 2 };
    expect(rigMake(two)).not.toBe(rigMake(one));
  });

  it('differs when the shape carries another part', () => {
    const plain = buildStandInRig(look('glintshot', 1));
    const geometry = plain.geometry.clone();
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
    expect(rigMake({ ...plain, geometry })).not.toBe(rigMake(plain));
  });
});
