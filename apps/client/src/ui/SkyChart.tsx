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

function Rival({ rival, actions }: { rival: RivalModel; actions: UiActions }) {
  const name = `Warden ${rival.seat + 1}`;
  const { launch } = rival;
  const loot = RESOURCES.filter((resource) => rival.loot[resource] > 0);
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
      {rival.shield > 0 ? (
        <p class="shield" data-testid={`rival-shield-${rival.seat}`}>
          Aegis shield · {clock(rival.shield)}
        </p>
      ) : null}
      <p class="dim">{armyLine(rival)}</p>
      <button
        type="button"
        class="primary"
        disabled={!launch.raiding && !launch.ready}
        onClick={() => actions.startRaid(rival.seat)}
        data-testid={`scout-${rival.seat}`}
        title="Your skyship flies there. You scout the stronghold first, then your squads may land."
      >
        {launch.raiding ? 'Go to your raid' : `Raid ${name}`}
        {launch.blocked === null ? null : (
          <small data-testid={`scout-why-${rival.seat}`}>{launch.blocked}</small>
        )}
      </button>
    </article>
  );
}

export function SkyChart({ chart, actions }: { chart: SkyChartModel; actions: UiActions }) {
  return (
    <section class="chart" aria-label="The sky chart" data-testid="sky-chart">
      <h3>Sky chart</h3>
      {chart.rivals.map((rival) => (
        <Rival key={rival.seat} rival={rival} actions={actions} />
      ))}
    </section>
  );
}
