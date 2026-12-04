/**
 * The call home: a marker at the edge of the screen while the player looks at
 * another island and their own stronghold is raided, with a small live map
 * of it. A click on it, or its key, brings them home to defend it.
 */
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import type { HomeCallModel } from './defense.ts';
import { clock } from './format.ts';
import { HomeMap } from './HomeMap.tsx';
import { Names, seatName } from './names.ts';

export function HomeCall({ call, actions }: { call: HomeCallModel; actions: UiActions }) {
  const names = useContext(Names);
  const phase = call.phase === 'scout' ? 'Assault in' : 'Raid ends in';
  const raiders =
    call.attackers.length === 0
      ? null
      : call.attackers.map((seat) => seatName(seat, names)).join(' & ');
  return (
    <button
      type="button"
      class={`panel call ${call.phase}`}
      onClick={() => actions.goHome()}
      data-testid="home-call"
      title="Go to your stronghold and defend it"
    >
      <strong>{call.title}</strong>
      {raiders === null ? null : (
        <span class="who" data-testid="home-call-who">
          {call.phase === 'scout' ? `Scouted by ${raiders}` : `Raided by ${raiders}`}
        </span>
      )}
      <span class="dim" data-testid="home-call-clock">
        {phase} {clock(call.secondsLeft)}
        {call.phase === 'assault'
          ? ` · ${call.destroyed} of ${call.destructible} buildings fallen`
          : ''}
      </span>
      {call.readiness === null ? null : (
        <span class="ready-note" data-testid="home-call-ready">
          {call.readiness}
        </span>
      )}
      {call.map === null ? null : <HomeMap map={call.map} />}
      <span class="go">
        {call.key === '' ? null : <span class="key">{call.key}</span>}
        Go home to defend it
      </span>
    </button>
  );
}
