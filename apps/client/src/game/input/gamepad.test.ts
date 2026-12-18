import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAMEPAD_DEADZONE,
  GAMEPAD_BUTTON,
  GamepadController,
  IDLE_GAMEPAD_FRAME,
  applyRadialDeadzone,
  moveGamepadFocus,
  type FocusRoot,
  type FocusableElement,
  type GamepadButtonLike,
  type GamepadLike,
  type RectLike,
} from './gamepad.ts';

function makeButtons(
  overrides: Readonly<Record<number, boolean | { pressed?: boolean; value?: number }>> = {},
): GamepadButtonLike[] {
  const buttons: GamepadButtonLike[] = Array.from({ length: 16 }, () => ({
    pressed: false,
    value: 0,
  }));
  for (const [key, spec] of Object.entries(overrides)) {
    const index = Number(key);
    if (typeof spec === 'boolean') {
      buttons[index] = { pressed: spec, value: spec ? 1 : 0 };
    } else {
      const value = spec.value ?? (spec.pressed ? 1 : 0);
      buttons[index] = { pressed: spec.pressed ?? value >= 0.5, value };
    }
  }
  return buttons;
}

function makePad(
  options: {
    id?: string;
    connected?: boolean;
    mapping?: string;
    axes?: readonly number[];
    buttons?: Readonly<Record<number, boolean | { pressed?: boolean; value?: number }>>;
  } = {},
): GamepadLike {
  return {
    id: options.id ?? 'Standard Xbox Controller',
    connected: options.connected ?? true,
    mapping: options.mapping ?? 'standard',
    axes: options.axes ?? [0, 0, 0, 0],
    buttons: makeButtons(options.buttons),
  };
}

interface MockButton extends FocusableElement {
  readonly name: string;
  focusedCount: number;
}

function mockFocusEnv(
  specs: readonly {
    name: string;
    rect: RectLike;
    disabled?: boolean;
    hidden?: boolean;
    ariaDisabled?: string;
    ariaHidden?: string;
  }[],
): { root: FocusRoot; items: Record<string, MockButton>; active: () => MockButton | null } {
  let current: MockButton | null = null;
  const list: MockButton[] = [];
  const items: Record<string, MockButton> = {};

  for (const spec of specs) {
    const button: MockButton = {
      name: spec.name,
      disabled: spec.disabled,
      hidden: spec.hidden,
      focusedCount: 0,
      focus() {
        button.focusedCount += 1;
        current = button;
      },
      getAttribute(attr: string) {
        if (attr === 'aria-disabled') return spec.ariaDisabled ?? null;
        if (attr === 'aria-hidden') return spec.ariaHidden ?? null;
        return null;
      },
      getBoundingClientRect: () => spec.rect,
    };
    list.push(button);
    items[spec.name] = button;
  }

  const root: FocusRoot = {
    querySelectorAll: () => list,
    get activeElement() {
      return current;
    },
  };

  return { root, items, active: () => current };
}

describe('applyRadialDeadzone', () => {
  it('zeros deflections inside or at the radial deadzone circle', () => {
    expect(applyRadialDeadzone(0, 0)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0.16, 0)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0, -0.15)).toEqual({ x: 0, y: 0 });
    // Diagonal (0.11, 0.11) has radius ~0.1556 <= 0.16.
    expect(applyRadialDeadzone(0.11, 0.11)).toEqual({ x: 0, y: 0 });
  });

  it('applies a smooth quadratic response curve preserving direction and unit cap', () => {
    // At halfway between 0.16 and 1.0 (mag = 0.58), rescaled = 0.5 -> quadratic = 0.25.
    const half = applyRadialDeadzone(0.58, 0, DEFAULT_GAMEPAD_DEADZONE);
    expect(half.x).toBeCloseTo(0.25, 6);
    expect(half.y).toBe(0);

    // At full deflection along +X, output reaches 1.0.
    const full = applyRadialDeadzone(1, 0, DEFAULT_GAMEPAD_DEADZONE);
    expect(full.x).toBeCloseTo(1, 6);
    expect(full.y).toBe(0);

    // Corner input (1, 1) clamps magnitude to 1 while preserving exact 45-degree angle.
    const diag = applyRadialDeadzone(1, 1, DEFAULT_GAMEPAD_DEADZONE);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 6);
    expect(diag.x).toBeCloseTo(diag.y, 6);
  });

  it('handles non-finite inputs and custom deadzone thresholds safely', () => {
    expect(applyRadialDeadzone(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0.25, 0, 0.3)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0.65, 0, 0.3).x).toBeCloseTo(0.25, 6);
  });
});

describe('GamepadController', () => {
  it('returns an idle frame when no connected gamepad is available', () => {
    const controller = new GamepadController({ readGamepads: () => [null, undefined] });
    expect(controller.poll()).toEqual(IDLE_GAMEPAD_FRAME);

    const disconnected = new GamepadController({
      readGamepads: () => [makePad({ connected: false, axes: [1, 1, 1, 1] })],
    });
    expect(disconnected.poll().connected).toBe(false);
    expect(disconnected.poll().anyInput).toBe(false);
  });

  it('prefers standard-mapping gamepads when multiple devices are connected', () => {
    const custom = makePad({ id: 'Flight Stick', mapping: '', axes: [1, 0, 0, 0] });
    const standard = makePad({ id: 'DualSense', mapping: 'standard', axes: [0, -1, 0, 0] });
    const controller = new GamepadController({ readGamepads: () => [custom, standard] });
    const frame = controller.poll();
    expect(frame.connected).toBe(true);
    expect(frame.id).toBe('DualSense');
    expect(frame.panX).toBe(0);
    expect(frame.panY).toBeCloseTo(1, 6);
  });

  it('maps Left Stick to ground pan and Right Stick to camera orbit & zoom', () => {
    const controller = new GamepadController({
      readGamepads: () => [makePad({ axes: [0.58, -1, -0.58, 1] })],
    });
    const frame = controller.poll();
    // Left stick: +X right, -Y up-screen -> +panY.
    expect(frame.panX).toBeGreaterThan(0);
    expect(frame.panY).toBeGreaterThan(0);
    expect(Math.hypot(frame.panX, frame.panY)).toBeCloseTo(1, 6);
    // Right stick: -X turns left, +Y zooms out.
    expect(frame.orbitDelta).toBeLessThan(0);
    expect(frame.zoomDelta).toBeGreaterThan(0);
    expect(frame.anyInput).toBe(true);
  });

  it('fires rising-edge actions once per press for LB/RB, A/RT, B/LT, X/Y, Start, and Back', () => {
    let currentPad: GamepadLike | null = makePad({
      buttons: {
        [GAMEPAD_BUTTON.LB]: true,
        [GAMEPAD_BUTTON.A]: true,
        [GAMEPAD_BUTTON.X]: true,
        [GAMEPAD_BUTTON.START]: true,
        [GAMEPAD_BUTTON.BACK]: true,
      },
    });
    const controller = new GamepadController({ readGamepads: () => [currentPad] });

    const first = controller.poll();
    expect(first.cyclePrev).toBe(true);
    expect(first.cycleNext).toBe(false);
    expect(first.cycleDelta).toBe(-1);
    expect(first.confirm).toBe(true);
    expect(first.power1).toBe(true);
    expect(first.togglePause).toBe(true);
    expect(first.toggleFollowCam).toBe(true);

    // Holding the same buttons on the next frame must NOT re-trigger edge actions.
    const held = controller.poll();
    expect(held.cyclePrev).toBe(false);
    expect(held.cycleDelta).toBe(0);
    expect(held.confirm).toBe(false);
    expect(held.power1).toBe(false);
    expect(held.togglePause).toBe(false);
    expect(held.toggleFollowCam).toBe(false);

    // Release and press RB, analog RT, analog LT, Y.
    currentPad = makePad();
    controller.poll();

    currentPad = makePad({
      buttons: {
        [GAMEPAD_BUTTON.RB]: true,
        [GAMEPAD_BUTTON.RT]: { pressed: false, value: 0.7 },
        [GAMEPAD_BUTTON.LT]: { pressed: false, value: 0.65 },
        [GAMEPAD_BUTTON.Y]: true,
      },
    });
    const second = controller.poll();
    expect(second.cycleNext).toBe(true);
    expect(second.cycleDelta).toBe(1);
    expect(second.confirm).toBe(true);
    expect(second.cancel).toBe(true);
    expect(second.rallyFlare).toBe(true);
    expect(second.power2).toBe(true);
    expect(second.buttons.rt).toBe(true);
    expect(second.buttons.lt).toBe(true);

    // Partial trigger press below threshold does not fire confirm/cancel.
    currentPad = makePad();
    controller.poll();
    currentPad = makePad({
      buttons: {
        [GAMEPAD_BUTTON.RT]: { pressed: false, value: 0.2 },
        [GAMEPAD_BUTTON.LT]: { pressed: false, value: 0.2 },
      },
    });
    const lightTouch = controller.poll();
    expect(lightTouch.confirm).toBe(false);
    expect(lightTouch.cancel).toBe(false);
    expect(lightTouch.rallyFlare).toBe(false);
  });

  it('cancels simultaneous LB+RB to cycleDelta 0 and resets edge state on disconnect', () => {
    let currentPad: GamepadLike | null = makePad({
      buttons: { [GAMEPAD_BUTTON.LB]: true, [GAMEPAD_BUTTON.RB]: true, [GAMEPAD_BUTTON.B]: true },
    });
    const controller = new GamepadController({ readGamepads: () => [currentPad] });
    const both = controller.poll();
    expect(both.cycleDelta).toBe(0);
    expect(both.cancel).toBe(true);

    // Disconnect clears tracked state.
    currentPad = null;
    expect(controller.poll().connected).toBe(false);

    // Reconnecting with B pressed triggers a fresh edge.
    currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.B]: true } });
    expect(controller.poll().cancel).toBe(true);
  });

  it('emits D-pad directions on rising edge and repeats smoothly while held', () => {
    let currentPad: GamepadLike = makePad({ buttons: { [GAMEPAD_BUTTON.DPAD_DOWN]: true } });
    const controller = new GamepadController({
      repeatDelaySec: 0.4,
      repeatIntervalSec: 0.15,
      readGamepads: () => [currentPad],
    });

    expect(controller.poll(0.016).menuDirection).toBe('down');
    expect(controller.poll(0.2).menuDirection).toBeNull();
    expect(controller.poll(0.21).menuDirection).toBe('down');
    expect(controller.poll(0.1).menuDirection).toBeNull();
    expect(controller.poll(0.06).menuDirection).toBe('down');

    // Switching direction fires immediately.
    currentPad = makePad({ buttons: { [GAMEPAD_BUTTON.DPAD_RIGHT]: true } });
    expect(controller.poll(0.016).menuDirection).toBe('right');

    // Opposing D-pad inputs cancel cleanly.
    currentPad = makePad({
      buttons: { [GAMEPAD_BUTTON.DPAD_LEFT]: true, [GAMEPAD_BUTTON.DPAD_RIGHT]: true },
    });
    expect(controller.poll(0.016).menuDirection).toBeNull();
  });
});

describe('moveGamepadFocus', () => {
  it('returns null when root is missing or has no visible enabled elements', () => {
    expect(moveGamepadFocus('down', null)).toBeNull();
    const empty = mockFocusEnv([
      { name: 'disabled', rect: { left: 0, top: 0, width: 100, height: 40 }, disabled: true },
      { name: 'hidden', rect: { left: 0, top: 50, width: 100, height: 40 }, hidden: true },
      { name: 'zero', rect: { left: 0, top: 100, width: 0, height: 0 } },
      {
        name: 'ariaDisabled',
        rect: { left: 0, top: 150, width: 100, height: 40 },
        ariaDisabled: 'true',
      },
    ]);
    expect(moveGamepadFocus('down', empty.root)).toBeNull();
  });

  it('focuses the first element when nothing is focused, then navigates 2D blade + drawer spatially', () => {
    // Left blade column (x=20) + Staging drawer column to its right (x=360).
    const env = mockFocusEnv([
      { name: 'play', rect: { left: 20, top: 100, width: 220, height: 48 } },
      { name: 'expedition', rect: { left: 20, top: 164, width: 220, height: 48 } },
      { name: 'settings', rect: { left: 20, top: 228, width: 220, height: 48 } },
      { name: 'quickRaid', rect: { left: 360, top: 100, width: 240, height: 48 } },
      { name: 'skirmish', rect: { left: 360, top: 164, width: 240, height: 48 } },
    ]);

    // First D-pad press enters focus on the first eligible button.
    expect(moveGamepadFocus('down', env.root)).toBe(env.items.play);
    expect(env.active()).toBe(env.items.play);

    // Down moves within the left blade column.
    expect(moveGamepadFocus('down', env.root)).toBe(env.items.expedition);
    // Right hops across to the aligned Staging Drawer button (`skirmish`, same row y=164).
    expect(moveGamepadFocus('right', env.root)).toBe(env.items.skirmish);
    // Up moves to `quickRaid` above it in the drawer.
    expect(moveGamepadFocus('up', env.root)).toBe(env.items.quickRaid);
    // Left returns to `play` in the left blade.
    expect(moveGamepadFocus('left', env.root)).toBe(env.items.play);
  });

  it('wraps cleanly in DOM order when moving past an edge with no spatial target', () => {
    const env = mockFocusEnv([
      { name: 'first', rect: { left: 20, top: 100, width: 200, height: 44 } },
      { name: 'second', rect: { left: 20, top: 160, width: 200, height: 44 } },
      { name: 'third', rect: { left: 20, top: 220, width: 200, height: 44 } },
    ]);

    moveGamepadFocus('down', env.root); // -> first
    expect(moveGamepadFocus('up', env.root)).toBe(env.items.third); // wraps to bottom
    expect(moveGamepadFocus('down', env.root)).toBe(env.items.first); // wraps back to top
  });
});
