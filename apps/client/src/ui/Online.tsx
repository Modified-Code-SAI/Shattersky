/**
 * The "Play online" window: the Warden's name, making a match or joining one
 * by its code, and the lobby with its seats until the match starts.
 */
import { useEffect, useState } from 'preact/hooks';
import { MAX_NAME_LENGTH } from '@shattersky/protocol';
import {
  emptyChronicle,
  hasDailyFirstWin,
  todayKey,
  wardenLevelSummary,
  wardenPowerScore,
  type WardenChronicle,
} from '../game/chronicle.ts';
import type { OnlineKind } from '../game/lobby.ts';
import { emptyMasteryProgress, masterySummaryFor, type MasteryProgress } from '../game/mastery.ts';
import { PARAGON_IDS } from '../game/paragons.ts';
import type { UiActions } from './actions.ts';
import { amount } from './format.ts';
import { SeatEmblem } from './Icons.tsx';
import { Modal, TimeLimitPicker } from './Menus.tsx';
import type { OnlineLobbyModel, OnlineModel, OnlineSeatModel } from './online.ts';

/** The matches that can be made, as the window offers them. The duel comes first. */
const KINDS: readonly { kind: OnlineKind; name: string; note: string }[] = [
  { kind: 'duel', name: 'A duel', note: 'You and one other Warden' },
  { kind: 'freeForAll3', name: 'A free-for-all of three', note: 'Everyone raids everyone' },
  { kind: 'freeForAll4', name: 'A free-for-all of four', note: 'Everyone raids everyone' },
  { kind: 'teams', name: 'A team match', note: 'Two against two' },
  {
    kind: 'expedition',
    name: '2P Co-op Sky-Expedition',
    note: 'Two Wardens vs 5-Stage Boss Titans & Relics',
  },
];

/** Modes offered in the one-click Quick match queue. */
const QUICK_KINDS: readonly { kind: OnlineKind; name: string; note: string }[] = [
  { kind: 'duel', name: 'Quick duel', note: '1v1 · auto-pairs or starts shortly' },
  { kind: 'freeForAll4', name: 'Quick free-for-all', note: '4 Wardens · open seats filled' },
  { kind: 'teams', name: 'Quick 2v2 teams', note: 'Two against two' },
  {
    kind: 'expedition',
    name: 'Quick 2P Co-op Expedition',
    note: 'Pair up for a 5-stage Boss run',
  },
];

function valueOf(event: Event): string {
  return event.target instanceof HTMLInputElement ? event.target.value : '';
}

function Seat({ seat, actions }: { seat: OnlineSeatModel; actions: UiActions }) {
  const notes: string[] = [];
  if (seat.you) notes.push('you');
  if (seat.verified === true) notes.push('verified');
  if (seat.host) notes.push('starts the match');
  if (seat.away) notes.push('line lost');
  return (
    <li
      class={seat.kind === 'open' ? 'seat open' : seat.you ? 'seat you' : 'seat'}
      data-testid={`online-seat-${seat.seat}`}
    >
      <SeatEmblem seat={seat.seat} />
      <span class="who">{seat.name}</span>
      {notes.length === 0 ? null : <span class="dim small">{notes.join(', ')}</span>}
      {seat.canTake ? (
        <button
          type="button"
          class="quiet"
          onClick={() => actions.takeOnlineSeat(seat.seat)}
          data-testid={`online-take-${seat.seat}`}
        >
          Sit here
        </button>
      ) : null}
    </li>
  );
}

/** The seats, in a team match one side under the other. */
function Seats({ lobby, actions }: { lobby: OnlineLobbyModel; actions: UiActions }) {
  const sides = [...new Set(lobby.seats.map((seat) => seat.side))];
  return (
    <div data-testid="online-seats">
      {sides.map((side) => (
        <div key={side ?? 0}>
          {side === null ? null : <h3>Side {side}</h3>}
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
        Match code <strong data-testid="online-code">{lobby.code}</strong>{' '}
        <CopyButton text={lobby.code} label="Copy code" testid="online-copy-code" />
      </p>
      <div class="online-lobby-meta">
        <p class="dim" data-testid="online-kind">
          {lobby.title}
        </p>
        {spectatorCount > 0 || lobby.spectating === true ? (
          <span class="online-spectator-pill" data-testid="online-spectators">
            {lobby.spectating === true ? 'Spectating · ' : ''}
            {Math.max(1, spectatorCount)}{' '}
            {Math.max(1, spectatorCount) === 1 ? 'Spectator' : 'Spectators'}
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
          Invite link (?join={lobby.code})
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
            <CopyButton text={lobby.link} label="Copy Invite Link" testid="online-copy-link" />
          </span>
        </label>
      )}
      {lobby.spectateLink !== undefined && lobby.spectateLink !== null ? (
        <label class="link dim small">
          Spectate link (?spectate={lobby.code})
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
            <CopyButton
              text={lobby.spectateLink}
              label="Copy Spectate Link"
              testid="online-copy-spectate-link"
            />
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
            Start the match
          </button>
        ) : null}
      </div>
    </>
  );
}

function Door({
  model,
  matchMinutes,
  actions,
}: {
  model: OnlineModel;
  matchMinutes: number;
  actions: UiActions;
}) {
  return (
    <>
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
        Your name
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
          Go back to match {model.comeBack}
        </button>
      )}
      {model.hasBlueprint === true ? (
        <p class="dim small" data-testid="online-blueprint">
          Saved stronghold blueprint ready — press Build next once the match begins.
        </p>
      ) : null}
      <h3>Quick match</h3>
      <div class="stack">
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
            <small>{entry.note}</small>
          </button>
        ))}
      </div>
      <h3>Join or spectate a match</h3>
      {/* No length is set on the code: a code pasted with a dash or a space is tidied, not cut. */}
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
          placeholder="Code"
          aria-label="The code of the match"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck={false}
          onInput={(event) => actions.setOnlineCode(valueOf(event))}
          data-testid="online-code-input"
        />
        <button type="submit" disabled={!model.canJoin || model.busy} data-testid="online-join">
          Join
        </button>
        <button
          type="button"
          class="quiet"
          disabled={!model.canJoin || model.busy}
          onClick={() => actions.spectateOnline?.(model.code)}
          data-testid="online-spectate"
          title="Watch this lobby or live match as a read-only spectator"
        >
          Spectate
        </button>
      </form>
      <h3>Make a match</h3>
      <TimeLimitPicker minutes={matchMinutes} actions={actions} prefix="online" />
      <div class="stack">
        {KINDS.map((entry) => (
          <button
            key={entry.kind}
            type="button"
            disabled={model.busy}
            onClick={() => actions.createOnline(entry.kind)}
            data-testid={`online-create-${entry.kind}`}
          >
            {entry.name}
            <small>{entry.note}</small>
          </button>
        ))}
      </div>
      <div class="row">
        <button type="button" onClick={() => actions.closePanel()} data-testid="close-panel">
          {model.busy ? 'Give up' : 'Close'}
        </button>
      </div>
    </>
  );
}

export function OnlinePanel({
  model,
  matchMinutes,
  chronicle = emptyChronicle(),
  mastery = emptyMasteryProgress(),
  actions,
}: {
  model: OnlineModel;
  matchMinutes: number;
  chronicle?: WardenChronicle;
  mastery?: MasteryProgress;
  actions: UiActions;
}) {
  const lv = wardenLevelSummary(chronicle.xp);
  const topRank = Math.max(1, ...PARAGON_IDS.map((id) => masterySummaryFor(mastery, id).rank));
  const fleetPower = wardenPowerScore(chronicle, topRank);
  const firstWinReady = hasDailyFirstWin(chronicle, todayKey());
  return (
    <Modal
      title="Play online"
      kicker="Live Matchmaking & Co-op"
      testid="online"
      onClose={() => actions.closePanel()}
    >
      <div class="online">
        <div class="online-bounty-banner" data-testid="online-bounty-banner">
          <div class="online-bounty-meta">
            <strong>
              Warden Lv. {lv.level} · ⚡ {amount(fleetPower)} Fleet Power
            </strong>
            <span class="dim small">+20% Online Match Bounty · +1 Gilded Vault Key on Victory</span>
          </div>
          {firstWinReady ? (
            <span class="online-first-win-pill" data-testid="online-first-win">
              2× First Win Ready
            </span>
          ) : null}
        </div>
        {model.standIn ? (
          <p class="dim small" data-testid="online-stand-in">
            This is a stand-in inside the page, with no other people. A Warden called Brindle fills
            the other seats and does nothing.
          </p>
        ) : null}
        {model.error === null ? null : (
          <p class="bad" role="alert" data-testid="online-error">
            {model.error}
          </p>
        )}
        {model.busy ? (
          <p class="dim" aria-live="polite" data-testid="online-busy">
            Calling the match server. After a quiet spell it takes a few seconds to wake.
          </p>
        ) : null}
        {!model.available ? (
          <>
            <p data-testid="online-off">
              This game has no match server to call. Matches with other people start here when it
              has one.
            </p>
            <div class="row">
              <button
                type="button"
                onClick={() => actions.tryOnlineStandIn()}
                data-testid="online-try"
              >
                See the lobby with a stand-in
              </button>
              <button
                type="button"
                class="primary"
                onClick={() => actions.closePanel()}
                data-testid="close-panel"
              >
                Close
              </button>
            </div>
          </>
        ) : model.lobby !== null ? (
          <Lobby lobby={model.lobby} actions={actions} />
        ) : (
          <Door model={model} matchMinutes={matchMinutes} actions={actions} />
        )}
      </div>
    </Modal>
  );
}
