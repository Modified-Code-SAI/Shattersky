/**
 * What is on screen while the player looks at a partner's stronghold that is
 * raided: how the raid there is going, the way home, and the player's own
 * three Warden powers to help with.
 */
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { WardenCard } from './BuildHud.tsx';
import type { AidModel } from './defense.ts';
import { clock } from './format.ts';
import { SeatEmblem } from './Icons.tsx';
import { Names, seatName } from './names.ts';

export function AidHud({ model, actions }: { model: AidModel; actions: UiActions }) {
  const phase = model.phase === 'scout' ? 'Scouted' : 'Under raid';
  const names = useContext(Names);
  const raiders = model.raiders.map((seat) => seatName(seat, names)).join(' and ');
  return (
    <>
      <section class="panel raid aid" aria-label="Your partner's stronghold" data-testid="aid">
        <p class="what">
          <SeatEmblem seat={model.seat} />
          Your partner's stronghold
        </p>
        <div class="clock" data-testid="aid-clock">
          {phase} {clock(model.secondsLeft)}
        </div>
        <div class="progress">
          <span data-testid="aid-fallen">
            {model.destroyed} of {model.destructible} buildings fallen
          </span>
          <span data-testid="aid-raiders">By {raiders}</span>
        </div>
        <button
          type="button"
          class="home"
          onClick={() => actions.goHome()}
          data-testid="aid-home"
          title="Go back to your own stronghold"
        >
          {model.homeKey === '' ? null : <span class="key">{model.homeKey}</span>}
          Back to your stronghold
        </button>
      </section>

      <section class="panel deck aid" aria-label="Your Warden powers">
        <p class="hint" data-testid="hint">
          {model.hint}
        </p>
        <div class="cards">
          <div class="powers" role="group" aria-label="Warden powers">
            {model.powers.map((power) => (
              <WardenCard key={power.id} power={power} actions={actions} />
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
