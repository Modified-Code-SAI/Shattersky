/**
 * The live in-game tutorial UI:
 * - `Guide`: the high-contrast step-by-step coach card with simple 1 -> 2
 *   action steps, "Why this helps" pro-tips, celebration banner, Read Aloud
 *   speaker button, and "What is everything?" tour button.
 * - `GuideUiPointer`: a large animated bouncing arrow + glowing ring that
 *   tracks the exact UI button, tab, or card the player should click next.
 * - `TutorialTour`: the on-demand "What is everything?" interactive overlay
 *   that labels every part of the screen in plain, friendly words.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import type { GuideModel, GuideUiTarget } from './guide.ts';
import { AudioWaveIcon, CheckIcon, HelpIcon, WarningIcon } from './Icons.tsx';

const MODE_HEADINGS: Record<GuideModel['mode'], readonly [string, string]> = {
  skirmish: ['Objective', 'Next Step'],
  provingGround: ['Raid Goal', 'Next Step'],
  ownRaid: ['Test Raid', 'Next Step'],
  builder: ['Citadel Goal', 'Next Step'],
};

/**
 * Speaks a short tutorial cue using browser speech synthesis, when switched on.
 * Keyed on `stepKey` (stable step identity) rather than live countdown prose so
 * speech never restarts every second while a timer ticks.
 */
function useReadAloud(
  stepKey: string | null,
  text: string | null,
  enabled: boolean,
  volume: number,
): void {
  const latestText = useRef<string | null>(text);
  latestText.current = text;
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const toSpeak = latestText.current;
    if (!enabled || stepKey === null || toSpeak === null || toSpeak === '' || volume <= 0) {
      synth.cancel();
      return;
    }
    try {
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(toSpeak);
      utterance.rate = 0.96;
      utterance.pitch = 1.02;
      utterance.volume = Math.max(0, Math.min(1, volume));
      synth.speak(utterance);
    } catch {
      // Headless browsers or locked audio policies may refuse speech. Carry on quietly.
    }
    return () => {
      try {
        synth.cancel();
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [stepKey, enabled, volume]);
}

export function Guide({
  model,
  readAloud,
  muted,
  voiceVolume = 0.9,
  celebration,
  tourOpen,
  actions,
}: {
  model: GuideModel;
  readAloud: boolean;
  muted: boolean;
  voiceVolume?: number;
  celebration: string | null;
  tourOpen: boolean;
  actions: UiActions;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const { next } = model;
  const stepKey = next === null ? null : `${model.mode}:${next.id}:${next.title}`;
  const spokenText =
    next === null
      ? null
      : `${next.title}. ${next.actions.length > 0 ? next.actions.join('. ') : next.how}`;
  useReadAloud(stepKey, spokenText, readAloud && !muted && !tourOpen, voiceVolume);

  if (next === null) return null;
  const [learningHead, coachHead] = MODE_HEADINGS[model.mode];
  const readAloudLabel = readAloud ? 'Mute voice coach' : 'Read step aloud';
  const hasDetails = next.how !== '' || next.why !== '' || next.hint !== undefined;

  return (
    <section
      class={next.urgent ? 'panel guide atlas-guide urgent' : 'panel guide atlas-guide'}
      aria-label="Live coach"
      data-testid="guide"
    >
      <div class="head dim small">
        <span class="guide-badge">
          {next.urgent ? (
            <>
              <WarningIcon /> Act Now
            </>
          ) : model.learning ? (
            learningHead
          ) : (
            coachHead
          )}
        </span>
        <div class="guide-tools">
          {model.learning ? (
            <span class="guide-count tnum" data-testid="guide-count">
              {model.done}/{model.steps.length}
            </span>
          ) : null}
          <button
            type="button"
            class={readAloud ? 'quiet icon-btn on' : 'quiet icon-btn'}
            aria-pressed={readAloud}
            aria-label={readAloudLabel}
            onClick={() => actions.toggleReadAloud()}
            title={readAloudLabel}
            data-testid="guide-read-aloud"
          >
            <AudioWaveIcon muted={!readAloud} />
          </button>
        </div>
      </div>

      {celebration === null ? null : (
        <p class="guide-celebration" role="status" data-testid="guide-celebration">
          <CheckIcon /> {celebration}
        </p>
      )}

      <h3 aria-live="polite" data-testid="guide-step" data-step={next.id}>
        {next.title}
      </h3>

      {next.actions.length === 0 ? null : (
        <ul class="guide-actions" data-testid="guide-actions">
          {next.actions.slice(0, 2).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}

      {showDetails && hasDetails ? (
        <div class="guide-details-box">
          {next.how === '' ? null : (
            <p class="guide-how small" data-testid="guide-how">
              {next.how}
            </p>
          )}
          {next.why === '' ? null : (
            <p class="guide-why small" data-testid="guide-why">
              {next.why}
            </p>
          )}
          {next.hint === undefined ? null : (
            <p class="advice small" data-testid="guide-hint">
              {next.hint}
            </p>
          )}
        </div>
      ) : null}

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
        <div class="guide-foot-btns">
          {hasDetails ? (
            <button
              type="button"
              class="quiet"
              aria-expanded={showDetails}
              onClick={() => setShowDetails((v) => !v)}
              data-testid="guide-details"
            >
              {showDetails ? 'Less' : 'More'}
            </button>
          ) : null}
          <button
            type="button"
            class="quiet tour-btn"
            onClick={() => actions.toggleTour()}
            title="Show screen labels"
            data-testid="guide-tour"
          >
            <HelpIcon /> Tour
          </button>
          <button
            type="button"
            class="quiet"
            onClick={() => actions.hideGuide()}
            data-testid="guide-hide"
          >
            Hide
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Big animated UI pointer arrow & pulsing highlight frame
// ---------------------------------------------------------------------------

type ArrowSide = 'above' | 'below' | 'left' | 'right';

interface PointerBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly side: ArrowSide;
  readonly ax: number;
  readonly ay: number;
}

/** Picks the cleanest side around a UI element so the big arrow stays inside the window. */
function measurePointer(rect: DOMRect, vw: number, vh: number): PointerBox {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const spaceAbove = rect.top;
  const spaceBelow = vh - rect.bottom;
  const spaceLeft = rect.left;
  const spaceRight = vw - rect.right;

  let side: ArrowSide;
  // Bottom dock cards (deck / drawer): always point downward from open space above
  // so the badge never covers neighbouring cards in the dock.
  if (rect.top > vh * 0.6 && spaceAbove >= 90) {
    side = 'above';
  } else if (rect.bottom < vh * 0.2 && spaceBelow >= 90) {
    side = 'below';
  } else if (rect.left > vw * 0.65 && spaceLeft >= 180) {
    side = 'left';
  } else if (rect.right < vw * 0.28 && spaceRight >= 180) {
    side = 'right';
  } else if (spaceAbove >= 105) {
    side = 'above';
  } else if (spaceBelow >= 105) {
    side = 'below';
  } else if (spaceLeft >= spaceRight) {
    side = 'left';
  } else {
    side = 'right';
  }

  let ax = cx;
  let ay = rect.top - 10;
  if (side === 'above') {
    // Keep the bouncing arrow badge cleanly above any `.hint` bar sitting right above the dock
    // so it never overlaps instructional hint copy.
    const hint = document.querySelector<HTMLElement>('[data-testid="hint"]');
    if (hint !== null) {
      const hr = hint.getBoundingClientRect();
      if (hr.width > 0 && hr.height > 0 && hr.bottom <= rect.top + 8 && hr.bottom > rect.top - 64) {
        ay = Math.min(ay, hr.top - 12);
      }
    }
  } else if (side === 'below') {
    ax = cx;
    ay = rect.bottom + 10;
  } else if (side === 'left') {
    ax = rect.left - 12;
    ay = cy;
  } else if (side === 'right') {
    ax = rect.right + 12;
    ay = cy;
  }

  const edgePad = side === 'above' || side === 'below' ? 96 : 24;
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    side,
    ax: Math.min(vw - edgePad, Math.max(edgePad, ax)),
    ay: Math.min(vh - 24, Math.max(24, ay)),
  };
}

/**
 * Draws a bright pulsing ring around the exact target UI element and a big
 * animated arrow pointing straight at it. Never blocks clicks (`pointer-events: none`).
 * Driven by ResizeObserver + MutationObserver + scroll/resize rather than polling.
 */
export function GuideUiPointer({ target }: { target: GuideUiTarget | null }) {
  const [box, setBox] = useState<PointerBox | null>(null);

  useEffect(() => {
    if (target === null) {
      setBox(null);
      return;
    }
    const selector = `[data-testid="${target.testid}"]`;
    let observed: HTMLElement | null = null;
    let raf: number | null = null;
    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());

    let lastMeasure = 0;
    let throttleTimer: number | null = null;
    const update = (): void => {
      raf = null;
      lastMeasure = typeof performance === 'undefined' ? Date.now() : performance.now();
      const el = document.querySelector(selector);
      if (el instanceof HTMLElement) {
        if (observed !== el) {
          if (observed !== null) resizeObserver?.unobserve(observed);
          observed = el;
          resizeObserver?.observe(el);
        }
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const next = measurePointer(rect, window.innerWidth, window.innerHeight);
          setBox((prev) =>
            prev !== null &&
            Math.abs(prev.left - next.left) < 0.5 &&
            Math.abs(prev.top - next.top) < 0.5 &&
            Math.abs(prev.width - next.width) < 0.5 &&
            Math.abs(prev.height - next.height) < 0.5 &&
            prev.side === next.side
              ? prev
              : next,
          );
        } else {
          setBox(null);
        }
      } else {
        if (observed !== null) {
          resizeObserver?.unobserve(observed);
          observed = null;
        }
        setBox(null);
      }
    };

    const schedule = (): void => {
      if (raf !== null || throttleTimer !== null) return;
      const now = typeof performance === 'undefined' ? Date.now() : performance.now();
      const wait = Math.max(0, 64 - (now - lastMeasure));
      if (wait > 0) {
        throttleTimer = window.setTimeout(() => {
          throttleTimer = null;
          raf = window.requestAnimationFrame(update);
        }, wait);
        return;
      }
      raf = window.requestAnimationFrame(update);
    };

    update();

    const root = document.getElementById('hud') ?? document.body;
    const mutationObserver =
      typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => schedule());
    // Observe structural DOM changes only (not 60 FPS transform/style attribute writes).
    mutationObserver?.observe(root, { childList: true, subtree: true });
    const labelsRoot = document.getElementById('labels');
    if (labelsRoot !== null && labelsRoot !== root) {
      mutationObserver?.observe(labelsRoot, { childList: true });
    }
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    return () => {
      if (raf !== null) window.cancelAnimationFrame(raf);
      if (throttleTimer !== null) window.clearTimeout(throttleTimer);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [target?.testid, target?.label]);

  if (target === null || box === null) return null;

  return (
    <div class="guide-pointer-layer" aria-hidden="true">
      <div
        class="guide-target-ring"
        data-testid="guide-ring"
        style={{
          left: `${box.left - 5}px`,
          top: `${box.top - 5}px`,
          width: `${box.width + 10}px`,
          height: `${box.height + 10}px`,
        }}
      />
      <div
        class={`guide-ui-arrow side-${box.side}`}
        data-testid="guide-arrow"
        style={{ left: `${box.ax}px`, top: `${box.ay}px` }}
      >
        <span class="guide-arrow-badge">{target.label}</span>
        <svg class="guide-arrow-svg" viewBox="0 0 44 48">
          <path d="M16 4h12v20h10L22 44 6 24h10z" />
        </svg>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// "What is everything?" interactive labeled screen tour overlay
// ---------------------------------------------------------------------------

interface TourSpot {
  readonly id: string;
  readonly testid: string;
  readonly title: string;
  readonly body: string;
  readonly place: 'below' | 'above' | 'left';
}

const TOUR_SPOTS: readonly TourSpot[] = [
  {
    id: 'skystone',
    testid: 'resource-skystone',
    title: 'Skystone (Rock Money)',
    body: 'Pays for all your buildings, walls, and turrets. Made by Quarries.',
    place: 'below',
  },
  {
    id: 'aether',
    testid: 'resource-aether',
    title: 'Aether (Magic Juice)',
    body: 'Pays for troops and defense spells. Made by Aether Wells.',
    place: 'below',
  },
  {
    id: 'starshards',
    testid: 'resource-starshards',
    title: 'Starshards (Rare Gems)',
    body: 'Earned from Sigils & your Starheart. Pays for Tier IV–V, Hero Ultimates, & elite upgrades.',
    place: 'below',
  },
  {
    id: 'wisps',
    testid: 'wisps',
    title: 'Builder Wisps',
    body: 'Your little helpers! Each Wisp builds or upgrades one building at a time.',
    place: 'below',
  },
  {
    id: 'tier',
    testid: 'topbar-tier',
    title: 'Ascension Tier (I → V)',
    body: 'Click your Starheart crystal in the center & press Ascend to unlock stronger troops & buildings!',
    place: 'below',
  },
  {
    id: 'clock',
    testid: 'topbar-match',
    title: 'Phase & Time Limit',
    body: 'Shows the current phase (Truce → Open War → Starfall 2×) and total time left.',
    place: 'below',
  },
  {
    id: 'renown',
    testid: 'topbar-renown',
    title: 'Renown Score (How to Win!)',
    body: 'Reach the Renown goal first—or have the most when time runs out—to win!',
    place: 'below',
  },
  {
    id: 'warOrder',
    testid: 'war-order',
    title: 'Live War Order (Bonus Mission!)',
    body: 'Complete each battle contract for automatic bonus Skystone, Aether, and Starshards!',
    place: 'below',
  },
  {
    id: 'army',
    testid: 'army',
    title: 'Your Army (Right)',
    body: 'Click any troop card here to train squads once your War Hall is built.',
    place: 'left',
  },
  {
    id: 'skychart',
    testid: 'sky-chart',
    title: 'Sky Chart (Rivals & Partner)',
    body: 'Click Raid on a rival to attack them—or Join / Help defend your partner in Team mode!',
    place: 'left',
  },
  {
    id: 'drawer',
    testid: 'drawer',
    title: 'Build Drawer (Bottom)',
    body: 'Pick buildings, defenses, walls, or traps here, then click green grass to place.',
    place: 'above',
  },
  {
    id: 'deck',
    testid: 'deck',
    title: 'Raid Cards (Bottom)',
    body: 'Click a troop, your Hero, a Hero Power, or a Spell here, then click the island!',
    place: 'above',
  },
];

interface MeasuredTourCard {
  readonly spot: TourSpot;
  readonly x: number;
  readonly y: number;
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

export function TutorialTour({ live, actions }: { live: boolean; actions: UiActions }) {
  const [cards, setCards] = useState<readonly MeasuredTourCard[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || overlayRef.current === null) return;
      const items = Array.from(
        overlayRef.current.querySelectorAll<HTMLElement>('[tabindex="0"], button:not([disabled])'),
      );
      if (items.length <= 1) {
        event.preventDefault();
        closeRef.current?.focus();
        return;
      }
      const idx = items.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      const nextIdx = event.shiftKey
        ? (idx - 1 + items.length) % items.length
        : (idx + 1) % items.length;
      items[nextIdx]?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous !== null && document.contains(previous)) previous.focus();
    };
  }, []);

  useEffect(() => {
    const measure = (): void => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rootScale =
        Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--ui-scale'),
        ) || 1;
      const halfCardW = Math.min(vw * 0.44, 130 * rootScale);
      const cardH = 82 * rootScale;
      const found: {
        spot: TourSpot;
        x: number;
        y: number;
        rect: { left: number; top: number; width: number; height: number };
      }[] = [];
      for (const spot of TOUR_SPOTS) {
        const el = document.querySelector(`[data-testid="${spot.testid}"]`);
        if (!(el instanceof HTMLElement)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const cx =
          spot.place === 'left'
            ? Math.max(halfCardW + 12, r.left - halfCardW - 14)
            : Math.min(vw - halfCardW - 12, Math.max(halfCardW + 12, r.left + r.width / 2));
        const y =
          spot.place === 'below'
            ? r.bottom + 14
            : spot.place === 'left'
              ? Math.min(vh - cardH, Math.max(cardH, r.top + r.height / 2))
              : Math.max(cardH, r.top - 14);
        found.push({
          spot,
          x: cx,
          y: Math.min(vh - cardH, y),
          rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        });
      }
      // Simple collision relaxation so callout cards never stack over one another on compact screens.
      const minDx = halfCardW * 1.85;
      const minDy = cardH * 0.96;
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < found.length; i++) {
          for (let j = i + 1; j < found.length; j++) {
            const a = found[i]!;
            const b = found[j]!;
            if (Math.abs(a.x - b.x) < minDx && Math.abs(a.y - b.y) < minDy) {
              const push = (minDy - Math.abs(a.y - b.y)) * 0.52 + 2;
              if (a.y <= b.y) {
                a.y = Math.max(cardH * 0.6, a.y - push);
                b.y = Math.min(vh - cardH * 0.6, b.y + push);
              } else {
                a.y = Math.min(vh - cardH * 0.6, a.y + push);
                b.y = Math.max(cardH * 0.6, b.y - push);
              }
            }
          }
        }
      }
      setCards(found);
    };
    measure();
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, []);

  return (
    <div
      ref={overlayRef}
      class="tour-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="What is everything on screen"
      data-testid="tutorial-tour"
      onClick={(event) => {
        if (event.target === event.currentTarget) actions.toggleTour();
      }}
    >
      {cards.map(({ spot, x, y, rect }) => (
        <div key={spot.id}>
          <div
            class="tour-ring"
            style={{
              left: `${rect.left - 4}px`,
              top: `${rect.top - 4}px`,
              width: `${rect.width + 8}px`,
              height: `${rect.height + 8}px`,
            }}
          />
          <div
            class={`tour-callout place-${spot.place}`}
            style={{ left: `${x}px`, top: `${y}px` }}
            data-testid={`tour-${spot.id}`}
            tabIndex={0}
          >
            <strong>{spot.title}</strong>
            <span>{spot.body}</span>
          </div>
        </div>
      ))}

      <div class="panel tour-center">
        <h2>What is everything?</h2>
        <p>
          <strong>Your Island (Middle):</strong> The glowing crystal in the center is your{' '}
          <strong>Starheart</strong>. Click it and press <strong>Ascend</strong> to unlock higher
          Tiers! Watch for glowing <strong>Sky-Drop relics</strong> landing on your island—click
          them for instant loot or speed surges—and complete <strong>War Orders</strong> for bonus
          rewards!
        </p>
        <p class="dim small">
          {live
            ? 'Online match is still running while this guide is open.'
            : 'The game is paused while you look around.'}
        </p>
        <button
          ref={closeRef}
          type="button"
          class="primary"
          onClick={() => actions.toggleTour()}
          data-testid="tour-close"
        >
          Got it! Back to playing
        </button>
      </div>
    </div>
  );
}
