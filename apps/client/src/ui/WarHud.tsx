/**
 * Warlike HUD overlays:
 * - `WarOrderCard`: compact single active tactical War Order with live progress bar.
 * - `WarBanner`: dramatic top-center battle callout for big moments & streaks.
 * - `StarfallVignette`: subtle golden-crimson battle atmosphere during Starfall.
 */
import type { UltimateAuraModel } from './model.ts';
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
