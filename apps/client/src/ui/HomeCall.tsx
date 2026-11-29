/**
 * The call home: a marker at the edge of the screen while the player looks at
 * another island and their own stronghold is raided, with a small live map
 * of it. A click on it, or its key, brings them home to defend it.
 */
import type { UiActions } from './actions.ts';
import type { HomeCallModel } from './defense.ts';
import { clock } from './format.ts';
import { HomeMap } from './HomeMap.tsx';

export function HomeCall({ call, actions }: { call: HomeCallModel; actions: UiActions }) {
  const phase = call.phase === 'scout' ? 'Assault in' : 'Raid ends in';
  return (
    <button
      type="button"
      class={`panel call ${call.phase}`}
      onClick={() => actions.goHome()}
      data-testid="home-call"
      title="Go to your stronghold and defend it"
    >
      <strong>{call.title}</strong>
      <span class="dim" data-testid="home-call-clock">
        {phase} {clock(call.secondsLeft)}
        {call.phase === 'assault'
          ? ` · ${call.destroyed} of ${call.destructible} buildings fallen`
          : ''}
      </span>
      {call.map === null ? null : <HomeMap map={call.map} />}
      <span class="go">
        {call.key === '' ? null : <span class="key">{call.key}</span>}
        Go home to defend it
      </span>
    </button>
  );
}
