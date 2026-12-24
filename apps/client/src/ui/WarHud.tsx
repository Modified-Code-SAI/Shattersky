/**
 * Warlike HUD overlays:
 * - `WarOrderCard`: compact single active tactical War Order with live progress bar.
 * - `WarBanner`: dramatic top-center battle callout for big moments & streaks.
 * - `StarfallVignette`: subtle golden-crimson battle atmosphere during Starfall.
 */
import type { UiActions } from './actions.ts';
import { amount, clock } from './format.ts';
import { DustSparkIcon, StarBadgeIcon, TargetIcon } from './Icons.tsx';
import type { SpectatorBannerModel, UltimateAuraModel, WorldEventHudModel } from './model.ts';
import type { WarBannerModel, WarOrderModel } from './war-orders.ts';

export function WarOrderCard({ order }: { order: WarOrderModel }) {
  return (
    <section
      class="panel war-order"
      aria-label="Active War Order"
      data-testid="war-order"
      data-order={order.kind}
    >
      <div class="war-order-head">
        <span class="war-order-tag">WAR ORDER #{order.serial}</span>
        <span class="war-order-count" data-testid="war-order-progress">
          {order.progress} / {order.target}
        </span>
      </div>
      <strong class="war-order-title" data-testid="war-order-title">
        {order.title}
      </strong>
      <p class="war-order-obj">{order.objective}</p>
      <div class="war-order-bar" aria-hidden="true">
        <span style={{ width: `${(order.ratio * 100).toFixed(1)}%` }} />
      </div>
      <p class="war-order-reward" data-testid="war-order-reward">
        {order.rewardText}
      </p>
    </section>
  );
}

export function WarBanner({ banner }: { banner: WarBannerModel }) {
  return (
    <div
      key={banner.id}
      class={`war-banner tone-${banner.tone}`}
      role="status"
      aria-live="polite"
      data-testid="war-banner"
    >
      <span class="war-banner-kicker">{banner.kicker}</span>
      <strong class="war-banner-title">{banner.title}</strong>
      <span class="war-banner-detail">{banner.detail}</span>
    </div>
  );
}

export function StarfallVignette({ urgent }: { urgent: boolean }) {
  return (
    <div
      class={urgent ? 'starfall-vignette urgent' : 'starfall-vignette'}
      aria-hidden="true"
      data-testid="starfall-vignette"
    />
  );
}

/** Brief gilded screen-edge aura when a Paragon unleashes an Ultimate power (F23). */
export function UltimateAura({ aura }: { aura: UltimateAuraModel }) {
  return (
    <div
      key={aura.id}
      class="ultimate-aura"
      data-testid="ultimate-aura"
      data-paragon={aura.paragon}
      aria-hidden="true"
      style={{ '--aura-accent': aura.accent, '--aura-glow': aura.glow }}
    />
  );
}

/** Read-only top banner shown while spectating a live multiplayer match. */
export function SpectatorBanner({
  spectator,
  actions,
}: {
  spectator: SpectatorBannerModel;
  actions: UiActions;
}) {
  if (!spectator.active) return null;
  const count = Math.max(1, spectator.count);
  return (
    <aside
      class="panel spectator-banner"
      aria-label="Live match spectator controls"
      data-testid="spectator-banner"
    >
      <span class="spectator-dot" aria-hidden="true" />
      <strong class="spectator-title">Spectating Live Match</strong>
      {spectator.matchCode !== undefined &&
      spectator.matchCode !== null &&
      spectator.matchCode !== '' ? (
        <span class="spectator-code" data-testid="spectator-code">
          {spectator.matchCode}
        </span>
      ) : null}
      <span class="spectator-count" data-testid="spectator-count">
        {count} watching
      </span>
      <button
        type="button"
        class="quiet spectator-leave"
        onClick={() => actions.toMenu()}
        data-testid="spectator-leave"
      >
        Return to Menu
      </button>
    </aside>
  );
}

/** Compact mid-match World Event alert pill (Starheart Meteor / Bounty Surge). */
export function WorldEventPill({
  event,
  actions,
}: {
  event: WorldEventHudModel;
  actions: UiActions;
}) {
  const title =
    event.label ?? (event.kind === 'starheartMeteor' ? 'Starheart Meteor' : 'Bounty Surge');
  const rewards: string[] = [];
  if (event.renownReward > 0) rewards.push(`+${event.renownReward} Renown`);
  if (event.starshardsReward > 0) rewards.push(`+${amount(event.starshardsReward)} Shards`);
  const content = (
    <>
      <span class="world-event-glyph" aria-hidden="true">
        {event.kind === 'starheartMeteor' ? <TargetIcon /> : <DustSparkIcon />}
      </span>
      <strong class="world-event-name">{title}</strong>
      {rewards.length > 0 ? <span class="world-event-reward">{rewards.join(' · ')}</span> : null}
      <span class="world-event-clock">{event.claimed ? 'Claimed' : clock(event.secondsLeft)}</span>
    </>
  );
  if (!event.claimed && actions.claimWorldEvent !== undefined) {
    return (
      <button
        type="button"
        class={`panel world-event-pill kind-${event.kind}`}
        onClick={() => actions.claimWorldEvent?.(event.id)}
        data-testid="world-event-pill"
        data-kind={event.kind}
      >
        {content}
      </button>
    );
  }
  return (
    <div
      class={`panel world-event-pill kind-${event.kind}${event.claimed ? ' claimed' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="world-event-pill"
      data-kind={event.kind}
    >
      {content}
    </div>
  );
}

/** Compact Bounty Streak pill rewarding consecutive multi-Sigil raids. */
export function BountyStreakPill({ streak }: { streak: number }) {
  if (streak <= 0) return null;
  const hot = streak >= 2;
  return (
    <div
      class={hot ? 'panel bounty-streak-pill hot' : 'panel bounty-streak-pill'}
      role="status"
      data-testid="bounty-streak-pill"
      title={
        hot
          ? 'Bounty Streak active: multi-Sigil raids earn +1 bonus Renown while unbroken'
          : 'Earn 2+ Sigils again without conceding a Sigil to ignite a Bounty Streak (+1 bonus Renown)'
      }
    >
      <span class="streak-flame" aria-hidden="true">
        <StarBadgeIcon />
      </span>
      <strong>{streak}× Streak</strong>
      {hot ? <span class="streak-bonus">+1 Renown</span> : null}
    </div>
  );
}
