import { describe, expect, it } from 'vitest';
import {
  CAMERA_FOV,
  CameraRig,
  angleDifference,
  overviewOf,
  type CameraLimits,
} from './camera-rig.ts';

const LIMITS: CameraLimits = {
  centreX: 22,
  centreZ: 22,
  panRadius: 22,
  minDistance: 8,
  maxDistance: 96,
};

/** Lets the camera glide until it has arrived. */
function settle(rig: CameraRig): void {
  for (let i = 0; i < 240; i++) rig.update(1 / 60);
}

describe('angleDifference', () => {
  it('goes the short way round', () => {
    expect(angleDifference(0, 1)).toBeCloseTo(1);
    expect(angleDifference(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2);
    expect(angleDifference(Math.PI * 2 - 0.1, 0.1)).toBeCloseTo(0.2);
  });
});

describe('the camera rig', () => {
  it('opens on the whole island, looking at its middle', () => {
    const rig = new CameraRig(LIMITS);
    const place = rig.placement();
    expect(rig.view).toEqual(overviewOf(LIMITS));
    expect(place.lookX).toBe(22);
    expect(place.lookZ).toBe(22);
    expect(place.y).toBeGreaterThan(20);
  });

  it('glides toward where it is sent, and arrives', () => {
    const rig = new CameraRig(LIMITS);
    rig.flyTo({ focusX: 30, focusZ: 15, distance: 20 });
    rig.update(1 / 60);
    const early = rig.view;
    expect(early.focusX).toBeGreaterThan(22);
    expect(early.focusX).toBeLessThan(30);
    settle(rig);
    expect(rig.view.focusX).toBeCloseTo(30, 3);
    expect(rig.view.focusZ).toBeCloseTo(15, 3);
    expect(rig.view.distance).toBeCloseTo(20, 3);
  });

  it('snaps when asked to', () => {
    const rig = new CameraRig(LIMITS);
    rig.flyTo({ distance: 20 });
    rig.snap();
    expect(rig.view.distance).toBe(20);
  });

  it('pans up the screen away from the camera, whichever way it faces', () => {
    for (const yaw of [0, 0.66, 2, -1.3]) {
      const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), yaw, distance: 20 });
      const before = rig.placement();
      rig.pan(0, 1, 0.1);
      rig.snap();
      const after = rig.view;
      // The focus moved along the line from the camera through the old focus.
      const awayX = before.lookX - before.x;
      const awayZ = before.lookZ - before.z;
      const movedX = after.focusX - before.lookX;
      const movedZ = after.focusZ - before.lookZ;
      expect(movedX * awayX + movedZ * awayZ).toBeGreaterThan(0);
      expect(Math.abs(movedX * awayZ - movedZ * awayX)).toBeLessThan(1e-6);
      expect(Math.hypot(movedX, movedZ)).toBeCloseTo(2, 6);
    }
  });

  it('pans right toward the right of the screen', () => {
    const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), yaw: 0, distance: 20 });
    // At yaw 0 the camera stands to the south looking north, so right is east.
    rig.pan(1, 0, 0.1);
    rig.snap();
    expect(rig.view.focusX).toBeCloseTo(24, 6);
    expect(rig.view.focusZ).toBeCloseTo(22, 6);
  });

  it('pans further when zoomed out, so it feels the same at every zoom', () => {
    const near = new CameraRig(LIMITS, { ...overviewOf(LIMITS), yaw: 0, distance: 10 });
    const far = new CameraRig(LIMITS, { ...overviewOf(LIMITS), yaw: 0, distance: 40 });
    near.pan(1, 0, 0.1);
    far.pan(1, 0, 0.1);
    expect(far.goal.focusX - 22).toBeCloseTo((near.goal.focusX - 22) * 4, 6);
  });

  it('never looks further from the middle than the pan radius', () => {
    const rig = new CameraRig(LIMITS);
    for (let i = 0; i < 100; i++) rig.pan(1, 1, 0.5);
    const goal = rig.goal;
    expect(Math.hypot(goal.focusX - 22, goal.focusZ - 22)).toBeCloseTo(22, 6);
  });

  it('keeps the zoom between its nearest and furthest', () => {
    const rig = new CameraRig(LIMITS);
    rig.zoom(0.0001);
    expect(rig.goal.distance).toBe(8);
    rig.zoom(100000);
    expect(rig.goal.distance).toBe(96);
  });

  it('zooms toward the spot under the pointer', () => {
    const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), distance: 40 });
    const anchor = { x: 30, z: 26 };
    rig.zoom(0.5, anchor);
    const goal = rig.goal;
    // The focus has come halfway to the anchor, so the anchor keeps its place on screen.
    expect(goal.focusX).toBeCloseTo(26, 6);
    expect(goal.focusZ).toBeCloseTo(24, 6);
    expect(goal.distance).toBe(20);
  });

  it('does not slide the view when the zoom is already at its limit', () => {
    const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), distance: 8 });
    rig.zoom(0.5, { x: 30, z: 26 });
    expect(rig.goal.focusX).toBe(22);
  });

  it('looks down more steeply the further out it is', () => {
    const near = new CameraRig(LIMITS, { ...overviewOf(LIMITS), distance: 8 });
    const far = new CameraRig(LIMITS, { ...overviewOf(LIMITS), distance: 96 });
    expect(near.zoomLevel).toBe(0);
    expect(far.zoomLevel).toBe(1);
    expect(near.pitch).toBeLessThan(far.pitch);
  });

  it('tilts within limits and never flat or straight down', () => {
    const rig = new CameraRig(LIMITS);
    for (let i = 0; i < 50; i++) rig.tilt(0.2);
    rig.snap();
    expect(rig.pitch).toBeLessThanOrEqual((82 * Math.PI) / 180 + 1e-9);
    for (let i = 0; i < 100; i++) rig.tilt(-0.2);
    rig.snap();
    expect(rig.pitch).toBeGreaterThanOrEqual((12 * Math.PI) / 180 - 1e-9);
  });

  it('turns the short way when sent to a new side', () => {
    const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), yaw: 0.1 });
    rig.flyTo({ yaw: Math.PI * 2 - 0.1 });
    expect(rig.goal.yaw).toBeCloseTo(-0.1, 6);
  });

  it('keeps turning steadily while it spins', () => {
    const rig = new CameraRig(LIMITS);
    const before = rig.goal.yaw;
    rig.spin = 0.5;
    rig.update(2);
    expect(rig.goal.yaw).toBeCloseTo(before + 1, 6);
  });

  it('keeps the same distance from the spot it looks at, whatever the side', () => {
    const rig = new CameraRig(LIMITS, { ...overviewOf(LIMITS), distance: 30 });
    for (const yaw of [0, 1, 2, 3, 4, 5]) {
      rig.flyTo({ yaw });
      rig.snap();
      const place = rig.placement();
      const away = Math.hypot(place.x - place.lookX, place.y - place.lookY, place.z - place.lookZ);
      expect(away).toBeCloseTo(30, 6);
    }
  });

  it('pulls the view back inside when the island changes', () => {
    const rig = new CameraRig(LIMITS);
    rig.flyTo({ focusX: 40, focusZ: 22 });
    rig.setLimits({ ...LIMITS, panRadius: 5 });
    expect(rig.goal.focusX).toBeCloseTo(27, 6);
  });

  it('pulses signed FOV smoothly and returns cleanly without disturbing view or controls', () => {
    const rig = new CameraRig(LIMITS);
    const beforeView = rig.view;
    const beforePlace = rig.placement();

    rig.pulseFov(-3.5, 0.12, 0.42);
    rig.update(0.06);
    expect(rig.placement().fov).toBeLessThan(CAMERA_FOV);
    expect(rig.placement().fov).toBeGreaterThan(CAMERA_FOV - 3.5);

    rig.update(0.06);
    expect(rig.placement().fov).toBeCloseTo(CAMERA_FOV - 3.5, 2);

    // Focus, yaw, distance, and tilt are untouched throughout the pulse.
    expect(rig.view.focusX).toBe(beforeView.focusX);
    expect(rig.view.focusZ).toBe(beforeView.focusZ);
    expect(rig.view.yaw).toBe(beforeView.yaw);
    expect(rig.view.tilt).toBe(beforeView.tilt);
    expect(rig.view.distance).toBeCloseTo(beforeView.distance, 10);
    expect(rig.placement().x).toBeCloseTo(beforePlace.x, 6);
    expect(rig.placement().y).toBeCloseTo(beforePlace.y, 6);
    expect(rig.placement().z).toBeCloseTo(beforePlace.z, 6);

    // Player can still pan freely during an active FOV pulse.
    rig.pan(1, 0, 0.1);
    expect(rig.goal.focusX).not.toBe(beforeView.focusX);

    // Smooth release returns FOV cleanly to CAMERA_FOV.
    rig.update(0.21);
    expect(rig.placement().fov).toBeGreaterThan(CAMERA_FOV - 3.5);
    expect(rig.placement().fov).toBeLessThan(CAMERA_FOV);

    rig.update(0.3);
    expect(rig.placement().fov).toBe(CAMERA_FOV);
  });

  it('clamps extreme or invalid FOV pulses and supports immediate clearFovPulse', () => {
    const rig = new CameraRig(LIMITS);
    rig.pulseFov(Number.NaN);
    rig.update(0.1);
    expect(rig.placement().fov).toBe(CAMERA_FOV);

    rig.pulseFov(-99, 0.1, 0.2);
    rig.update(0.1);
    expect(rig.placement().fov).toBeGreaterThanOrEqual(24);
    expect(rig.placement().fov).toBeCloseTo(CAMERA_FOV - 12, 2);

    rig.clearFovPulse();
    expect(rig.placement().fov).toBe(CAMERA_FOV);
    rig.update(0.1);
    expect(rig.placement().fov).toBe(CAMERA_FOV);
  });
});
