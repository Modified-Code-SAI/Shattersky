/**
 * The top bar: resources (with live per-minute income rates), Ascension tier,
 * match clock and phase, solo speed control, quick mute, and every player's Renown.
 */
import type { ComponentChildren } from 'preact';
import { memo } from 'preact/compat';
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
  const fill = value.capacity > 0 ? Math.max(0, Math.min(1, value.amount / value.capacity)) : 0;
  const income = value.income ?? 0;
  const rateNote = income > 0 ? ` (+${income}/min)` : '';
  return (
    <div
      class={`resource ${tone}${full ? ' full' : ''}`}
      title={`${name}: ${value.amount} of ${value.capacity}${rateNote}${full ? '. Storage is full.' : ''}`}
      data-testid={`resource-${tone}`}
    >
      {children}
      <span class="resource-read">
        <span class="resource-nums">
          <span class="value">{amount(value.amount)}</span>
          <span class="capacity">/ {amount(value.capacity)}</span>
          {income > 0 ? (
            <span class="income" data-testid={`income-${tone}`}>
              +{income}/m
            </span>
          ) : null}
        </span>
        {value.capacity > 0 ? (
          <span class="resource-bar" aria-hidden="true">
            <span style={{ width: `${(fill * 100).toFixed(1)}%` }} />
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** Clean inline speaker icon for the quick mute toggle. */
function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M3.5 7.5H6.8L11 4V16L6.8 12.5H3.5Z"
        fill="currentColor"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-linejoin="round"
      />
      {muted ? (
        <path
          d="M13.6 7.4L17.4 12.6M17.4 7.4L13.6 12.6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      ) : (
        <>
          <path
            d="M13.5 7.5C14.7 8.8 14.7 11.2 13.5 12.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            d="M15.7 5.6C17.8 8 17.8 12 15.7 14.4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-opacity="0.7"
          />
        </>
      )}
    </svg>
  );
}

/** Visual tone for the current match phase badge. */
function phaseTone(phase: string): 'founding' | 'open' | 'starfall' | 'calm' {
  const lower = phase.toLowerCase();
  if (lower.includes('starfall')) return 'starfall';
  if (lower.includes('open war')) return 'open';
  if (lower.includes('founding')) return 'founding';
  return 'calm';
}

/** Whose Renown a number in the row is, in words. */
function sideName(side: RenownModel, names: SeatNames): string {
  const wardens = side.seats.map((seat) => seatName(seat, names)).join(' and ');
  if (side.seats.length === 1) return side.local ? 'You' : wardens;
  return side.local ? 'You and your partner, together' : `${wardens}, together`;
}

export const TopBar = memo(function TopBar({
  model,
  followCam,
  followCamKey,
  actions,
}: {
  model: TopBarModel;
  followCam?: boolean;
  followCamKey?: string;
  actions: UiActions;
}) {
  const names = useContext(Names);
  const following = followCam ?? model.followCam === true;
  const followKey = followCamKey !== undefined && followCamKey !== '' ? followCamKey : 'L';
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
          data-phase={phaseTone(model.phase)}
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
        {model.simSpeed === null ? null : (
          <button
            type="button"
            class={model.simSpeed > 1 ? 'quiet speed-toggle fast' : 'quiet speed-toggle'}
            onClick={() => actions.cycleSimSpeed()}
            title="Change solo match speed (1×, 1.5×, 2×, 0.5× slow-mo)"
            data-testid="topbar-speed"
          >
            {model.simSpeed}×
          </button>
        )}
        {model.pingMs !== undefined && model.pingMs !== null ? (
          <span
            class={`ping-badge ${model.pingMs < 90 ? 'good' : model.pingMs < 180 ? 'warn' : 'bad'}`}
            title={`Match server round-trip latency: ${Math.round(model.pingMs)} ms`}
            data-testid="topbar-ping"
          >
            {Math.round(model.pingMs)} ms
          </span>
        ) : null}
      </div>

      <div class="renown" aria-label="Renown" data-testid="topbar-renown">
        <RenownIcon />
        {model.players.map((player) => (
          <span
            key={player.seat}
            class={player.local ? 'seat local' : 'seat'}
            title={`${sideName(player, names)}: ${player.renown} Renown`}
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
          class={following ? 'quiet follow-cam-toggle on' : 'quiet follow-cam-toggle'}
          aria-pressed={following}
          aria-label={
            following
              ? `Disable Paragon Follow-Cam (${followKey})`
              : `Enable Paragon Follow-Cam (${followKey})`
          }
          onClick={() => actions.toggleFollowCam?.()}
          title={`Toggle Paragon Follow-Cam (${followKey})`}
          data-testid="hud-follow-cam"
        >
          Follow ({followKey})
        </button>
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
          class={model.muted ? 'quiet icon-btn muted' : 'quiet icon-btn'}
          aria-pressed={model.muted}
          aria-label={model.muted ? 'Unmute sound' : 'Mute sound'}
          title={model.muted ? 'Unmute game sound (M)' : 'Mute game sound (M)'}
          onClick={() => actions.toggleMute()}
          data-testid="topbar-mute"
        >
          <SoundIcon muted={model.muted} />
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
});
