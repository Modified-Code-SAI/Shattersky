/**
 * The sky chart: each rival with its Renown, its Aegis shield, its army and
 * the loot a raid there could carry home. One click sends the skyship.
 */
import type { UiActions } from './actions.ts';
import { RESOURCES, resourcesInWords } from './economy.ts';
import { amount, clock, roman } from './format.ts';
import { RenownIcon, SeatEmblem } from './Icons.tsx';
import { ResourceIcon } from './Price.tsx';
import type { RivalModel, SkyChartModel } from './sky-chart.ts';

/** What a rival's army is doing, in a few words. */
function armyLine(rival: RivalModel): string {
  if (rival.raidingYou) return 'Its skyship is over your stronghold.';
  if (rival.away) return 'Its skyship is out on a raid.';
  if (rival.squads === 0) return 'No squads ready to raid.';
  return `${rival.squads} ${rival.squads === 1 ? 'squad' : 'squads'} ready to raid.`;
}

/**
 * One rival's card. Among several rivals the card is small: the button sits
 * beside the loot, and the reason it is dim takes the army's line, so that
 * three cards leave the panel room for everything else.
 */
function Rival({
  rival,
  small,
  actions,
}: {
  rival: RivalModel;
  small: boolean;
  actions: UiActions;
}) {
  const name = `Warden ${rival.seat + 1}`;
  const { launch } = rival;
  const loot = RESOURCES.filter((resource) => rival.loot[resource] > 0);
  const button = (
    <button
      type="button"
      class="primary"
      disabled={!launch.raiding && !launch.ready}
      onClick={() => actions.startRaid(rival.seat)}
      data-testid={`scout-${rival.seat}`}
      aria-label={launch.raiding ? 'Go to your raid' : `Raid ${name}`}
      title="Your skyship flies there. You scout the stronghold first, then your squads may land."
    >
      {small
        ? launch.raiding
          ? 'Your raid'
          : 'Raid'
        : launch.raiding
          ? 'Go to your raid'
          : `Raid ${name}`}
      {small || launch.blocked === null ? null : (
        <small data-testid={`scout-why-${rival.seat}`}>{launch.blocked}</small>
      )}
    </button>
  );
  return (
    <article class="rival" aria-label={name} data-testid={`rival-${rival.seat}`}>
      <header>
        <span class="who">
          <SeatEmblem seat={rival.seat} />
          {name}
        </span>
        <span class="dim" title={`Ascension tier ${roman(rival.tier)}`}>
          Tier {roman(rival.tier)}
        </span>
        <span class="renown" title={`${rival.renown} Renown`}>
          <RenownIcon />
          {rival.renown}
        </span>
      </header>
      <div class="offer">
        {loot.length === 0 ? (
          <p class="dim">Nothing to loot.</p>
        ) : (
          <p
            class="loot"
            title={`A raid that brings down every store there takes ${resourcesInWords(rival.loot)}.`}
          >
            <span class="dim">Loot</span>
            <span class="price">
              {loot.map((resource) => (
                <span key={resource} class={`resource ${resource}`}>
                  <ResourceIcon resource={resource} /> {amount(rival.loot[resource])}
                </span>
              ))}
            </span>
          </p>
        )}
        {small ? button : null}
      </div>
      {rival.shield > 0 ? (
        <p class="shield" data-testid={`rival-shield-${rival.seat}`}>
          Aegis shield · {clock(rival.shield)}
        </p>
      ) : null}
      {small && launch.blocked !== null ? (
        <p class="dim" data-testid={`scout-why-${rival.seat}`}>
          {launch.blocked}
        </p>
      ) : (
        <p class="dim">{armyLine(rival)}</p>
      )}
      {small ? null : button}
    </article>
  );
}

export function SkyChart({ chart, actions }: { chart: SkyChartModel; actions: UiActions }) {
  // One rival has the room for a full card. Several share it.
  const small = chart.rivals.length > 1;
  return (
    <section
      class={small ? 'chart small' : 'chart'}
      aria-label="The sky chart"
      data-testid="sky-chart"
    >
      <h3>Sky chart</h3>
      {chart.rivals.map((rival) => (
        <Rival key={rival.seat} rival={rival} small={small} actions={actions} />
      ))}
    </section>
  );
}
