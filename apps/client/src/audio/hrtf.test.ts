import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { SoundEngine } from './engine.ts';
import { fakeContext } from './fake-context.ts';
import {
  antiFatigueJitter,
  DOPPLER_MAX,
  DOPPLER_MIN,
  dopplerRate,
  HRTF_MAX_DISTANCE,
  HRTF_REF_DISTANCE,
  HRTF_ROLLOFF_FACTOR,
  HrtfPannerPool,
  listenerPoseFromCamera,
  offscreenDirection,
  syncAudioListener,
} from './hrtf.ts';

describe('pooled 3D HRTF spatializer', () => {
  it('configures pooled PannerNodes with HRTF inverse-distance parameters and reuses them', () => {
    const fake = fakeContext();
    const pool = new HrtfPannerPool(fake.context, { maxSize: 2 });
    expect(pool.supported).toBe(true);

    const first = pool.acquire({ x: 10, y: 2, z: 18 }, 0.5);
    expect(first).not.toBeNull();
    expect(pool.inUse).toBe(1);
    expect(pool.totalCreated).toBe(1);
    expect(fake.panners3d).toHaveLength(1);
    expect(fake.panners3d[0]).toMatchObject({
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: HRTF_REF_DISTANCE,
      maxDistance: HRTF_MAX_DISTANCE,
      rolloffFactor: HRTF_ROLLOFF_FACTOR,
    });
    expect(fake.panners3d[0]!.positionX.value).toBe(10);
    expect(fake.panners3d[0]!.positionY.value).toBe(2);
    expect(fake.panners3d[0]!.positionZ.value).toBe(18);

    const second = pool.acquire({ x: 30, y: 4, z: 25 }, 0.6);
    expect(second).not.toBeNull();
    expect(pool.inUse).toBe(2);
    // At maxSize: third simultaneous acquire returns null so caller can fall back to stereo.
    expect(pool.acquire({ x: 5, y: 0, z: 5 }, 0.7)).toBeNull();

    // Releasing returns node to idle pool and disconnects it; next acquire reuses without allocating.
    pool.release(first!);
    pool.release(first!); // idempotent
    expect(pool.inUse).toBe(1);
    expect(pool.available).toBe(1);
    expect(fake.panners3d[0]!.disconnected).toBe(1);

    const reused = pool.acquire({ x: 4, y: 1, z: 9 }, 0.8);
    expect(reused).toBe(first);
    expect(pool.totalCreated).toBe(2);
    expect(fake.panners3d).toHaveLength(2);
    expect(fake.panners3d[0]!.positionX.value).toBe(4);
    expect(fake.panners3d[0]!.positionZ.value).toBe(9);

    pool.dispose();
    expect(pool.inUse).toBe(0);
    expect(pool.available).toBe(0);
    expect(pool.acquire({ x: 0, y: 0, z: 0 })).toBeNull();
  });

  it('reports unsupported cleanly when createPanner is unavailable', () => {
    const fake = fakeContext('running', { supportsPanner: false });
    const pool = new HrtfPannerPool(fake.context);
    expect(pool.supported).toBe(false);
    expect(pool.acquire({ x: 12, y: 0, z: 12 })).toBeNull();
  });

  it('syncs WebAudio AudioListener position and orientation from a Three.js camera', () => {
    const fake = fakeContext();
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    camera.position.set(22, 30, 60);
    camera.lookAt(22, 0, 22);
    camera.updateMatrixWorld();

    const pose = listenerPoseFromCamera(camera);
    expect(pose.position.x).toBeCloseTo(22, 4);
    expect(pose.position.y).toBeCloseTo(30, 4);
    expect(pose.position.z).toBeCloseTo(60, 4);
    // Looking south-to-north (-z) and downward (-y).
    expect(pose.forward.z).toBeLessThan(-0.5);
    expect(pose.forward.y).toBeLessThan(-0.3);
    expect(pose.up.y).toBeGreaterThan(0.5);

    expect(syncAudioListener(fake.context, pose)).toBe(true);
    expect(fake.listener.positionX.value).toBeCloseTo(22, 4);
    expect(fake.listener.positionY.value).toBeCloseTo(30, 4);
    expect(fake.listener.positionZ.value).toBeCloseTo(60, 4);
    expect(fake.listener.forwardZ.value).toBeCloseTo(pose.forward.z, 4);
    expect(fake.listener.upY.value).toBeCloseTo(pose.up.y, 4);

    // Legacy setPosition / setOrientation fallback when AudioParams are absent.
    let legacyPos: number[] = [];
    let legacyOrient: number[] = [];
    const legacyCtx = {
      currentTime: 1,
      listener: {
        setPosition: (x: number, y: number, z: number) => {
          legacyPos = [x, y, z];
        },
        setOrientation: (
          fx: number,
          fy: number,
          fz: number,
          ux: number,
          uy: number,
          uz: number,
        ) => {
          legacyOrient = [fx, fy, fz, ux, uy, uz];
        },
      },
    } as unknown as AudioContext;
    expect(syncAudioListener(legacyCtx, pose)).toBe(true);
    expect(legacyPos[0]).toBeCloseTo(22, 4);
    expect(legacyOrient[2]).toBeCloseTo(pose.forward.z, 4);
  });
});

describe('radial velocity Doppler & anti-fatigue jitter', () => {
  it('shifts pitch up on approach, down on recession, neutral perpendicular, and clamps to [0.78, 1.28]', () => {
    const listener = { x: 0, y: 0, z: 0 };
    const source = { x: 20, y: 0, z: 0 };

    const approaching = dopplerRate(source, { x: -18, y: 0, z: 0 }, listener);
    const receding = dopplerRate(source, { x: 18, y: 0, z: 0 }, listener);
    const perpendicular = dopplerRate(source, { x: 0, y: 0, z: 25 }, listener);
    const still = dopplerRate(source, { x: 0, y: 0, z: 0 }, listener);

    expect(approaching).toBeGreaterThan(1.1);
    expect(approaching).toBeLessThanOrEqual(DOPPLER_MAX);
    expect(receding).toBeLessThan(0.9);
    expect(receding).toBeGreaterThanOrEqual(DOPPLER_MIN);
    expect(perpendicular).toBeCloseTo(1, 6);
    expect(still).toBe(1);

    // Extreme velocities clamp safely without division-by-zero or negative frequencies.
    expect(dopplerRate(source, { x: -500, y: 0, z: 0 }, listener)).toBe(DOPPLER_MAX);
    expect(dopplerRate(source, { x: 500, y: 0, z: 0 }, listener)).toBe(DOPPLER_MIN);

    // Coincident / non-finite inputs safely return 1.
    expect(dopplerRate(listener, { x: 20, y: 0, z: 0 }, listener)).toBe(1);
    expect(dopplerRate(source, { x: Number.NaN, y: 0, z: 0 }, listener)).toBe(1);
  });

  it('applies progressive anti-fatigue pitch micro-variance and presence EQ softening on rapid repeats', () => {
    const isolated = antiFatigueJitter(0, 0.2, 0.8);
    expect(isolated.pitchScale).toBe(1);
    expect(isolated.eqGainDb).toBe(0);

    const light = antiFatigueJitter(1, 0.1, 0.25);
    const heavy = antiFatigueJitter(7, 0.9, 0.75);
    expect(light.eqGainDb).toBeLessThan(0);
    expect(heavy.eqGainDb).toBeLessThan(light.eqGainDb);
    expect(light.pitchScale).toBeGreaterThanOrEqual(0.93);
    expect(heavy.pitchScale).toBeLessThanOrEqual(1.06);
    expect(light.eqFrequencyHz).not.toBe(heavy.eqFrequencyHz);
    expect(light.eqFrequencyHz).toBeGreaterThanOrEqual(2400);
    expect(heavy.eqFrequencyHz).toBeLessThanOrEqual(4200);
  });

  it('detects off-screen world positions and computes non-inverting left/right directional stereo pan', () => {
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    camera.position.set(22, 30, 60);
    camera.lookAt(22, 0, 22);
    camera.updateMatrixWorld();

    expect(offscreenDirection({ x: 22, y: 0, z: 22 }, camera).offscreen).toBe(false);

    const right = offscreenDirection({ x: 75, y: 0, z: 22 }, camera);
    expect(right.offscreen).toBe(true);
    expect(right.pan).toBeGreaterThan(0.5);

    const left = offscreenDirection({ x: -30, y: 0, z: 22 }, camera);
    expect(left.offscreen).toBe(true);
    expect(left.pan).toBeLessThan(-0.5);

    const behindRight = offscreenDirection({ x: 45, y: 0, z: 95 }, camera);
    expect(behindRight.offscreen).toBe(true);
    expect(behindRight.pan).toBeGreaterThan(0.3);
  });
});

describe('SoundEngine HRTF pooling, stereo fallback, and anti-fatigue integration', () => {
  it('uses pooled HRTF PannerNodes when supported and releases/reuses them as voices end', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    expect(engine.hrtfSupported).toBe(true);

    engine.play('hitStone', { position: { x: 14, y: 0, z: 24 }, pan: -0.4, spatialGain: 0.7 });
    expect(fake.panners3d).toHaveLength(1);
    expect(fake.panners).toHaveLength(0);
    expect(engine.hrtfPoolInUse).toBe(1);

    fake.finishAll();
    expect(engine.hrtfPoolInUse).toBe(0);
    expect(engine.hrtfPoolAvailable).toBe(1);

    fake.raw.currentTime = 1;
    engine.play('hitStone', { position: { x: 30, y: 1, z: 18 }, pan: 0.4, spatialGain: 0.7 });
    expect(fake.panners3d).toHaveLength(1);
    expect(fake.panners3d[0]!.positionX.value).toBe(30);
    engine.dispose();
  });

  it('falls back gracefully to StereoPannerNode when createPanner is unavailable', () => {
    const fake = fakeContext('running', { supportsPanner: false });
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    expect(engine.hrtfSupported).toBe(false);

    engine.play('hitStone', { position: { x: 34, y: 0, z: 22 }, pan: 0.55, spatialGain: 0.65 });
    expect(fake.panners3d).toHaveLength(0);
    expect(fake.panners).toHaveLength(1);
    expect(fake.panners[0]!.pan.value).toBeCloseTo(0.55, 4);
    expect(engine.report().played).toBe(1);
    expect(engine.report().hrtf).toBe(false);
    engine.dispose();
  });

  it('applies peaking anti-fatigue EQ on rapid repeated combat impacts while keeping UI bus 100% dry', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();

    // First hit: isolated, no anti-fatigue peaking EQ needed.
    fake.raw.currentTime = 1.0;
    engine.play('hitUnit');
    expect(fake.filters.filter((f) => f.type === 'peaking')).toHaveLength(0);

    // Rapid repeated hits within 0.45s window trigger peaking anti-fatigue presence EQ.
    fake.raw.currentTime = 1.1;
    engine.play('hitUnit');
    fake.raw.currentTime = 1.2;
    engine.play('hitUnit');
    const peaking = fake.filters.filter((f) => f.type === 'peaking');
    expect(peaking.length).toBeGreaterThanOrEqual(2);
    expect(peaking[0]!.gain.value).toBeLessThan(0);
    expect(peaking[1]!.gain.value).toBeLessThan(peaking[0]!.gain.value);

    // Rapid UI hover & drawer sounds stay 100% dry on the UI bus: zero peaking EQ, zero echo send.
    const filtersBeforeUi = fake.filters.length;
    const echoNode = engine.echo;
    const echoBeforeUi = fake.connections.filter((c) => c.to === echoNode).length;
    fake.raw.currentTime = 2.0;
    engine.play('uiHover', { bus: 'ui' });
    fake.raw.currentTime = 2.08;
    engine.play('uiHover', { bus: 'ui' });
    fake.raw.currentTime = 2.18;
    engine.play('uiDrawer', { bus: 'ui' });
    expect(fake.filters.length).toBe(filtersBeforeUi);
    expect(fake.connections.filter((c) => c.to === echoNode).length).toBe(echoBeforeUi);
    engine.dispose();
  });
});
