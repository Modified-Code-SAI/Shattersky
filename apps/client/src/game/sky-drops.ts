/**
 * Clickable 3D-projected Sky-Drop relic orbs floating above the island.
 *
 * Like `WorkLabels` and `WorldGuideArrow`, they move every frame with the
 * camera's live projection so they stay pinned cleanly to their ground rings
 * while panning or rotating. Clicking a drop on your own island immediately
 * sends `claimSkyDrop` to shatter it for its instant reward.
 */
import type { EntityId, SkyDropKind } from '@shattersky/protocol';

export interface SkyDropPin {
  readonly id: EntityId;
  readonly kind: SkyDropKind;
  readonly amount: number;
  readonly secondsLeft: number;
  readonly x: number;
  readonly y: number;
  /** True only when the drop sits on the local player's own island. */
  readonly claimable: boolean;
}

export const SKY_DROP_NAMES: Readonly<Record<SkyDropKind, string>> = {
  skystone: 'Skystone Meteor',
  aether: 'Aether Crystal',
  starshards: 'Starshard Comet',
  chrono: 'Chrono Spark',
};

const DROP_META: Readonly<
  Record<SkyDropKind, { readonly icon: string; readonly name: string; readonly suffix: string }>
> = {
  skystone: { icon: '◆', name: SKY_DROP_NAMES.skystone, suffix: 'Skystone' },
  aether: { icon: '✦', name: SKY_DROP_NAMES.aether, suffix: 'Aether' },
  starshards: { icon: '★', name: SKY_DROP_NAMES.starshards, suffix: 'Starshards' },
  chrono: { icon: '⚡', name: SKY_DROP_NAMES.chrono, suffix: 's Faster' },
};

export function skyDropRewardLabel(kind: SkyDropKind, amount: number): string {
  const meta = DROP_META[kind];
  return kind === 'chrono' ? `-${amount}${meta.suffix}` : `+${amount} ${meta.suffix}`;
}

interface Parts {
  readonly root: HTMLButtonElement;
  readonly reward: HTMLSpanElement;
  readonly timer: HTMLSpanElement;
  lastTransform: string;
  lastClaimable: boolean;
}

export class SkyDropOverlay {
  readonly #parent: HTMLElement;
  readonly #onClaim: (dropId: EntityId) => void;
  readonly #nodes = new Map<EntityId, Parts>();
  readonly #seen = new Set<EntityId>();

  constructor(parent: HTMLElement, onClaim: (dropId: EntityId) => void) {
    this.#parent = parent;
    this.#onClaim = onClaim;
  }

  show(pins: readonly SkyDropPin[]): void {
    if (pins.length === 0 && this.#nodes.size === 0) return;
    const seen = this.#seen;
    seen.clear();
    for (const pin of pins) {
      seen.add(pin.id);
      const parts = this.#nodes.get(pin.id) ?? this.#make(pin);
      if (parts.root.dataset.kind !== pin.kind) parts.root.dataset.kind = pin.kind;
      parts.root.disabled = !pin.claimable;
      if (parts.lastClaimable !== pin.claimable) {
        parts.lastClaimable = pin.claimable;
        const meta = DROP_META[pin.kind];
        parts.root.title = pin.claimable
          ? `Click to claim ${meta.name} (${skyDropRewardLabel(pin.kind, pin.amount)})!`
          : meta.name;
      }
      const transform = `translate(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px)`;
      if (parts.lastTransform !== transform) {
        parts.lastTransform = transform;
        parts.root.style.transform = transform;
      }
      const rewardText = skyDropRewardLabel(pin.kind, pin.amount);
      if (parts.reward.textContent !== rewardText) parts.reward.textContent = rewardText;
      const timeText = `${Math.max(1, Math.ceil(pin.secondsLeft))}s`;
      if (parts.timer.textContent !== timeText) parts.timer.textContent = timeText;
      parts.root.classList.toggle('urgent', pin.claimable && pin.secondsLeft <= 5);
    }
    for (const [id, parts] of this.#nodes) {
      if (seen.has(id)) continue;
      parts.root.remove();
      this.#nodes.delete(id);
    }
  }

  dispose(): void {
    for (const parts of this.#nodes.values()) parts.root.remove();
    this.#nodes.clear();
    this.#seen.clear();
  }

  #make(pin: SkyDropPin): Parts {
    const meta = DROP_META[pin.kind];
    const root = document.createElement('button');
    root.type = 'button';
    root.className = 'skydrop-orb';
    root.dataset.kind = pin.kind;
    root.dataset.testid = `skydrop-${pin.id}`;
    root.title = pin.claimable
      ? `Click to claim ${meta.name} (${skyDropRewardLabel(pin.kind, pin.amount)})!`
      : meta.name;
    root.setAttribute(
      'aria-label',
      `Claim ${meta.name}: ${skyDropRewardLabel(pin.kind, pin.amount)}`,
    );

    const crystal = document.createElement('span');
    crystal.className = 'skydrop-crystal';
    crystal.setAttribute('aria-hidden', 'true');
    crystal.textContent = meta.icon;

    const reward = document.createElement('span');
    reward.className = 'skydrop-reward';
    reward.textContent = skyDropRewardLabel(pin.kind, pin.amount);

    const timer = document.createElement('span');
    timer.className = 'skydrop-timer';

    root.append(crystal, reward, timer);
    root.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
    root.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!root.disabled) this.#onClaim(pin.id);
    });

    this.#parent.append(root);
    const parts: Parts = {
      root,
      reward,
      timer,
      lastTransform: '',
      lastClaimable: pin.claimable,
    };
    this.#nodes.set(pin.id, parts);
    return parts;
  }
}
