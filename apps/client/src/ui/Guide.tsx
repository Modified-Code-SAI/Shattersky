/**
 * The guide, in the corner of the screen in every match: the step in hand,
 * how to take it, and how far along the Warden is. A switch in Settings puts
 * it away and brings it back.
 *
 * It has no "next" button. The match itself ticks a step off, so the guide
 * always says what the game is waiting for.
 */
import type { UiActions } from './actions.ts';
import type { GuideModel } from './guide.ts';

export function Guide({ model, actions }: { model: GuideModel; actions: UiActions }) {
  const { next } = model;
  if (next === null) return null;
  return (
    <section class="panel guide" aria-label="Guide" data-testid="guide">
      <p class="head dim small">
        <span>Guide</span>
        <span data-testid="guide-count">
          {model.done} of {model.steps.length} done
        </span>
      </p>
      <h3 data-testid="guide-step" data-step={next.id}>
        {next.title}
      </h3>
      <p data-testid="guide-how">{next.how}</p>
      <div class="foot">
        <ol class="pips" aria-hidden="true">
          {model.steps.map((step) => (
            <li
              key={step.id}
              class={step.done ? 'done' : step.id === next.id ? 'now' : undefined}
              title={step.title}
            />
          ))}
        </ol>
        <button
          type="button"
          class="quiet"
          onClick={() => actions.hideGuide()}
          data-testid="guide-hide"
        >
          Hide the guide
        </button>
      </div>
    </section>
  );
}
