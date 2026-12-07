/**
 * The pop-up over a card: what a building or troop is for, opened when the
 * player rests the pointer on the card, holds a finger on it, or reaches it
 * with the Tab key. It replaces the browser's own small tooltip, which was
 * slow to come, plain to look at and never shown on a touch screen.
 *
 * The pop-up is drawn in a layer of its own over the whole page, so a panel
 * that scrolls or clips its cards never cuts it off.
 */
import type { ButtonHTMLAttributes, ComponentChildren, HTMLAttributes, RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { placeTip, TIP_LABELS, tipText, type TipModel, type TipSide } from './tips.ts';

/** How long the pointer rests on a card before its pop-up opens, in milliseconds. */
const REST_MS = 250;
/** How long a finger is held on a card before its pop-up opens: a quick tap only picks it. */
const HOLD_MS = 450;
/** A pop-up that opens this soon after another closed opens at once, as the pointer runs along a row. */
const WARM_MS = 400;

/** When a pop-up last closed, by the page's clock. One pop-up is open at a time. */
let lastClosed = Number.NEGATIVE_INFINITY;

/** The layer over the page that holds the pop-up, made the first time one opens. */
function tipLayer(): HTMLElement {
  const found = document.getElementById('tips');
  if (found !== null) return found;
  const layer = document.createElement('div');
  layer.id = 'tips';
  document.body.append(layer);
  return layer;
}

/** The parts of a pop-up, as the page shows them. */
function TipBody({ tip }: { tip: TipModel }) {
  const about = tip.about;
  return (
    <>
      <span class="tip-head">
        <strong class="tip-name">{tip.name}</strong>
        <span class="tip-kind">{tip.kind}</span>
      </span>
      {about === null ? null : (
        <>
          <span class="tip-does">{about.does}</span>
          <span class="tip-use">
            <b>{TIP_LABELS.use}</b> {about.use}
          </span>
          {about.weak === null ? null : (
            <span class="tip-weak">
              <b>{TIP_LABELS.weak}</b> {about.weak}
            </span>
          )}
        </>
      )}
      {tip.facts.length === 0 ? null : (
        <span class="tip-facts">
          {tip.facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </span>
      )}
      {tip.why === null ? null : <span class="tip-why">{tip.why}</span>}
    </>
  );
}

/** The pop-up itself, placed beside its card when opened or when its content/side changes. */
function TipPopup({
  tip,
  anchor,
  side,
}: {
  tip: TipModel;
  anchor: RefObject<HTMLElement | null>;
  side: TipSide;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Before the page is painted, so the pop-up never shows in the wrong place.
  useLayoutEffect(() => {
    const element = box.current;
    const card = anchor.current;
    if (element === null || card === null) return;
    const spot = placeTip(
      card.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      side,
    );
    element.style.left = `${spot.left}px`;
    element.style.top = `${spot.top}px`;
    element.dataset.side = spot.side;
  }, [tip, anchor, side]);
  return createPortal(
    <div ref={box} class="tip" role="tooltip" data-testid="tip">
      <TipBody tip={tip} />
    </div>,
    tipLayer(),
  );
}

function chain<E>(first: ((event: E) => void) | undefined, second: (event: E) => void) {
  if (first === undefined) return second;
  return (event: E): void => {
    first(event);
    second(event);
  };
}

/**
 * Opens and closes a card's pop-up. Spread `events` on the card and give it
 * `anchor` as its ref; draw a `TipPopup` while `open` is true.
 */
function useTip(disabled = false) {
  const anchor = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const wait = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (after: number): void => {
    wait();
    if (after <= 0) setOpen(true);
    else
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setOpen(true);
      }, after);
  };
  const hide = (): void => {
    wait();
    setOpen((was) => {
      if (was) lastClosed = performance.now();
      return false;
    });
  };
  // A card taken off the page takes its timer with it.
  useEffect(() => wait, []);
  // Disabled buttons stop receiving pointerleave/blur in browsers, so close immediately.
  useEffect(() => {
    if (disabled) hide();
  }, [disabled]);
  const events = {
    onPointerEnter: (event: PointerEvent): void => {
      if (event.pointerType === 'touch') show(HOLD_MS);
      else show(performance.now() - lastClosed < WARM_MS ? 0 : REST_MS);
    },
    onPointerLeave: hide,
    onPointerCancel: hide,
    onFocus: (event: FocusEvent): void => {
      // The Tab key opens it. A click that focuses the card leaves it to the pointer.
      if (
        event.currentTarget instanceof HTMLElement &&
        event.currentTarget.matches(':focus-visible')
      )
        show(0);
    },
    onBlur: hide,
    onKeyDown: (event: KeyboardEvent): void => {
      if (event.key === 'Escape') hide();
    },
  };
  return { anchor, open, events };
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'ref' | 'children'>;

/**
 * A card that is a button, with its pop-up. It takes every attribute a
 * button does, but no `title`: the pop-up says it all, and better.
 */
export function TipButton({
  tip,
  side,
  children,
  onPointerEnter,
  onPointerLeave,
  onPointerCancel,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: ButtonProps & { tip: TipModel; side: TipSide; children?: ComponentChildren }) {
  const { anchor, open, events } = useTip(Boolean(rest.disabled));
  return (
    <>
      <button
        type="button"
        {...rest}
        onPointerEnter={chain(
          onPointerEnter as ((e: PointerEvent) => void) | undefined,
          events.onPointerEnter,
        )}
        onPointerLeave={chain(
          onPointerLeave as ((e: PointerEvent) => void) | undefined,
          events.onPointerLeave,
        )}
        onPointerCancel={chain(
          onPointerCancel as ((e: PointerEvent) => void) | undefined,
          events.onPointerCancel,
        )}
        onFocus={chain(onFocus as ((e: FocusEvent) => void) | undefined, events.onFocus)}
        onBlur={chain(onBlur as ((e: FocusEvent) => void) | undefined, events.onBlur)}
        onKeyDown={chain(onKeyDown as ((e: KeyboardEvent) => void) | undefined, events.onKeyDown)}
        ref={anchor as RefObject<HTMLButtonElement | null>}
        aria-description={tipText(tip)}
      >
        {children}
      </button>
      {open ? <TipPopup tip={tip} anchor={anchor} side={side} /> : null}
    </>
  );
}

/** A line of text with a pop-up, such as the Paragon's line in the stronghold panel. */
export function TipLine({
  tip,
  side,
  children,
  onPointerEnter,
  onPointerLeave,
  onPointerCancel,
  onFocus,
  onBlur,
  onKeyDown,
  tabIndex = 0,
  ...rest
}: Omit<HTMLAttributes<HTMLParagraphElement>, 'title' | 'ref' | 'children'> & {
  tip: TipModel;
  side: TipSide;
  children?: ComponentChildren;
}) {
  const { anchor, open, events } = useTip(false);
  return (
    <>
      <p
        {...rest}
        tabIndex={tabIndex}
        onPointerEnter={chain(
          onPointerEnter as ((e: PointerEvent) => void) | undefined,
          events.onPointerEnter,
        )}
        onPointerLeave={chain(
          onPointerLeave as ((e: PointerEvent) => void) | undefined,
          events.onPointerLeave,
        )}
        onPointerCancel={chain(
          onPointerCancel as ((e: PointerEvent) => void) | undefined,
          events.onPointerCancel,
        )}
        onFocus={chain(onFocus as ((e: FocusEvent) => void) | undefined, events.onFocus)}
        onBlur={chain(onBlur as ((e: FocusEvent) => void) | undefined, events.onBlur)}
        onKeyDown={chain(onKeyDown as ((e: KeyboardEvent) => void) | undefined, events.onKeyDown)}
        ref={anchor as RefObject<HTMLParagraphElement | null>}
        aria-description={tipText(tip)}
      >
        {children}
      </p>
      {open ? <TipPopup tip={tip} anchor={anchor} side={side} /> : null}
    </>
  );
}
