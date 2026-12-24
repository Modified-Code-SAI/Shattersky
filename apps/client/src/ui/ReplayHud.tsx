/**
 * The replay of a raid, watched after the match: who raided whom, the raid's
 * clock and score as it plays, and the way back to the scoreboard.
 *
 * There is nothing to hold here. The watcher moves the camera and that is all.
 */
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { clock } from './format.ts';
import { SIGIL_NAMES } from './model.ts';
import { Names } from './names.ts';
import { END_TITLES, Loot, Sigils } from './RaidHud.tsx';
import { raidInWords, type ReplayModel } from './replay.ts';

export function ReplayHud({ model, actions }: { model: ReplayModel; actions: UiActions }) {
  const ended = model.phase === 'ended';
  const phase = model.phase === 'scout' ? 'Scout' : 'Assault';
  const names = useContext(Names);
  const pct =
    model.destructible > 0
      ? Math.min(100, Math.round((model.destroyed / model.destructible) * 100))
      : 0;
  return (
    <>
      <section class="panel raid replay" aria-label="Replay of a raid" data-testid="replay">
        <p class="what" data-testid="replay-what">
          <span class="tag">Replay</span>
          {raidInWords(model, names)}
        </p>
        <div class="clock" data-testid="replay-clock">
          {ended ? 'Raid over' : `${phase} ${clock(model.secondsLeft)}`}
        </div>
        <div class="progress">
          <span class="replay-progress-copy">
            <span data-testid="replay-destroyed">
              {model.destroyed} of {model.destructible} destroyed
            </span>{' '}
            <span class="replay-pct tabular" data-testid="replay-pct">
              ({pct}%)
            </span>
          </span>
          <Sigils earned={model.sigils} />
        </div>
        <div
          class={`raid-meter${pct >= 100 ? ' ruin' : pct >= 50 ? ' breached' : ''}`}
          aria-hidden="true"
          title={`${pct}% destruction — 50% earns Breach`}
        >
          <span class="raid-meter-fill" style={{ width: `${pct}%` }} />
          <span class="breach-mark" />
        </div>
        <Loot loot={model.loot} />
        {model.startTick !== undefined &&
        model.endTick !== undefined &&
        model.endTick > model.startTick ? (
          <div class="replay-scrubber" data-testid="replay-scrubber">
            <input
              type="range"
              min={model.startTick}
              max={model.endTick}
              step={20}
              value={Math.min(
                model.endTick,
                Math.max(model.startTick, model.currentTick ?? model.startTick),
              )}
              aria-label="Replay timeline"
              onInput={(event) => actions.seekReplay?.(Number(event.currentTarget.value))}
            />
            <div class="replay-scrubber-meta">
              <span>
                {clock(Math.floor(((model.currentTick ?? model.startTick) - model.startTick) / 20))}
              </span>
              <span>{clock(Math.floor((model.endTick - model.startTick) / 20))}</span>
            </div>
          </div>
        ) : null}
        {ended ? null : (
          <div class="row">
            <button
              type="button"
              onClick={() => actions.toggleReplay()}
              data-testid="replay-pause"
              aria-pressed={model.paused}
            >
              {model.paused ? 'Play' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => actions.speedUpReplay()}
              data-testid="replay-speed"
              title="How fast the replay plays. Click to change it."
            >
              Speed ×{model.speed}
            </button>
            <button type="button" onClick={() => actions.leaveReplay()} data-testid="replay-leave">
              Back to the scoreboard
            </button>
          </div>
        )}
      </section>

      {ended ? (
        <section class="panel result" data-testid="replay-result" aria-label="How the raid ended">
          <CornerFiligree variant="ceremony" />
          <span class="result-kicker">Raid Replay</span>
          <h2>{model.endReason === null ? 'Raid over' : END_TITLES[model.endReason]}</h2>
          <BrassCrest className="result-crest" />
          <div class="earned">
            <Sigils earned={model.sigils} />
          </div>
          <p>
            {model.sigils.length === 0
              ? 'No Sigils earned.'
              : `Sigils earned: ${model.sigils.map((sigil) => SIGIL_NAMES[sigil]).join(', ')}.`}
          </p>
          <p class="dim">
            {model.destroyed} of {model.destructible} structures destroyed ({pct}%).
          </p>
          <div class="row">
            <button
              type="button"
              class="primary"
              onClick={() => actions.leaveReplay()}
              data-testid="replay-done"
            >
              Back to the scoreboard
            </button>
            <button
              type="button"
              onClick={() => actions.watchBestRaid()}
              data-testid="replay-again"
            >
              Watch it again
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}
