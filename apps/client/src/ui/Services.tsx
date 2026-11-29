/**
 * The panels of the buildings that do a job for their Warden, shown under a
 * selected building: the Invocation Forge, the Research Spire and the
 * Garrison Hall. And the button that re-arms traps that have gone off.
 */
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { clock, roman } from './format.ts';
import { Portrait } from './Portrait.tsx';
import { Price, priceInWords, secondsInWords } from './Price.tsx';
import { TipButton } from './Tip.tsx';
import { sendTip } from './tips.ts';
import {
  sprungInWords,
  type ForgeModel,
  type GarrisonModel,
  type RearmModel,
  type ResearchModel,
} from './services.ts';

/**
 * What stops every card alike, to be said once under them. Null when nothing
 * stops them, or when they are stopped by different things: each card then
 * says its own in its tooltip.
 */
function sharedReason(cards: readonly { readonly blocked: string | null }[]): string | null {
  const first = cards[0]?.blocked ?? null;
  return first !== null && cards.every((card) => card.blocked === first) ? first : null;
}

/** Preparing Invocations: what each costs, how many are ready, and the queue. */
export function Forge({ forge, actions }: { forge: ForgeModel; actions: UiActions }) {
  const first = forge.queue[0];
  const shared = sharedReason(forge.cards.filter((card) => card.lockedUntilTier === null));
  return (
    <section class="service" aria-label="Invocations" data-testid="forge">
      <h4>
        Invocations
        <span class="dim" data-testid="forge-room">
          {forge.carried} of {forge.slots}
        </span>
      </h4>
      <div class="train wide">
        {forge.cards.map((card) => (
          <button
            type="button"
            key={card.invocation}
            class="train-card"
            disabled={!card.ready}
            onClick={() => actions.prepareInvocation(card.invocation)}
            data-testid={`prepare-${card.invocation}`}
            title={
              `Prepare a ${card.name}, to cast on a raid.` +
              (card.price.length > 0 ? ` Costs ${priceInWords(card.price)}.` : '') +
              (card.seconds > 0 ? ` Takes ${secondsInWords(card.seconds)}.` : '') +
              ` You have ${card.count} ready.` +
              (card.blocked === null ? '' : ` ${card.blocked}`)
            }
          >
            <span class="name">{card.name}</span>
            {card.lockedUntilTier !== null ? (
              <span class="role">Tier {roman(card.lockedUntilTier)}</span>
            ) : (
              <Price price={card.price} seconds={card.seconds} class="role" />
            )}
            <span class="count" data-testid={`prepared-${card.invocation}`}>
              ×{card.count}
            </span>
          </button>
        ))}
      </div>
      {shared === null ? null : (
        <p class="why" data-testid="forge-why">
          {shared}
        </p>
      )}
      {first === undefined ? null : (
        <p class="work" data-testid="preparing">
          <span>
            Preparing {first.name} · {clock(first.secondsLeft)}
            {forge.queue.length > 1 ? `, and ${forge.queue.length - 1} more` : ''}
          </span>
          <Bar share={first.progress} />
        </p>
      )}
      <p class="dim note">
        Invocations are cast on a raid. This Forge lets you carry {forge.slots}.
      </p>
    </section>
  );
}

/** Research: each unit type and Invocation, the level it is at, and its next level. */
export function Research({ research, actions }: { research: ResearchModel; actions: UiActions }) {
  const current = research.current;
  const shared = sharedReason(research.cards.filter((card) => card.level < card.highest));
  return (
    <section class="service" aria-label="Research" data-testid="research">
      <h4>Research</h4>
      {current === null ? null : (
        <p class="work" data-testid="researching">
          <span>
            {current.name} to level {current.level} · {clock(current.secondsLeft)}
          </span>
          <Bar share={current.progress} />
        </p>
      )}
      <div class="train wide">
        {research.cards.map((card) => {
          const higher = card.level < card.highest;
          return (
            <button
              type="button"
              key={card.subject}
              class="train-card"
              disabled={!card.ready}
              onClick={() => actions.startResearch(card.subject)}
              data-testid={`research-${card.subject}`}
              title={
                `${card.name}: level ${card.level} of ${card.highest}.` +
                (higher && card.price.length > 0
                  ? ` Level ${card.level + 1} costs ${priceInWords(card.price)}.`
                  : '') +
                (higher && card.seconds > 0 ? ` Takes ${secondsInWords(card.seconds)}.` : '') +
                (card.blocked === null ? '' : ` ${card.blocked}`)
              }
            >
              <span class="name">{card.name}</span>
              {higher ? (
                <Price price={card.price} seconds={card.seconds} class="role" />
              ) : (
                <span class="role">Highest level</span>
              )}
              <span class="count" data-testid={`level-${card.subject}`}>
                Lv {card.level}
              </span>
            </button>
          );
        })}
      </div>
      {research.nothingHigher ? (
        <p class="dim note" data-testid="research-note">
          Everything here is at its highest level for now. Higher levels are on their way.
        </p>
      ) : shared === null ? null : (
        <p class="why" data-testid="research-why">
          {shared}
        </p>
      )}
    </section>
  );
}

/** The Garrison Hall: who is inside, and the squads that could go in. */
export function Garrison({ garrison, actions }: { garrison: GarrisonModel; actions: UiActions }) {
  const shared = sharedReason(garrison.cards);
  return (
    <section class="service" aria-label="Garrison" data-testid="garrison">
      <h4>
        Garrison
        <span class="dim" data-testid="garrison-room">
          {garrison.used} of {garrison.capacity}
        </span>
      </h4>
      <div class="train wide">
        {garrison.cards.map((card) => (
          <TipButton
            key={card.unitType}
            tip={sendTip(card, 'Send inside the Garrison Hall', [
              `A click sends a ${card.name} squad inside. It takes ${card.capacity} of the hall's room.`,
              `${card.ready} ready, ${card.inside} inside.`,
            ])}
            side="left"
            class="train-card pictured"
            disabled={!card.canSend}
            onClick={() => actions.garrisonSquad(card.unitType)}
            data-testid={`garrison-${card.unitType}`}
          >
            <Portrait id={card.unitType} />
            <span class="name">{card.name}</span>
            <span class="role">{card.ready} ready to send</span>
            <span class="count" data-testid={`inside-${card.unitType}`}>
              {card.inside} inside
            </span>
          </TipButton>
        ))}
      </div>
      {shared === null ? null : (
        <p class="why" data-testid="garrison-why">
          {shared}
        </p>
      )}
      <p class="dim note">
        Click a ready squad to send it inside. It stays to defend your stronghold, and comes out
        when raiders come close.
      </p>
    </section>
  );
}

/** Traps that have gone off, and the button that sets them again. */
export function Rearm({ rearm, actions }: { rearm: RearmModel; actions: UiActions }) {
  const some = rearm.payable > 0 && rearm.payable < rearm.sprung;
  const label = some
    ? `Re-arm ${rearm.payable} of ${rearm.sprung}`
    : rearm.sprung === 1
      ? 'Re-arm it'
      : `Re-arm all ${rearm.sprung}`;
  return (
    <section class="rearm" aria-label="Traps" data-testid="rearm">
      <p class="note" data-testid="sprung-count">
        {sprungInWords(rearm.sprung)}.
      </p>
      <button
        type="button"
        class="upgrade"
        disabled={!rearm.ready}
        onClick={() => actions.rearmTraps()}
        data-testid="rearm-traps"
        title={
          rearm.blocked ??
          (some
            ? 'You can pay for some of them now. The rest wait.'
            : 'Sets them again, hidden from raiders.')
        }
      >
        {label}
        <Price price={rearm.price} />
      </button>
      {rearm.blocked === null ? null : (
        <p class="why" data-testid="rearm-why">
          {rearm.blocked}
        </p>
      )}
    </section>
  );
}
