import { createDemoSetup, createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { toFloat } from '../coords.ts';
import { CORNER_COMPANY, createParadeShow } from './parade-show.ts';

const BEARING = Math.PI / 2;

function company() {
  const world = createSim(createDemoSetup(1)).world;
  const island = world.islands[1];
  if (island === undefined) throw new Error('The demo has no second island.');
  const show = createParadeShow(world, island.id, BEARING, {}, CORNER_COMPANY);
  if (show === null) throw new Error('The show did not find the island.');
  const centre = { x: toFloat(island.centre.x), z: toFloat(island.centre.y) };
  const added = (tick: number) =>
    show
      .view(world, tick)
      .units.slice(world.units.length)
      .map((unit) => ({
        type: unit.type,
        kind: unit.kind,
        state: unit.state,
        // Measured from the island's middle: `out` along the bearing, `along` across it.
        out: toFloat(unit.pos.y) - centre.z,
        along: toFloat(unit.pos.x) - centre.x,
      }));
  return { show, added };
}

describe('the reference corner’s company', () => {
  it('is the three first troops in their squads, and the Paragon', () => {
    const units = company().added(0);
    const count = (type: string): number => units.filter((unit) => unit.type === type).length;
    expect(units).toHaveLength(CORNER_COMPANY.cast.length);
    expect(count('kindling')).toBe(5);
    expect(count('glintshot')).toBe(3);
    expect(count('cragback')).toBe(1);
    expect(units.filter((unit) => unit.kind === 'paragon')).toHaveLength(1);
  });

  it('stands with its front rank on the line and the rest of a big squad behind it', () => {
    const units = company().added(0);
    const kindling = units.filter((unit) => unit.type === 'kindling');
    const front = kindling.filter((unit) => Math.abs(unit.out - CORNER_COMPANY.radius) < 0.01);
    expect(front).toHaveLength(3);
    for (const unit of kindling) expect(unit.out).toBeLessThanOrEqual(CORNER_COMPANY.radius + 0.01);
    for (const unit of units.filter((one) => one.type !== 'kindling')) {
      expect(unit.out).toBeCloseTo(CORNER_COMPANY.radius, 2);
    }
  });

  it('leaves room between any two of them', () => {
    const units = company().added(0);
    for (const [i, a] of units.entries()) {
      for (const b of units.slice(i + 1)) {
        expect(Math.hypot(a.out - b.out, a.along - b.along)).toBeGreaterThan(0.75);
      }
    }
  });

  it('walks out together, strikes, and is home again when the round ends', () => {
    const { show, added } = company();
    const home = added(0);
    expect(home.every((unit) => unit.state === 'idle')).toBe(true);
    const away = added(150);
    expect(away.every((unit) => unit.state === 'attacking')).toBe(true);
    for (const [i, unit] of away.entries()) {
      expect(unit.out).toBeGreaterThan((home[i]?.out ?? 0) + 1);
      expect(unit.along).toBeCloseTo(home[i]?.along ?? 0, 2);
    }
    const blows = Array.from({ length: 320 }, (_, tick) => show.events(tick)).flat();
    expect(new Set(blows.map((blow) => (blow.type === 'unitAttacked' ? blow.unit : -1))).size).toBe(
      CORNER_COMPANY.cast.length,
    );
    expect(added(319).every((unit) => unit.state === 'idle')).toBe(true);
  });
});
