import { BOSS_TITANS, EXPEDITION_RELICS } from '@shattersky/data';
import {
  fixedFromInt,
  fixedFromMilli,
  type BossTitanView,
  type ExpeditionStateView,
} from '@shattersky/protocol';
import type { VNode } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import type { UiActions } from './actions.ts';
import { BossBar, bossHpPercent, resolveBossHud, telegraphBadgeInfo } from './BossBar.tsx';
import {
  ExpeditionHud,
  expeditionStageMeta,
  formatRelicModifierTags,
  resolveRelicList,
} from './ExpeditionHud.tsx';
import type { BossHudModel, ExpeditionHudModel } from './model.ts';

/** Recursively walks a Preact VNode tree to locate nodes matching a predicate. */
function findVNodes(
  node: unknown,
  predicate: (vnode: VNode<Record<string, unknown>>) => boolean,
  found: VNode<Record<string, unknown>>[] = [],
): VNode<Record<string, unknown>>[] {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const child of node) findVNodes(child, predicate, found);
    return found;
  }
  const vnode = node as VNode<Record<string, unknown>>;
  if ('type' in vnode && 'props' in vnode) {
    if (predicate(vnode)) found.push(vnode);
    const props = vnode.props as Record<string, unknown> | undefined;
    if (props !== undefined && 'children' in props) {
      findVNodes(props.children, predicate, found);
    }
  }
  return found;
}

function byTestId(tree: unknown, id: string): VNode<Record<string, unknown>> | undefined {
  return findVNodes(tree, (vnode) => vnode.props?.['data-testid'] === id)[0];
}

function textContent(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'object' && 'props' in (node as Record<string, unknown>)) {
    const props = (node as VNode<Record<string, unknown>>).props;
    return textContent(props?.children);
  }
  return '';
}

function renderComponent<P>(component: unknown, props: P): VNode<Record<string, unknown>> | null {
  if (typeof component !== 'function') return null;
  const result = (component as (this: Record<string, unknown>, p: P) => unknown).call({}, props);
  if (
    result !== null &&
    typeof result === 'object' &&
    'type' in (result as Record<string, unknown>) &&
    typeof (result as VNode<Record<string, unknown>>).type === 'function'
  ) {
    const inner = result as VNode<Record<string, unknown>>;
    return (inner.type as (p: Record<string, unknown>) => VNode<Record<string, unknown>> | null)(
      inner.props,
    );
  }
  return (result as VNode<Record<string, unknown>> | null) ?? null;
}

describe('BossBar helpers and rendering', () => {
  it('provides distinct colorblind-safe geometric shapes for every boss telegraph kind', () => {
    const kinds = ['hexSlam', 'lineSweep', 'ringNova', 'meteorSalvo'] as const;
    const infos = kinds.map((kind) => telegraphBadgeInfo(kind));
    expect(new Set(infos.map((info) => info.shape)).size).toBe(4);
    expect(new Set(infos.map((info) => info.label)).size).toBe(4);
  });

  it('clamps boss health percentages cleanly', () => {
    expect(bossHpPercent(2100, 4200)).toBe(50);
    expect(bossHpPercent(-50, 4200)).toBe(0);
    expect(bossHpPercent(9000, 4200)).toBe(100);
    expect(bossHpPercent(100, 0)).toBe(0);
  });

  it('normalizes raw protocol BossTitanView into an enriched BossHudModel', () => {
    const view: BossTitanView = {
      id: 42,
      bossId: 'solarWyrm',
      island: 1,
      pos: { x: fixedFromInt(10), y: fixedFromInt(10) },
      facing: 0,
      hp: 2400,
      maxHp: 4800,
      phase: 2,
      weakPointExposed: true,
      weakPointEndsTick: 240,
      telegraph: {
        kind: 'meteorSalvo',
        at: { x: fixedFromInt(9), y: fixedFromInt(9) },
        radius: fixedFromMilli(4400),
        direction: null,
        startTick: 180,
        impactTick: 220,
      },
      defeated: false,
    };

    const resolved = resolveBossHud(view, 200);
    expect(resolved.name).toBe('Ignis-Vael');
    expect(resolved.title).toBe('Solar Wyrm of the Foundry');
    expect(resolved.phase).toBe(2);
    expect(resolved.phase2ThresholdPct).toBe(70);
    expect(resolved.phase3ThresholdPct).toBe(35);
    expect(resolved.weakPointOpen).toBe(true);
    expect(resolved.weakPointSecondsLeft).toBe(2);
    expect(resolved.telegraphKind).toBe('meteorSalvo');
    expect(resolved.telegraphName).toBe('Cinder Crucible');
    expect(resolved.telegraphProgress).toBeCloseTo(0.5, 5);
  });

  it('renders BossBar with 70%/35% phase notches, Roman phase, weak-point badge, and telegraph tag', () => {
    const model: BossHudModel = {
      bossId: 'glacialSovereign',
      name: 'Borealis Rex',
      title: 'Glacial Sovereign',
      hp: 1590,
      maxHp: 5300,
      phase: 3,
      weakPointOpen: true,
      telegraphKind: 'lineSweep',
      telegraphProgress: 0.75,
    };
    const tree = renderComponent(BossBar, { boss: model });
    expect(tree).not.toBeNull();
    expect(byTestId(tree, 'boss-bar')).toBeDefined();
    expect(textContent(byTestId(tree, 'boss-phase'))).toContain('Phase III');
    expect(textContent(byTestId(tree, 'boss-name'))).toBe('Borealis Rex');
    expect(byTestId(tree, 'boss-notch-70')?.props?.style).toEqual({ left: '70%' });
    expect(byTestId(tree, 'boss-notch-35')?.props?.style).toEqual({ left: '35%' });
    expect(textContent(byTestId(tree, 'boss-weak-point'))).toContain('WEAK POINT EXPOSED');
    expect(textContent(byTestId(tree, 'boss-telegraph'))).toContain('Aurora Cleave');
  });

  it('hides BossBar when boss is null, undefined, defeated, or at 0 HP', () => {
    expect(renderComponent(BossBar, { boss: null })).toBeNull();
    expect(renderComponent(BossBar, { boss: undefined })).toBeNull();
    for (const def of BOSS_TITANS) {
      const defeated: BossHudModel = {
        bossId: def.id,
        name: def.name,
        title: def.title,
        hp: 0,
        maxHp: def.baseHp,
        phase: 3,
        weakPointOpen: false,
        telegraphKind: null,
        defeated: true,
      };
      expect(renderComponent(BossBar, { boss: defeated })).toBeNull();
    }
  });
});

describe('ExpeditionHud helpers and 3-Card Relic Draft overlay', () => {
  it('resolves stage metadata across all 5 Expedition stages and honors explicit overrides', () => {
    expect(expeditionStageMeta(1, 5)).toMatchObject({
      stageLabel: 'Stage 1/5',
      biomeLabel: 'Highmeadow',
      topologyLabel: 'Twin-Bridge',
    });
    expect(expeditionStageMeta(2, 5)).toMatchObject({
      stageLabel: 'Stage 2/5',
      biomeLabel: 'Suncrest',
      topologyLabel: 'Crater Rim',
    });
    expect(expeditionStageMeta(3, 5, 'frostspire', 'terracedOverlook')).toMatchObject({
      stageLabel: 'Stage 3/5',
      biomeLabel: 'Frostspire',
      topologyLabel: 'Terraced Overlook',
    });
    expect(expeditionStageMeta(5, 5)).toMatchObject({
      stageLabel: 'Stage 5/5',
      biomeLabel: 'Stormpeak',
      topologyLabel: 'Terraced Overlook',
      isEndless: false,
    });
    expect(expeditionStageMeta(6, 5, 'highmeadow', 'twinBridge')).toMatchObject({
      stageLabel: 'Endless VI',
      biomeLabel: 'Highmeadow',
      topologyLabel: 'Twin-Bridge',
      isEndless: true,
    });
  });

  it('formats readable modifier tags for every single relic in EXPEDITION_RELICS', () => {
    expect(EXPEDITION_RELICS.length).toBeGreaterThanOrEqual(18);
    for (const relic of EXPEDITION_RELICS) {
      const tags = formatRelicModifierTags(relic.modifiers);
      expect(tags.length).toBeGreaterThan(0);
    }
    const solar = EXPEDITION_RELICS.find((r) => r.id === 'solarAnvil');
    expect(solar).toBeDefined();
    expect(formatRelicModifierTags(solar!.modifiers)).toEqual([
      '+25% Knockback',
      '+45% Boss DMG',
      '+50% Weak Point',
    ]);
  });

  it('ignores unknown relic IDs cleanly in resolveRelicList', () => {
    const resolved = resolveRelicList(['meadowSigil', 'notARelic', 'crownOfStarheart']);
    expect(resolved.map((r) => r.id)).toEqual(['meadowSigil', 'crownOfStarheart']);
  });

  it('renders top-left Stage & Relic strip without draft overlay when pendingChoices is empty', () => {
    const state: ExpeditionStateView = {
      stage: 2,
      maxStages: 5,
      activeRelics: ['meadowSigil', 'titanbaneSpear'],
      pendingChoices: [],
      stageCleared: false,
    };
    const tree = renderComponent(ExpeditionHud, {
      expedition: state,
      actions: {} as UiActions,
    });
    expect(byTestId(tree, 'expedition-hud')).toBeDefined();
    expect(textContent(byTestId(tree, 'expedition-stage'))).toBe('Stage 2/5');
    expect(byTestId(tree, 'active-relic-meadowSigil')).toBeDefined();
    expect(byTestId(tree, 'active-relic-titanbaneSpear')).toBeDefined();
    expect(byTestId(tree, 'expedition-relic-draft')).toBeUndefined();
  });

  it('renders the 3-card gilded Relic Draft overlay and calls actions.draftRelic(id) on click', () => {
    const draftRelic = vi.fn();
    const hud: ExpeditionHudModel = {
      stage: 3,
      maxStages: 5,
      biome: 'frostspire',
      topology: 'terracedOverlook',
      coop: true,
      activeRelics: ['foundryRivets'],
      pendingChoices: ['meadowSigil', 'singularityCore', 'crownOfStarheart'],
      stageCleared: true,
    };
    const tree = renderComponent(ExpeditionHud, {
      expedition: hud,
      actions: { draftRelic } as unknown as UiActions,
    });
    expect(byTestId(tree, 'expedition-coop')).toBeDefined();
    expect(byTestId(tree, 'expedition-relic-draft')).toBeDefined();
    const legendaryBtn = byTestId(tree, 'relic-choice-crownOfStarheart');
    expect(legendaryBtn).toBeDefined();
    expect(String(legendaryBtn?.props?.class)).toContain('rarity-legendary');

    const onClick = legendaryBtn?.props?.onClick as (() => void) | undefined;
    expect(typeof onClick).toBe('function');
    onClick?.();
    expect(draftRelic).toHaveBeenCalledTimes(1);
    expect(draftRelic).toHaveBeenCalledWith('crownOfStarheart');
  });
});
