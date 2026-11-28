/**
 * What something costs, as the interface writes it: each resource's picture
 * and amount, red where the player cannot pay, and the time it takes.
 */
import { amount } from './format.ts';
import { AetherIcon, SkystoneIcon, StarshardIcon } from './Icons.tsx';
import { RESOURCE_NAMES, type PriceModel } from './economy.ts';

export function ResourceIcon({ resource }: { resource: PriceModel['resource'] }) {
  if (resource === 'skystone') return <SkystoneIcon />;
  if (resource === 'aether') return <AetherIcon />;
  return <StarshardIcon />;
}

/** A price in words, for a tooltip: "120 Skystone and 40 Aether". Empty when it is free. */
export function priceInWords(price: readonly PriceModel[]): string {
  return price.map((part) => `${part.amount} ${RESOURCE_NAMES[part.resource]}`).join(' and ');
}

/** A time in words, for a tooltip: "8 seconds". */
export function secondsInWords(seconds: number): string {
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}

/**
 * A price, and after it the seconds it takes when that is not zero. Draws
 * nothing for something free and done at once.
 */
export function Price({
  price,
  seconds = 0,
  class: extra,
}: {
  price: readonly PriceModel[];
  seconds?: number;
  class?: string;
}) {
  if (price.length === 0 && seconds <= 0) return null;
  return (
    <span class={extra === undefined ? 'price' : `price ${extra}`}>
      {price.map((part) => (
        <span
          key={part.resource}
          class={`resource ${part.resource}${part.affordable ? '' : ' short'}`}
        >
          <ResourceIcon resource={part.resource} /> {amount(part.amount)}
        </span>
      ))}
      {seconds > 0 ? <span class="seconds">{seconds}s</span> : null}
    </span>
  );
}
