/**
 * The interface over the scene, in plain HTML. A stand-in with just enough to
 * play the placeholder raid and to see that the simulation is running.
 */
import { SIGILS, type RaidEndReason, type Sigil } from '@shattersky/protocol';
import type { HudModel } from './model.ts';

export interface HudActions {
  select(unitType: string): void;
  restart(): void;
}

export const SIGIL_NAMES: Record<Sigil, string> = {
  breach: 'Breach',
  heartfall: 'Heartfall',
  ruin: 'Ruin',
};

const END_TITLES: Record<RaidEndReason, string> = {
  ruin: 'Ruin!',
  timeUp: 'Time is up',
  noRaiders: 'The raid is spent',
  retreat: 'Retreat',
};

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function hex(value: number): string {
  return value.toString(16).toUpperCase().padStart(8, '0');
}

export function Hud({ model, actions }: { model: HudModel; actions: HudActions }) {
  const ended = model.phase === 'ended';
  const squadsLeft = model.squads.some((squad) => squad.count > 0);
  return (
    <>
      <header class="panel title">
        <h1>Shattersky</h1>
        <p>Foundations build. Every shape here is a stand-in.</p>
      </header>

      <section class="panel raid" aria-label="Raid status">
        <div class="clock" data-testid="clock">
          {ended ? 'Raid over' : `Assault ${clock(model.secondsLeft)}`}
        </div>
        <div class="progress">
          <span data-testid="destroyed">
            {model.destroyed} of {model.destructible} destroyed
          </span>
          <span class="sigils" aria-label="Sigils earned">
            {SIGILS.map((sigil) => (
              <span
                key={sigil}
                class={model.sigils.includes(sigil) ? 'sigil earned' : 'sigil'}
                title={SIGIL_NAMES[sigil]}
              >
                ◆
              </span>
            ))}
          </span>
        </div>
      </section>

      <aside class="panel debug" aria-label="Technical readout">
        <dl>
          <dt>Renderer</dt>
          <dd data-testid="backend">{model.backend}</dd>
          <dt>Tick</dt>
          <dd data-testid="tick">{model.tick}</dd>
          <dt>Checksum</dt>
          <dd data-testid="checksum">{hex(model.checksum)}</dd>
          <dt>Self-check</dt>
          <dd data-testid="selfcheck" data-ok={String(model.selfCheck)}>
            {model.selfCheck === null ? 'running' : model.selfCheck ? 'passed' : 'FAILED'}
          </dd>
          <dt>Units</dt>
          <dd data-testid="units">{model.units}</dd>
          <dt>Frames</dt>
          <dd>{model.framesPerSecond} a second</dd>
        </dl>
      </aside>

      <section class="panel log" aria-label="What just happened">
        <ul data-testid="log">
          {model.log.map((line, i) => (
            <li key={`${model.log.length}-${i}`}>{line}</li>
          ))}
        </ul>
      </section>

      {ended ? (
        <section class="panel result" data-testid="result">
          <h2>{model.endReason === null ? 'Raid over' : END_TITLES[model.endReason]}</h2>
          <p>
            {model.sigils.length === 0
              ? 'No Sigils earned.'
              : `Sigils earned: ${model.sigils.map((sigil) => SIGIL_NAMES[sigil]).join(', ')}.`}
          </p>
          <button type="button" onClick={() => actions.restart()} data-testid="restart">
            Raid again
          </button>
        </section>
      ) : (
        <section class="panel tray" aria-label="Your squads">
          <p class="hint">
            {model.autoplay
              ? squadsLeft
                ? 'This raid is playing itself. Pick a squad to take over.'
                : 'This raid is playing itself. A new one starts when it ends.'
              : squadsLeft
                ? model.selected === null
                  ? 'Pick a squad, then click the sandy ring to land it.'
                  : 'Click the sandy ring around the island to land the squad.'
                : 'All squads have landed. They fight on their own.'}
          </p>
          <div class="squads">
            {model.squads.map((squad, i) => (
              <button
                type="button"
                key={squad.unitType}
                class={model.selected === squad.unitType ? 'squad selected' : 'squad'}
                disabled={squad.count === 0}
                onClick={() => actions.select(squad.unitType)}
                data-testid={`squad-${squad.unitType}`}
              >
                <span class="key">{i + 1}</span>
                <span class="name">{squad.name}</span>
                <span class="role">{squad.role}</span>
                <span class="count">×{squad.count}</span>
              </button>
            ))}
          </div>
          <p class="controls">Drag to turn the camera. Scroll to zoom. R starts again.</p>
        </section>
      )}
    </>
  );
}
