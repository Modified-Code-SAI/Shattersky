/**
 * What is on screen while the player visits or defends a partner's stronghold:
 * peaceful island inspection, or full active defense with Warden powers,
 * Champion deployment & steering/powers, reinforcement squads (35% cap), and Recall.
 */
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { WardenCard } from './BuildHud.tsx';
import type { AidModel } from './defense.ts';
import { clock, hpTone } from './format.ts';
import { SeatEmblem } from './Icons.tsx';
import { Names, seatName } from './names.ts';
import { Portrait } from './Portrait.tsx';
import { PowerCard } from './RaidHud.tsx';

export function AidHud({ model, actions }: { model: AidModel; actions: UiActions }) {
  const names = useContext(Names);
  const peace = model.phase === 'peace';
  const phase = model.phase === 'scout' ? 'Scouted' : 'Under raid';
  const raiders = model.raiders.map((seat) => seatName(seat, names)).join(' and ');
  const paragon = model.paragon ?? null;
  const squads = model.squads ?? [];
  const cap = model.reinforceCap;

  return (
    <>
      <section class="panel raid aid" aria-label="Your partner's stronghold" data-testid="aid">
        <p class="what">
          <SeatEmblem seat={model.seat} />
          Your partner's stronghold
        </p>
        {peace ? (
          <div class="clock" data-testid="aid-clock">
            At peace · Visiting
          </div>
        ) : (
          <>
            <div class="clock" data-testid="aid-clock">
              {phase} {clock(model.secondsLeft)}
            </div>
            <div class="progress">
              <span data-testid="aid-fallen">
                {model.destroyed} of {model.destructible} buildings fallen
              </span>
              <span data-testid="aid-raiders">By {raiders}</span>
            </div>
          </>
        )}
        <div class="row">
          {model.canRecall ? (
            <button
              type="button"
              class="retreat"
              onClick={() => actions.recallAid?.()}
              data-testid="aid-recall"
              title="Recall your Champion and reinforcement squads back to your own stronghold"
            >
              Recall Aid
            </button>
          ) : null}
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
        </div>
      </section>

      <section class="panel deck aid" aria-label="Partner aid controls">
        <p class="hint" data-testid="hint">
          {model.hint}
        </p>
        {peace ? null : (
          <div class="cards">
            <div class="powers" role="group" aria-label="Warden powers">
              {model.powers.map((power) => (
                <WardenCard key={power.id} power={power} actions={actions} />
              ))}
            </div>

            {paragon === null ? null : (
              <div class="paragon" aria-label="Aid with your Champion">
                <button
                  type="button"
                  class={`card hero${paragon.selected ? ' selected' : ''}`}
                  disabled={paragon.state !== 'ready'}
                  onClick={() => actions.aidArmParagon?.()}
                  data-testid="aid-paragon"
                  title={
                    paragon.state === 'ready'
                      ? `Deploy ${paragon.name} to defend your partner's island`
                      : paragon.state === 'aiding'
                        ? `${paragon.name} is defending! Right click to steer.`
                        : paragon.state === 'fallen'
                          ? `${paragon.name} revives in ${paragon.revivesIn}s`
                          : `${paragon.name} is away`
                  }
                >
                  <Portrait id={paragon.type} />
                  <span class="name">{paragon.name}</span>
                  <span class="role">
                    {paragon.state === 'ready'
                      ? 'Deploy to aid'
                      : paragon.state === 'aiding'
                        ? `${paragon.hp}/${paragon.maxHp}`
                        : paragon.state === 'fallen'
                          ? `Revives ${paragon.revivesIn}s`
                          : 'Away'}
                  </span>
                  {paragon.state === 'aiding' ? (
                    <div
                      class={`hp-meter ${hpTone(paragon.hp / Math.max(1, paragon.maxHp))}`}
                      aria-hidden="true"
                    >
                      <Bar share={paragon.hp / Math.max(1, paragon.maxHp)} />
                    </div>
                  ) : null}
                </button>
                {paragon.state === 'aiding' ? (
                  <div class="powers">
                    {paragon.powers.map((power, slot) => (
                      <PowerCard
                        key={power.id}
                        power={power}
                        onPick={() => actions.aidPickPower?.(slot as 0 | 1 | 2)}
                        testid={`aid-power-${slot + 1}`}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            )}

            {squads.length === 0 ? null : (
              <div class="squads aid-squads" role="group" aria-label="Reinforcement squads">
                {cap !== undefined ? (
                  <span
                    class="dim small aid-cap"
                    data-testid="aid-cap"
                    title="You can deploy up to 35% of your army capacity to defend your partner"
                  >
                    Reinforce {cap.used}/{cap.max}
                  </span>
                ) : null}
                {squads.map((squad) => (
                  <button
                    key={squad.unitType}
                    type="button"
                    class={squad.selected ? 'card squad selected' : 'card squad'}
                    disabled={!squad.ready}
                    onClick={() => actions.aidArmSquad?.(squad.unitType)}
                    data-testid={`aid-squad-${squad.unitType}`}
                    title={`Drop a ${squad.name} squad to defend your partner's island`}
                  >
                    <Portrait id={squad.unitType} />
                    <span class="name">{squad.name}</span>
                    <span class="role">Reinforce</span>
                    <span class="count">×{squad.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
