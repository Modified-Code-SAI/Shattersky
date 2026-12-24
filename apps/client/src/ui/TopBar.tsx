/**
 * Compact Sunlit Sky-Atlas TopBar:
 * Icon-first resource readouts (`tnum`), collapse-first responsive `planFit` tiers,
 * 32:9 centered 16:9 clamp, and crisp SVG utility toggles.
 */
import type { ComponentChildren } from 'preact';
import { memo } from 'preact/compat';
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { amount, clock, roman } from './format.ts';
import {
  AetherIcon,
  ArmyIcon,
  AudioWaveIcon,
  CoachIcon,
  FollowCamIcon,
  MenuLinesIcon,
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
  const rateNote = income > 0 ? ` (+${income}/m)` : '';
  return (
    <div
      class={`resource ${tone}${full ? ' full' : ''}`}
      title={`${name}: ${value.amount}/${value.capacity}${rateNote}${full ? ' (Full)' : ''}`}
      data-testid={`resource-${tone}`}
    >
      {children}
      <span class="resource-read">
        <span class="resource-nums tnum">
          <span class="value">{amount(value.amount)}</span>
          <span class="capacity">/{amount(value.capacity)}</span>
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

function phaseTone(phase: string): 'founding' | 'open' | 'starfall' | 'calm' {
  const lower = phase.toLowerCase();
  if (lower.includes('starfall')) return 'starfall';
  if (lower.includes('open war')) return 'open';
  if (lower.includes('founding')) return 'founding';
  return 'calm';
}

function sideName(side: RenownModel, names: SeatNames): string {
  const wardens = side.seats.map((seat) => seatName(seat, names)).join(' & ');
  if (side.seats.length === 1) return side.local ? 'You' : wardens;
  return side.local ? 'Your Team' : wardens;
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
      <div class="resources" aria-label="Resources">
        <Resource name="Skystone" tone="skystone" value={model.skystone}>
          <SkystoneIcon />
        </Resource>
        <Resource name="Aether" tone="aether" value={model.aether}>
          <AetherIcon />
        </Resource>
        <Resource name="Starshards" tone="starshards" value={model.starshards}>
          <StarshardIcon />
        </Resource>
        <div class="resource army tnum" title={`Army: ${model.army.used}/${model.army.capacity}`}>
          <ArmyIcon />
          <span class="value">{model.army.used}</span>
          <span class="capacity">/{model.army.capacity}</span>
        </div>
        {model.wisps === null ? null : (
          <div
            class="resource wisps tnum"
            title={`Wisps: ${model.wisps.free}/${model.wisps.total} free`}
            data-testid="wisps"
          >
            <WispIcon />
            <span class="value">{model.wisps.free}</span>
            <span class="capacity">/{model.wisps.total}</span>
          </div>
        )}
      </div>

      <div class="match tnum" aria-label="Match status" data-testid="topbar-match">
        <span class="tier" title={`Tier ${roman(model.tier)}`} data-testid="topbar-tier">
          T{roman(model.tier)}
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
          <span class="time" title="Phase time left" data-testid="match-clock">
            {clock(model.secondsLeft)}
          </span>
        )}
        {model.totalSecondsLeft === null ? null : (
          <span
            class={model.urgentClock ? 'time total urgent' : 'time total'}
            title="Match time left"
            data-testid="match-total-clock"
          >
            {clock(model.totalSecondsLeft)}
          </span>
        )}
        {model.simSpeed === null ? null : (
          <button
            type="button"
            class={model.simSpeed > 1 ? 'quiet speed-toggle fast' : 'quiet speed-toggle'}
            onClick={() => actions.cycleSimSpeed()}
            title="Simulation speed"
            data-testid="topbar-speed"
          >
            {model.simSpeed}×
          </button>
        )}
        {model.pingMs !== undefined && model.pingMs !== null ? (
          <span
            class={`ping-badge ${model.pingMs < 90 ? 'good' : model.pingMs < 180 ? 'warn' : 'bad'}`}
            title={`Ping: ${Math.round(model.pingMs)} ms`}
            data-testid="topbar-ping"
          >
            {Math.round(model.pingMs)}ms
          </span>
        ) : null}
      </div>

      <div class="renown tnum" aria-label="Renown & Controls" data-testid="topbar-renown">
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
            title={`Target: ${model.renownTarget} Renown`}
            data-testid="renown-goal"
          >
            /{model.renownTarget}
          </span>
        )}
        <button
          type="button"
          class={
            following
              ? 'quiet topbar-icon-btn follow-cam-toggle on'
              : 'quiet topbar-icon-btn follow-cam-toggle'
          }
          aria-pressed={following}
          aria-label={following ? `Disable Follow-Cam (${followKey})` : `Follow-Cam (${followKey})`}
          onClick={() => actions.toggleFollowCam?.()}
          title={`Follow-Cam (${followKey})`}
          data-testid="hud-follow-cam"
        >
          <FollowCamIcon />
          <span class="topbar-hotkey">{followKey}</span>
        </button>
        <button
          type="button"
          class={
            model.guideOn
              ? 'quiet topbar-icon-btn guide-toggle on'
              : 'quiet topbar-icon-btn guide-toggle'
          }
          aria-pressed={model.guideOn}
          aria-label={model.guideOn ? 'Hide Coach' : 'Show Coach'}
          onClick={() => actions.toggleGuide()}
          title={model.guideOn ? 'Coach: On' : 'Coach: Off'}
          data-testid="topbar-guide"
        >
          <CoachIcon />
        </button>
        <button
          type="button"
          class={
            model.muted ? 'quiet topbar-icon-btn icon-btn muted' : 'quiet topbar-icon-btn icon-btn'
          }
          aria-pressed={model.muted}
          aria-label={model.muted ? 'Unmute' : 'Mute'}
          title={model.muted ? 'Unmute (M)' : 'Mute (M)'}
          onClick={() => actions.toggleMute()}
          data-testid="topbar-mute"
        >
          <AudioWaveIcon muted={model.muted} />
        </button>
        <button
          type="button"
          class="quiet topbar-icon-btn"
          aria-label="Menu"
          title="Menu (Esc)"
          onClick={() => actions.openPanel('pause')}
          data-testid="pause"
        >
          <MenuLinesIcon />
          <span class="topbar-btn-label">Menu</span>
        </button>
      </div>
    </header>
  );
});
