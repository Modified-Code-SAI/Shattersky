import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromFloat, type SimEvent, type WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  CombatTextPool,
  MAX_FLOATING,
  type CombatTextContext,
  type FloatingHost,
  type FloatingNode,
} from './combat-text.ts';

const data = indexGameData(GAME_DATA);

interface FakeNode extends FloatingNode {
  readonly attrs: Record<string, string>;
  removed: boolean;
}

function createFakeHost() {
  const children: FakeNode[] = [];
  let createdCount = 0;
  const host: FloatingHost = {
    appendChild(child: FloatingNode) {
      children.push(child as FakeNode);
      return child;
    },
  };
  const createNode = (): FakeNode => {
    createdCount += 1;
    const node: FakeNode = {
      className: 'combat-float',
      textContent: '',
      hidden: true,
      style: { transform: '', opacity: '' },
      attrs: {},
      removed: false,
      setAttribute(name: string, value: string) {
        this.attrs[name] = value;
      },
      remove() {
        this.removed = true;
        const idx = children.indexOf(this);
        if (idx >= 0) children.splice(idx, 1);
      },
    };
    return node;
  };
  return { host, children, createNode, getCreatedCount: () => createdCount };
}

function baseWorld(overrides: Partial<WorldView> = {}): WorldView {
  return {
    tick: 100,
    units: [
      { id: 10, type: 'vanguard', owner: 0, island: 1, hp: 100, maxHp: 150, level: 1 },
      { id: 20, type: 'mendwing', owner: 0, island: 1, hp: 90, maxHp: 90, level: 1 },
    ],
    structures: [
      {
        id: 50,
        type: 'warHall',
        owner: 1,
        island: 1,
        tile: { tx: 10, ty: 12 },
        facing: 0,
        level: 1,
        hp: 200,
        maxHp: 400,
        state: 'active',
      },
      {
        id: 51,
        type: 'vault',
        owner: 1,
        island: 1,
        tile: { tx: 14, ty: 14 },
        facing: 0,
        level: 1,
        hp: 200,
        maxHp: 300,
        state: 'active',
      },
    ],
    raids: [{ id: 7, island: 1, attackers: [0], defender: 1, phase: 'active', sigils: [] }],
    ...overrides,
  } as unknown as WorldView;
}

function ctx(overrides: Partial<CombatTextContext> = {}): CombatTextContext {
  return {
    viewedIsland: 1,
    localPlayer: 0,
    now: 1000,
    enabled: true,
    reducedMotion: false,
    ...overrides,
  };
}

describe('CombatTextPool', () => {
  it('caps DOM allocations at MAX_FLOATING (36) and recycles oldest slots with zero extra allocations', () => {
    const fake = createFakeHost();
    const pool = new CombatTextPool(fake.host, fake.createNode);
    const world = baseWorld();

    for (let i = 0; i < MAX_FLOATING + 24; i++) {
      const event: SimEvent = {
        tick: 100 + i,
        type: 'unitDamaged',
        unit: 100 + i,
        island: 1,
        at: { x: fixedFromFloat(8 + (i % 10)), y: fixedFromFloat(10) },
        amount: 25 + i,
        hp: 50,
        source: 1,
      };
      expect(pool.onEvent(event, world, data, ctx({ now: 1000 + i * 50 }))).toBe(true);
    }

    expect(pool.poolSize).toBe(MAX_FLOATING);
    expect(pool.activeCount).toBe(MAX_FLOATING);
    expect(fake.getCreatedCount()).toBe(MAX_FLOATING);
    expect(fake.children).toHaveLength(MAX_FLOATING);
    // The earliest entries (`-25`..`-48`) were recycled by newer entries (`-49`..`-84!`).
    expect(fake.children.some((n) => n.textContent === '-25')).toBe(false);
    expect(fake.children.some((n) => n.textContent === `-${25 + MAX_FLOATING + 23}!`)).toBe(true);
    expect(fake.children.every((n) => n.attrs['aria-hidden'] === 'true')).toBe(true);

    // Clear hides every slot without removing pool nodes; dispose removes them from the host.
    pool.clear();
    expect(pool.activeCount).toBe(0);
    expect(fake.children.every((n) => n.hidden)).toBe(true);

    pool.dispose();
    expect(pool.poolSize).toBe(0);
    expect(fake.children).toHaveLength(0);
  });

  it('maps all 8 SimEvent types including unitMended HP delta and crit damage styling', () => {
    const fake = createFakeHost();
    const pool = new CombatTextPool(fake.host, fake.createNode);

    const beforeWorld = baseWorld({
      units: [
        { id: 10, type: 'vanguard', owner: 0, island: 1, hp: 100, maxHp: 150, level: 1 },
        { id: 20, type: 'mendwing', owner: 0, island: 1, hp: 90, maxHp: 90, level: 1 },
      ] as unknown as WorldView['units'],
    });
    pool.capture(beforeWorld);

    const afterWorld = baseWorld({
      units: [
        { id: 10, type: 'vanguard', owner: 0, island: 1, hp: 145, maxHp: 150, level: 1 },
        { id: 20, type: 'mendwing', owner: 0, island: 1, hp: 90, maxHp: 90, level: 1 },
      ] as unknown as WorldView['units'],
    });

    // 1. unitDamaged (crit >= 80)
    expect(
      pool.onEvent(
        {
          tick: 101,
          type: 'unitDamaged',
          unit: 10,
          island: 1,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          amount: 95,
          hp: 50,
          source: 2,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[0]?.textContent).toBe('-95!');
    expect(fake.children[0]?.className).toContain('tone-crit');

    // 2. structureDamaged
    expect(
      pool.onEvent(
        {
          tick: 102,
          type: 'structureDamaged',
          structure: 50,
          island: 1,
          amount: 42,
          hp: 158,
          source: 10,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[1]?.textContent).toBe('-42');

    // 3. unitMended (real HP delta: 145 - 100 = +45)
    expect(
      pool.onEvent(
        {
          tick: 103,
          type: 'unitMended',
          unit: 20,
          unitType: 'mendwing',
          island: 1,
          target: 10,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          units: [10],
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[2]?.textContent).toBe('+45');
    expect(fake.children[2]?.className).toContain('tone-heal');

    // Fallback when simultaneous damage masks net HP gain -> uses healer stat, never "+0".
    pool.capture(afterWorld);
    expect(
      pool.onEvent(
        {
          tick: 104,
          type: 'unitMended',
          unit: 20,
          unitType: 'mendwing',
          island: 1,
          target: 10,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          units: [10],
        },
        afterWorld,
        data,
        ctx({ now: 2500 }),
      ),
    ).toBe(true);
    expect(fake.children[3]?.textContent).toMatch(/^\+[1-9]\d*$/);

    // 4. lootTaken
    expect(
      pool.onEvent(
        {
          tick: 105,
          type: 'lootTaken',
          raid: 7,
          island: 1,
          structure: 51,
          resource: 'aether',
          amount: 60,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[4]?.textContent).toBe('+60 Aether');
    expect(fake.children[4]?.className).toContain('tone-aether');

    // 5. structureDestroyed (starheart, topple, and wall breach)
    expect(
      pool.onEvent(
        {
          tick: 106,
          type: 'structureDestroyed',
          structure: 1,
          structureType: 'starheart',
          owner: 1,
          island: 1,
          tile: { tx: 12, ty: 12 },
          toppleDirection: null,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[5]?.textContent).toBe('STARHEART!');

    expect(
      pool.onEvent(
        {
          tick: 107,
          type: 'structureDestroyed',
          structure: 2,
          structureType: 'watchspire',
          owner: 1,
          island: 1,
          tile: { tx: 14, ty: 12 },
          toppleDirection: 0,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[6]?.textContent).toBe('TOPPLING!');

    expect(
      pool.onEvent(
        {
          tick: 108,
          type: 'structureDestroyed',
          structure: 3,
          structureType: 'wall',
          owner: 1,
          island: 1,
          tile: { tx: 8, ty: 8 },
          toppleDirection: null,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[7]?.textContent).toBe('BREACHED!');

    // 6. unitKnockedBack
    expect(
      pool.onEvent(
        {
          tick: 109,
          type: 'unitKnockedBack',
          unit: 10,
          island: 1,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          direction: 0,
          speed: fixedFromFloat(4),
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[8]?.textContent).toBe('KNOCKBACK!');

    // 7. skyDropClaimed
    expect(
      pool.onEvent(
        {
          tick: 110,
          type: 'skyDropClaimed',
          drop: 4,
          player: 0,
          island: 1,
          kind: 'starshards',
          at: { x: fixedFromFloat(16), y: fixedFromFloat(16) },
          amount: 15,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[9]?.textContent).toContain('15');
    expect(fake.children[9]?.className).toContain('tone-starshards');

    // 8. paragonPowerUsed
    expect(
      pool.onEvent(
        {
          tick: 111,
          type: 'paragonPowerUsed',
          player: 0,
          paragon: 'orrinVale',
          unit: 30,
          power: 'titanform',
          slot: 2,
          island: 1,
          from: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          at: null,
        },
        afterWorld,
        data,
        ctx({ now: 2000 }),
      ),
    ).toBe(true);
    expect(fake.children[10]?.textContent).toBe('TITANFORM!');
    expect(fake.children[10]?.className).toContain('tone-power');

    pool.dispose();
  });

  it('respects combatNumbers toggle and animates calmly with compositor-only styles under reduced motion', () => {
    const fake = createFakeHost();
    const pool = new CombatTextPool(fake.host, fake.createNode);
    const world = baseWorld();

    // Disabled -> zero spawns and zero DOM nodes created.
    expect(
      pool.onEvent(
        {
          tick: 100,
          type: 'unitDamaged',
          unit: 10,
          island: 1,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          amount: 50,
          hp: 50,
          source: 1,
        },
        world,
        data,
        ctx({ enabled: false }),
      ),
    ).toBe(false);
    expect(pool.poolSize).toBe(0);

    // Enabled -> projects using translate3d + scale(1.000) under reducedMotion.
    expect(
      pool.onEvent(
        {
          tick: 101,
          type: 'unitDamaged',
          unit: 10,
          island: 1,
          at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
          amount: 90,
          hp: 10,
          source: 1,
        },
        world,
        data,
        ctx({ enabled: true, reducedMotion: true }),
      ),
    ).toBe(true);

    pool.update(0.1, 1, (x, y) => ({ x: x * 10, y: y * 10 }), true);
    const node = fake.children[0];
    expect(node?.hidden).toBe(false);
    expect(node?.style.transform).toContain('translate3d(');
    expect(node?.style.transform).toContain('scale(1.000)');

    // Expires cleanly and sets hidden = true.
    pool.update(2.0, 1, (x, y) => ({ x: x * 10, y: y * 10 }), true);
    expect(node?.hidden).toBe(true);
    expect(pool.activeCount).toBe(0);

    pool.dispose();
  });

  it('rejects NaN, Infinity, -Infinity, and non-positive amounts without spawning malformed labels', () => {
    const fake = createFakeHost();
    const pool = new CombatTextPool(fake.host, fake.createNode);
    const world = baseWorld();
    const invalidAmounts = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -25];

    for (const amount of invalidAmounts) {
      expect(
        pool.onEvent(
          {
            tick: 200,
            type: 'unitDamaged',
            unit: 10,
            island: 1,
            at: { x: fixedFromFloat(10), y: fixedFromFloat(10) },
            amount,
            hp: 50,
            source: 1,
          },
          world,
          data,
          ctx({ now: 3000 }),
        ),
      ).toBe(false);

      expect(
        pool.onEvent(
          {
            tick: 201,
            type: 'structureDamaged',
            structure: 50,
            island: 1,
            amount,
            hp: 150,
            source: 10,
          },
          world,
          data,
          ctx({ now: 3000 }),
        ),
      ).toBe(false);

      expect(
        pool.onEvent(
          {
            tick: 202,
            type: 'lootTaken',
            raid: 7,
            island: 1,
            structure: 51,
            resource: 'aether',
            amount,
          },
          world,
          data,
          ctx({ now: 3000 }),
        ),
      ).toBe(false);

      expect(
        pool.onEvent(
          {
            tick: 203,
            type: 'skyDropClaimed',
            drop: 4,
            player: 0,
            island: 1,
            kind: 'starshards',
            at: { x: fixedFromFloat(12), y: fixedFromFloat(12) },
            amount,
          },
          world,
          data,
          ctx({ now: 3000 }),
        ),
      ).toBe(false);
    }

    expect(pool.poolSize).toBe(0);
    expect(pool.activeCount).toBe(0);
    expect(fake.children).toHaveLength(0);
    pool.dispose();
  });

  it('prunes stale and overflow throttle entries across marathon single-island sessions', () => {
    const fake = createFakeHost();
    const pool = new CombatTextPool(fake.host, fake.createNode);
    const world = baseWorld();

    // Feed > 256 unique unit IDs within 100ms so the soft cap trims oldest keys.
    for (let i = 0; i < 320; i++) {
      expect(
        pool.onEvent(
          {
            tick: 300 + i,
            type: 'unitDamaged',
            unit: 1000 + i,
            island: 1,
            at: { x: fixedFromFloat(8), y: fixedFromFloat(8) },
            amount: 20,
            hp: 80,
            source: 1,
          },
          world,
          data,
          ctx({ now: 5000 + Math.floor(i / 4) }),
        ),
      ).toBe(true);
    }

    // Most recent unit (1319) is still tracked and throttled within 160ms,
    // while earliest evicted unit (1000) can spawn immediately again.
    expect(
      pool.onEvent(
        {
          tick: 700,
          type: 'unitDamaged',
          unit: 1319,
          island: 1,
          at: { x: fixedFromFloat(8), y: fixedFromFloat(8) },
          amount: 20,
          hp: 60,
          source: 1,
        },
        world,
        data,
        ctx({ now: 5090 }),
      ),
    ).toBe(false);

    expect(
      pool.onEvent(
        {
          tick: 701,
          type: 'unitDamaged',
          unit: 1000,
          island: 1,
          at: { x: fixedFromFloat(8), y: fixedFromFloat(8) },
          amount: 20,
          hp: 60,
          source: 1,
        },
        world,
        data,
        ctx({ now: 5090 }),
      ),
    ).toBe(true);

    expect(pool.poolSize).toBe(MAX_FLOATING);
    pool.dispose();
  });
});
