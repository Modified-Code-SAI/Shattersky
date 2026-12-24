/**
 * Multiplayer & PvP Hub:
 * Preserves 100% of Multiplayer & PvP (Quick Match, Custom Lobby/Join/Spectate,
 * Community Strongholds) while cleanly housing optional solo/bot Practice modes
 * (Skirmish, FFA, 2v2, Quick Raid, Sky-Expedition, Daily Trial) off the Main Menu.
 */
import { useEffect, useState } from 'preact/hooks';
import { MAX_NAME_LENGTH } from '@shattersky/protocol';
import type { AccountModel } from '../account/account.ts';
import type { CommunityModel } from '../account/community.ts';
import {
  emptyChronicle,
  hasDailyFirstWin,
  hasDailyTrialBounty,
  todayKey,
  wardenLevelSummary,
  wardenPowerScore,
  type WardenChronicle,
} from '../game/chronicle.ts';
import type { OnlineKind } from '../game/lobby.ts';
import { emptyMasteryProgress, masterySummaryFor, type MasteryProgress } from '../game/mastery.ts';
import { PARAGON_IDS } from '../game/paragons.ts';
import type { RivalLevel, RivalPersonalityChoice } from '../game/settings.ts';
import { dailySkyTrialForDay } from '../game/sky-trials.ts';
import { BIOMES, type BiomeId } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { amount } from './format.ts';
import {
  CrownSunIcon,
  DustSparkIcon,
  MultiplayerIcon,
  PlayIcon,
  PowerBoltIcon,
  SeatEmblem,
  StarBadgeIcon,
  TrophyIcon,
} from './Icons.tsx';
import { Modal, RivalPersonalityPicker, RivalPicker, TimeLimitPicker } from './Menus.tsx';
import type { OnlineLobbyModel, OnlineModel, OnlineSeatModel } from './online.ts';

type OnlineTab = 'quick' | 'lobby' | 'practice' | 'community';

const KINDS: readonly { kind: OnlineKind; name: string; tag: string }[] = [
  { kind: 'duel', name: '1v1 Duel', tag: '2 Players' },
  { kind: 'freeForAll3', name: '3P Free-for-All', tag: '3 Players' },
  { kind: 'freeForAll4', name: '4P Free-for-All', tag: '4 Players' },
  { kind: 'teams', name: '2v2 Teams', tag: '4 Players' },
  { kind: 'expedition', name: '2P Co-op Expedition', tag: '5-Stage Bosses' },
];

const QUICK_KINDS: readonly { kind: OnlineKind; name: string; tag: string }[] = [
  { kind: 'duel', name: 'Quick Duel', tag: '1v1' },
  { kind: 'freeForAll4', name: 'Quick Free-for-All', tag: '4P' },
  { kind: 'teams', name: 'Quick 2v2', tag: '2v2' },
  { kind: 'expedition', name: 'Quick 2P Co-op', tag: 'Boss Run' },
];

function valueOf(event: Event): string {
  return event.target instanceof HTMLInputElement ? event.target.value : '';
}

function Seat({ seat, actions }: { seat: OnlineSeatModel; actions: UiActions }) {
  const notes: string[] = [];
  if (seat.you) notes.push('You');
  if (seat.verified === true) notes.push('Verified');
  if (seat.host) notes.push('Host');
  if (seat.away) notes.push('Offline');
  return (
    <li
      class={seat.kind === 'open' ? 'seat open' : seat.you ? 'seat you' : 'seat'}
      data-testid={`online-seat-${seat.seat}`}
    >
      <SeatEmblem seat={seat.seat} />
      <span class="who">{seat.name}</span>
      {notes.length === 0 ? null : <span class="dim small">{notes.join(' · ')}</span>}
      {seat.canTake ? (
        <button
          type="button"
          class="quiet"
          onClick={() => actions.takeOnlineSeat(seat.seat)}
          data-testid={`online-take-${seat.seat}`}
        >
          Take Seat
        </button>
      ) : null}
    </li>
  );
}

function Seats({ lobby, actions }: { lobby: OnlineLobbyModel; actions: UiActions }) {
  const sides = [...new Set(lobby.seats.map((seat) => seat.side))];
  return (
    <div data-testid="online-seats">
      {sides.map((side) => (
        <div key={side ?? 0}>
          {side === null ? null : <h3>Team {side}</h3>}
          <ul class="seats">
            {lobby.seats
              .filter((seat) => seat.side === side)
              .map((seat) => (
                <Seat key={seat.seat} seat={seat} actions={actions} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function CopyButton({ text, label, testid }: { text: string; label: string; testid: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = (): void => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <button type="button" class="quiet copy-btn" onClick={copy} data-testid={testid}>
      {copied ? 'Copied' : label}
    </button>
  );
}

function Lobby({ lobby, actions }: { lobby: OnlineLobbyModel; actions: UiActions }) {
  const spectatorCount = lobby.spectators ?? 0;
  return (
    <>
      <p class="code">
        Code <strong data-testid="online-code">{lobby.code}</strong>{' '}
        <CopyButton text={lobby.code} label="Copy" testid="online-copy-code" />
      </p>
      <div class="online-lobby-meta">
        <p class="dim" data-testid="online-kind">
          {lobby.title}
        </p>
        {spectatorCount > 0 || lobby.spectating === true ? (
          <span class="online-spectator-pill" data-testid="online-spectators">
            {lobby.spectating === true ? 'Spectating · ' : ''}
            {Math.max(1, spectatorCount)} Watching
          </span>
        ) : null}
      </div>
      <p class="dim small" data-testid="online-rules">
        {lobby.rulesSummary}
      </p>
      <Seats lobby={lobby} actions={actions} />
      <p data-testid="online-waiting">{lobby.waiting}</p>
      {lobby.link === null ? null : (
        <label class="link dim small">
          Invite
          <span class="link-row">
            <input
              type="text"
              readOnly
              value={lobby.link}
              onFocus={(event) => {
                if (event.target instanceof HTMLInputElement) event.target.select();
              }}
              data-testid="online-link"
            />
            <CopyButton text={lobby.link} label="Copy" testid="online-copy-link" />
          </span>
        </label>
      )}
      {lobby.spectateLink !== undefined && lobby.spectateLink !== null ? (
        <label class="link dim small">
          Spectate
          <span class="link-row">
            <input
              type="text"
              readOnly
              value={lobby.spectateLink}
              onFocus={(event) => {
                if (event.target instanceof HTMLInputElement) event.target.select();
              }}
              data-testid="online-spectate-link"
            />
            <CopyButton text={lobby.spectateLink} label="Copy" testid="online-copy-spectate-link" />
          </span>
        </label>
      ) : null}
      <div class="row">
        <button type="button" onClick={() => actions.closePanel()} data-testid="online-leave">
          Leave
        </button>
        {lobby.host ? (
          <button
            type="button"
            class="primary"
            onClick={() => actions.startOnline()}
            data-testid="online-start"
          >
            Start
          </button>
        ) : null}
      </div>
    </>
  );
}

function PracticePane({
  hasBlueprint,
  rivals,
  rivalPersonality,
  matchMinutes,
  expeditionBestStage,
  chronicle,
  actions,
}: {
  hasBlueprint: boolean;
  rivals: RivalLevel;
  rivalPersonality: RivalPersonalityChoice;
  matchMinutes: number;
  expeditionBestStage: number;
  chronicle: WardenChronicle;
  actions: UiActions;
}) {
  const day = todayKey();
  const dailyTrial = dailySkyTrialForDay(day);
  const trialBiome = BIOMES[dailyTrial.biome];
  const trialReady = hasDailyTrialBounty(chronicle, day);

  return (
    <div class="stack" data-testid="online-practice-pane">
      <div class="menu-grid staging-modes">
        <button
          type="button"
          class="primary"
          onClick={() => actions.playSkirmish()}
          data-testid="menu-skirmish"
        >
          1v1 Skirmish
          <small>vs AI</small>
        </button>
        <button
          type="button"
          onClick={() => actions.playFreeForAll()}
          data-testid="menu-free-for-all"
        >
          Free-for-All
          <small>4P vs AI</small>
        </button>
        <button type="button" onClick={() => actions.playTeamMatch()} data-testid="menu-team">
          2v2 Teams
          <small>Co-op vs AI</small>
        </button>
        <button
          type="button"
          onClick={() => actions.playProvingGround()}
          data-testid="menu-quick-raid"
        >
          Quick Raid
          <small>Proving Ground</small>
        </button>
      </div>

      <div class="row">
        <button
          type="button"
          onClick={() => {
            if (actions.playExpedition !== undefined) actions.playExpedition(false);
            else actions.playSkirmish();
          }}
          data-testid="menu-expedition-solo"
        >
          <PlayIcon /> Sky-Expedition
          {expeditionBestStage > 0 ? ` (S${expeditionBestStage})` : ''}
        </button>
        <button
          type="button"
          class={trialReady ? 'primary' : 'quiet'}
          onClick={() => actions.playDailyTrial?.()}
          title={`${dailyTrial.name} (${trialBiome.shortName})`}
          data-testid="menu-daily-trial"
        >
          <StarBadgeIcon /> Daily Trial
          <small>
            +{dailyTrial.bountyCrowns} <CrownSunIcon /> +{dailyTrial.bountyDust} <DustSparkIcon />
          </small>
        </button>
        <button
          type="button"
          class="quiet"
          disabled={!hasBlueprint}
          onClick={() => actions.raidBlueprint()}
          title={hasBlueprint ? 'Test-raid your saved Citadel' : 'Save a Citadel blueprint first'}
          data-testid="menu-raid-own"
        >
          Raid Citadel
        </button>
      </div>

      <RivalPicker rivals={rivals} actions={actions} />
      <RivalPersonalityPicker personality={rivalPersonality} actions={actions} />
      <TimeLimitPicker minutes={matchMinutes} actions={actions} prefix="menu" />
    </div>
  );
}

export function OnlinePanel({
  model,
  matchMinutes,
  chronicle = emptyChronicle(),
  mastery = emptyMasteryProgress(),
  hasBlueprint = false,
  rivals = 'novice',
  rivalPersonality = 'auto',
  expeditionBestStage = 0,
  community,
  account,
  citadelBiome,
  actions,
}: {
  model: OnlineModel;
  matchMinutes: number;
  chronicle?: WardenChronicle;
  mastery?: MasteryProgress;
  hasBlueprint?: boolean;
  rivals?: RivalLevel;
  rivalPersonality?: RivalPersonalityChoice;
  expeditionBestStage?: number;
  community?: CommunityModel;
  account?: AccountModel;
  citadelBiome?: BiomeId;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<OnlineTab>(() => (model.code !== '' ? 'lobby' : 'quick'));
  const lv = wardenLevelSummary(chronicle.xp);
  const topRank = Math.max(1, ...PARAGON_IDS.map((id) => masterySummaryFor(mastery, id).rank));
  const fleetPower = wardenPowerScore(chronicle, topRank);
  const firstWinReady = hasDailyFirstWin(chronicle, todayKey());

  return (
    <Modal title="Multiplayer" testid="online" wide onClose={() => actions.closePanel()}>
      <div class="online">
        <div class="online-bounty-banner tnum" data-testid="online-bounty-banner">
          <div class="online-bounty-meta">
            <strong>
              Lv.{lv.level} · <PowerBoltIcon /> {amount(fleetPower)}
            </strong>
            <span class="dim small">+20% Online Bonus · Gilded Key on Win</span>
          </div>
          {firstWinReady ? (
            <span class="online-first-win-pill" data-testid="online-first-win">
              2× First Win
            </span>
          ) : null}
        </div>

        {model.standIn ? (
          <p class="dim small" data-testid="online-stand-in">
            Offline stand-in lobby (Brindle)
          </p>
        ) : null}
        {model.error === null ? null : (
          <p class="bad" role="alert" data-testid="online-error">
            {model.error}
          </p>
        )}
        {model.busy ? (
          <p class="dim small" aria-live="polite" data-testid="online-busy">
            Connecting to match server…
          </p>
        ) : null}

        {model.lobby !== null ? (
          <Lobby lobby={model.lobby} actions={actions} />
        ) : (
          <>
            <div class="atlas-tabs" role="tablist" aria-label="Multiplayer modes">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'quick'}
                class={tab === 'quick' ? 'atlas-tab on' : 'atlas-tab'}
                onClick={() => setTab('quick')}
                data-testid="online-tab-quick"
              >
                <MultiplayerIcon />
                <span>Quick Match</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'lobby'}
                class={tab === 'lobby' ? 'atlas-tab on' : 'atlas-tab'}
                onClick={() => setTab('lobby')}
                data-testid="online-tab-lobby"
              >
                <span>Custom Lobby</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'practice'}
                class={tab === 'practice' ? 'atlas-tab on' : 'atlas-tab'}
                onClick={() => setTab('practice')}
                data-testid="online-tab-practice"
              >
                <span>Practice (vs AI)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'community'}
                class={tab === 'community' ? 'atlas-tab on' : 'atlas-tab'}
                onClick={() => {
                  setTab('community');
                  actions.openPanel('community');
                }}
                data-testid="menu-community"
              >
                <TrophyIcon />
                <span>Community</span>
              </button>
            </div>

            <div class="scroll">
              {tab === 'practice' ? (
                <PracticePane
                  hasBlueprint={hasBlueprint}
                  rivals={rivals}
                  rivalPersonality={rivalPersonality}
                  matchMinutes={matchMinutes}
                  expeditionBestStage={expeditionBestStage}
                  chronicle={chronicle}
                  actions={actions}
                />
              ) : !model.available ? (
                <div class="stack">
                  <p class="dim" data-testid="online-off">
                    Match server offline. Use Practice (vs AI) or preview the stand-in lobby.
                  </p>
                  <div class="row">
                    <button
                      type="button"
                      onClick={() => actions.tryOnlineStandIn()}
                      data-testid="online-try"
                    >
                      Stand-In Lobby
                    </button>
                    <button type="button" class="primary" onClick={() => setTab('practice')}>
                      Practice (vs AI)
                    </button>
                  </div>
                </div>
              ) : tab === 'quick' ? (
                <div class="stack">
                  {model.server === null ? null : (
                    <p
                      class={model.server.bad ? 'bad small' : 'dim small'}
                      aria-live="polite"
                      data-testid="online-server"
                    >
                      {model.server.text}
                    </p>
                  )}
                  <label class="name">
                    Warden Name
                    <input
                      type="text"
                      value={model.name}
                      maxLength={MAX_NAME_LENGTH}
                      placeholder="Warden"
                      autocomplete="off"
                      spellcheck={false}
                      onInput={(event) => actions.setOnlineName(valueOf(event))}
                      data-testid="online-name"
                    />
                  </label>
                  {model.comeBack === null ? null : (
                    <button
                      type="button"
                      class="primary back"
                      disabled={model.busy}
                      onClick={() => actions.comeBackOnline()}
                      data-testid="online-come-back"
                    >
                      Rejoin {model.comeBack}
                    </button>
                  )}
                  {model.hasBlueprint === true ? (
                    <p class="dim small" data-testid="online-blueprint">
                      Blueprint ready
                    </p>
                  ) : null}
                  <div class="menu-grid">
                    {QUICK_KINDS.map((entry) => (
                      <button
                        key={entry.kind}
                        type="button"
                        class={entry.kind === 'duel' ? 'primary' : undefined}
                        disabled={model.busy}
                        onClick={() => actions.quickMatchOnline(entry.kind)}
                        data-testid={`online-quick-${entry.kind}`}
                      >
                        {entry.name}
                        <small>{entry.tag}</small>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div class="stack">
                  <label class="name">
                    Warden Name
                    <input
                      type="text"
                      value={model.name}
                      maxLength={MAX_NAME_LENGTH}
                      placeholder="Warden"
                      autocomplete="off"
                      spellcheck={false}
                      onInput={(event) => actions.setOnlineName(valueOf(event))}
                      data-testid="online-name"
                    />
                  </label>
                  <form
                    class="join"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (model.canJoin && !model.busy) actions.joinOnline();
                    }}
                  >
                    <input
                      type="text"
                      value={model.code}
                      placeholder="Match code"
                      aria-label="Match code"
                      autocomplete="off"
                      autocapitalize="characters"
                      spellcheck={false}
                      onInput={(event) => actions.setOnlineCode(valueOf(event))}
                      data-testid="online-code-input"
                    />
                    <button
                      type="submit"
                      disabled={!model.canJoin || model.busy}
                      data-testid="online-join"
                    >
                      Join
                    </button>
                    <button
                      type="button"
                      class="quiet"
                      disabled={!model.canJoin || model.busy}
                      onClick={() => actions.spectateOnline?.(model.code)}
                      data-testid="online-spectate"
                    >
                      Spectate
                    </button>
                  </form>
                  <TimeLimitPicker minutes={matchMinutes} actions={actions} prefix="online" />
                  <div class="menu-grid">
                    {KINDS.map((entry) => (
                      <button
                        key={entry.kind}
                        type="button"
                        disabled={model.busy}
                        onClick={() => actions.createOnline(entry.kind)}
                        data-testid={`online-create-${entry.kind}`}
                      >
                        {entry.name}
                        <small>{entry.tag}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Keep unused prop refs cleanly typed for future embedded community view */}
            {community === undefined && account === undefined && citadelBiome === undefined
              ? null
              : null}

            <div class="row">
              <button
                type="button"
                class="primary"
                onClick={() => actions.closePanel()}
                data-testid="close-panel"
              >
                {model.busy ? 'Cancel' : 'Done'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
