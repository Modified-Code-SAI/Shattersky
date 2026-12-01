/**
 * The top bar: resources, Ascension tier, the match clock and phase, and every
 * player's Renown.
 */
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { amount, clock, roman } from './format.ts';
import {
  AetherIcon,
  ArmyIcon,
  RenownIcon,
  SeatEmblem,
  SkystoneIcon,
  StarshardIcon,
  WispIcon,
} from './Icons.tsx';
import type { RenownModel, ResourceModel, TopBarModel } from './model.ts';
import { Names, seatName, type SeatNames } from './names.ts';

function Resource({
  name,
  tone,
  value,
  children,
}: {
  name: string;
  tone: string;
  value: ResourceModel;
  children: ComponentChildren;
}) {
  const full = value.capacity > 0 && value.amount >= value.capacity;
  return (
    <div
      class={`resource ${tone}${full ? ' full' : ''}`}
      title={`${name}: ${value.amount} of ${value.capacity}${full ? '. Storage is full.' : ''}`}
      data-testid={`resource-${tone}`}
    >
      {children}
      <span class="value">{amount(value.amount)}</span>
      <span class="capacity">/ {amount(value.capacity)}</span>
    </div>
  );
}

/** Whose Renown a number in the row is, in words. */
function sideName(side: RenownModel, names: SeatNames): string {
  const wardens = side.seats.map((seat) => seatName(seat, names)).join(' and ');
  if (side.seats.length === 1) return side.local ? 'You' : wardens;
  return side.local ? 'You and your partner, together' : `${wardens}, together`;
}

export function TopBar({ model, actions }: { model: TopBarModel; actions: UiActions }) {
  const names = useContext(Names);
  return (
    <header class="panel topbar" data-testid="topbar">
      <div class="resources" aria-label="Your resources">
        <Resource name="Skystone" tone="skystone" value={model.skystone}>
          <SkystoneIcon />
        </Resource>
        <Resource name="Aether" tone="aether" value={model.aether}>
          <AetherIcon />
        </Resource>
        <Resource name="Starshards" tone="starshards" value={model.starshards}>
          <StarshardIcon />
        </Resource>
        <div
          class="resource army"
          title={`Army: ${model.army.used} of ${model.army.capacity} capacity trained`}
        >
          <ArmyIcon />
          <span class="value">{model.army.used}</span>
          <span class="capacity">/ {model.army.capacity}</span>
        </div>
        {model.wisps === null ? null : (
          <div
            class="resource wisps"
            title={`Wisps: ${model.wisps.free} of ${model.wisps.total} free to build`}
            data-testid="wisps"
          >
            <WispIcon />
            <span class="value">{model.wisps.free}</span>
            <span class="capacity">/ {model.wisps.total}</span>
          </div>
        )}
      </div>

      <div class="match" aria-label="The match" data-testid="topbar-match">
        <span class="tier" title={`Ascension tier ${roman(model.tier)}`} data-testid="topbar-tier">
          Tier {roman(model.tier)}
        </span>
        <span
          class="phase"
          title={model.phaseMeans === '' ? undefined : model.phaseMeans}
          data-testid="phase"
        >
          {model.phase}
        </span>
        {model.secondsLeft === null ? null : (
          <span class="time" title="Time left in the current phase" data-testid="match-clock">
            {clock(model.secondsLeft)}
          </span>
        )}
        {model.totalSecondsLeft === null ? null : (
          <span
            class={model.urgentClock ? 'time total urgent' : 'time total'}
            title="Total match time remaining before a winner is declared"
            data-testid="match-total-clock"
          >
            <small>Total</small> {clock(model.totalSecondsLeft)}
          </span>
        )}
      </div>

      <div class="renown" aria-label="Renown" data-testid="topbar-renown">
        <RenownIcon />
        {model.players.map((player) => (
          <span
            key={player.seat}
            class={player.local ? 'seat local' : 'seat'}
            title={`${sideName(player, names)}: ${player.renown}${model.renownTarget === null ? '' : ` of ${model.renownTarget}`} Renown`}
            data-testid={`renown-${player.seat}`}
          >
            {player.seats.map((seat) => (
              <SeatEmblem key={seat} seat={seat} />
            ))}
            {player.renown}
          </span>
        ))}
        {model.renownTarget === null ? null : (
          <span
            class="goal"
            title={`First to ${model.renownTarget} Renown wins immediately! Otherwise highest Renown wins when time runs out.`}
            data-testid="renown-goal"
          >
            / {model.renownTarget}
          </span>
        )}
        <button
          type="button"
          class={model.guideOn ? 'quiet guide-toggle on' : 'quiet guide-toggle'}
          aria-pressed={model.guideOn}
          onClick={() => actions.toggleGuide()}
          title="Turn the live step-by-step tutorial on or off"
          data-testid="topbar-guide"
        >
          {model.guideOn ? 'Tutorial: On' : 'Tutorial: Off'}
        </button>
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('pause')}
          data-testid="pause"
        >
          Menu
        </button>
      </div>
    </header>
  );
}
