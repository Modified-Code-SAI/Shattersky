/**
 * Compact 2v2 Team Communications HUD: 4 one-click tactical callouts,
 * click-to-ping mode selector (`G` or `Alt + click`), and a collapsible
 * team-only chat drawer.
 */
import type { TeamPingKind } from '@shattersky/protocol';
import { useContext, useRef, useState } from 'preact/hooks';
import { QUICK_CALLOUTS } from '../game/team-comms.ts';
import type { UiActions } from './actions.ts';
import type { TeamCommsModel } from './model.ts';
import { Names, seatName } from './names.ts';

const PING_OPTIONS: readonly { readonly kind: TeamPingKind; readonly label: string }[] = [
  { kind: 'attack', label: 'Attack' },
  { kind: 'defend', label: 'Defend' },
  { kind: 'rally', label: 'Rally' },
  { kind: 'warning', label: 'Warn' },
];

export function TeamComms({ model, actions }: { model: TeamCommsModel; actions: UiActions }) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const names = useContext(Names);

  if (!model.hasPartner) return null;

  const submitChat = (event: Event) => {
    event.preventDefault();
    const text = draft.trim();
    if (text.length === 0) return;
    actions.sendTeamChat?.(text);
    setDraft('');
  };

  return (
    <section
      class={model.open ? 'panel team-comms open' : 'panel team-comms'}
      aria-label="Team communications"
      data-testid="team-comms"
    >
      <div class="team-comms-bar">
        <button
          type="button"
          class={model.pingMode !== null ? 'ping-toggle active' : 'ping-toggle'}
          onClick={() => actions.setTeamPingMode?.(model.pingMode === null ? 'attack' : null)}
          data-testid="team-ping-toggle"
          title="Drop a 3D tactical map ping (G or Alt + click on the island)"
        >
          <span class="key">G</span>
          {model.pingMode === null ? 'Ping' : `Ping: ${model.pingMode}`}
        </button>
        {QUICK_CALLOUTS.map((callout) => (
          <button
            key={callout.id}
            type="button"
            class="quiet callout-btn"
            onClick={() => actions.sendQuickCallout?.(callout.id)}
            data-testid={`callout-${callout.id}`}
            title={`Send "${callout.text}" and ping your partner`}
          >
            {callout.label}
          </button>
        ))}
        <button
          type="button"
          class={model.open ? 'quiet chat-toggle active' : 'quiet chat-toggle'}
          onClick={() => actions.toggleTeamComms?.()}
          data-testid="team-chat-toggle"
          aria-expanded={model.open}
          title="Open or close team-only chat"
        >
          Chat{model.unread > 0 ? ` (${model.unread})` : ''}
        </button>
      </div>

      {model.pingMode === null ? null : (
        <div class="team-ping-kinds" role="group" aria-label="Ping type">
          {PING_OPTIONS.map((opt) => (
            <button
              key={opt.kind}
              type="button"
              class={
                model.pingMode === opt.kind
                  ? `ping-kind ${opt.kind} active`
                  : `ping-kind ${opt.kind}`
              }
              onClick={() => actions.setTeamPingMode?.(opt.kind)}
              data-testid={`ping-kind-${opt.kind}`}
            >
              {opt.label}
            </button>
          ))}
          <span class="dim small">Click the island to ping · Right click cancels</span>
        </div>
      )}

      {model.open ? (
        <div class="team-chat-drawer" data-testid="team-chat-drawer">
          <ul class="team-chat-log" aria-live="polite" data-testid="team-chat-log">
            {model.messages.length === 0 ? (
              <li class="dim small">Team chat is private to you and your partner.</li>
            ) : (
              model.messages.map((entry) => (
                <li key={entry.id} class={entry.sender === model.localPlayer ? 'mine' : 'partner'}>
                  <strong>
                    {entry.sender === model.localPlayer
                      ? 'You'
                      : names === null
                        ? 'Partner'
                        : seatName(entry.sender, names)}
                    :
                  </strong>{' '}
                  <span>{entry.text}</span>
                </li>
              ))
            )}
          </ul>
          <form class="team-chat-form" onSubmit={submitChat}>
            <input
              ref={inputRef}
              type="text"
              maxLength={160}
              placeholder="Message your partner…"
              value={draft}
              onInput={(event) => setDraft(event.currentTarget.value)}
              data-testid="team-chat-input"
              aria-label="Team chat message"
            />
            <button type="submit" class="primary" data-testid="team-chat-send">
              Send
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
