/**
 * The guide, in the corner of the screen in every match: what to do now and
 * how, in plain words. While the first steps of a match are still to do it
 * shows how far along the Warden is, with a dot for each step.
 *
 * It has no "next" button. The match itself ticks a step off, so the guide
 * always says what the game is waiting for. A switch in Settings puts it away
 * and brings it back.
 */
import type { UiActions } from './actions.ts';
import type { GuideModel } from './guide.ts';

export function Guide({ model, actions }: { model: GuideModel; actions: UiActions }) {
  const { next } = model;
  if (next === null) return null;
  return (
    <section
      class={next.urgent ? 'panel guide urgent' : 'panel guide'}
      aria-label="Guide"
      aria-live="polite"
      data-testid="guide"
    >
      <p class="head dim small">
        <span>{model.learning ? 'Guide: your first steps' : 'Guide: what to do now'}</span>
        {model.learning ? (
          <span data-testid="guide-count">
            {model.done} of {model.steps.length} done
          </span>
        ) : null}
      </p>
      <h3 data-testid="guide-step" data-step={next.id}>
        {next.title}
      </h3>
      <p data-testid="guide-how">{next.how}</p>
      {next.hint === undefined ? null : (
        <p class="advice" data-testid="guide-hint">
          <strong>Tip:</strong> {next.hint}
        </p>
      )}
      <div class="foot">
        {model.learning ? (
          <ol class="pips" aria-hidden="true">
            {model.steps.map((step) => (
              <li
                key={step.id}
                class={step.done ? 'done' : step.id === next.id ? 'now' : undefined}
                title={step.title}
              />
            ))}
          </ol>
        ) : (
          <span />
        )}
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
