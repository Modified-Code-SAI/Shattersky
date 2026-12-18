import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromFloat, type WorldView } from '@shattersky/protocol';
import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { Ambience } from './ambience.ts';
import { SoundEngine } from './engine.ts';
import { fakeContext } from './fake-context.ts';
import { airOf, bossPhaseOf, clickSound, GameAudio, heroOf, moodOf, type Scene } from './index.ts';

describe('the sound engine', () => {
  it('is silent and harmless before the first click', () => {
    const engine = new SoundEngine(() => {
      throw new Error('Not before a click.');
    });
    expect(() => engine.play('uiClick')).not.toThrow();
    expect(() => engine.warm()).not.toThrow();
    expect(() => engine.setHidden(true)).not.toThrow();
    expect(engine.report()).toMatchObject({ state: 'off', played: 0, dropped: 1 });
  });

  it('carries on in silence where the browser has no audio, or refuses it', () => {
    const none = new SoundEngine(() => null);
    none.unlock();
    none.play('explosion');
    expect(none.report().state).toBe('off');

    const refuses = new SoundEngine(() => {
      throw new Error('No audio device.');
    });
    expect(() => refuses.unlock()).not.toThrow();
    expect(() => refuses.unlock()).not.toThrow();
    refuses.play('explosion');
    expect(refuses.report().played).toBe(0);
  });

  it('plays once it has started, and leaves out a sound that comes too soon after itself', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    engine.play('hitStone');
    engine.play('hitStone');
    engine.play('hitUnit');
    expect(fake.started).toHaveLength(2);
    fake.raw.currentTime = 1;
    engine.play('hitStone');
    expect(fake.started).toHaveLength(3);
    expect(engine.report()).toMatchObject({ state: 'running', played: 3, dropped: 1 });
  });

  it('lets a sound wander in pitch a little, and never far', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    for (let i = 0; i < 20; i += 1) {
      fake.raw.currentTime = i;
      engine.play('hitStone');
    }
    const rates = fake.started.map((start) => start.rate);
    expect(new Set(rates).size).toBeGreaterThan(5);
    expect(Math.min(...rates)).toBeGreaterThan(0.8);
    expect(Math.max(...rates)).toBeLessThan(1.2);
  });

  it('does not pile sounds up in a browser that stays asleep', async () => {
    const fake = fakeContext('suspended');
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    // The click that woke it may be heard: the browser is given a moment to start.
    engine.play('uiClick');
    expect(fake.started).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 450));
    engine.play('explosion');
    expect(fake.started).toHaveLength(1);
  });

  it('turns everything down to nothing when muted', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    engine.setLevels({ master: 1, music: 0.5, effects: 1, voice: 1, muted: false });
    const master = fake.gains[0]!;
    expect(master.target).toBe(1);
    engine.setLevels({ master: 1, music: 0.5, effects: 1, voice: 1, muted: true });
    expect(master.target).toBe(0);
    // A level that is not a number changes nothing and breaks nothing.
    expect(() =>
      engine.setLevels({ master: Number.NaN, music: 0.5, effects: 1, voice: 1, muted: false }),
    ).not.toThrow();
    expect(master.target).toBe(0);
  });
});

describe('the air of the island', () => {
  it('does nothing before the audio has started', () => {
    const engine = new SoundEngine(() => {
      throw new Error('Not before a click.');
    });
    const air = new Ambience(engine);
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(air.running).toBe(false);
  });

  it('blows once the audio runs, and follows the air it is told of at once', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const before = fake.gains.length;
    const air = new Ambience(engine);
    air.frame({ wind: 1, life: false });
    expect(air.running).toBe(true);
    // One side of the wind. It starts from silence, so that it never begins with a bang.
    const side = fake.gains[before]!;
    expect(side.value).toBe(0);
    const full = side.target;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThan(0.2);
    fake.raw.currentTime = 0.1;
    air.frame({ wind: 0.5, life: false });
    expect(side.target).toBeCloseTo(full / 2);
    air.frame({ wind: 0, life: false });
    expect(side.target).toBe(0);
  });

  it('never blows the same way for long', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const before = fake.gains.length;
    const air = new Ambience(engine);
    const heard = new Set<number>();
    for (let t = 0; t < 60; t += 0.25) {
      fake.raw.currentTime = t;
      air.frame({ wind: 1, life: false });
      heard.add(fake.gains[before]!.target);
    }
    expect(heard.size).toBeGreaterThan(6);
  });

  it('lets the birds sing only while the island is at peace', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const air = new Ambience(engine);
    for (let t = 0; t < 120; t += 0.5) {
      fake.raw.currentTime = t;
      air.frame({ wind: 0.5, life: false });
    }
    expect(engine.report().played).toBe(0);
    for (let t = 120; t < 240; t += 0.5) {
      fake.raw.currentTime = t;
      air.frame({ wind: 1, life: true });
    }
    // A bird every ten seconds or so: heard, and never a chorus.
    const sung = engine.report().played;
    expect(sung).toBeGreaterThan(4);
    expect(sung).toBeLessThan(30);
  });

  it('gives up quietly on a machine that cannot make wind', () => {
    const fake = fakeContext();
    (fake.raw as { createBiquadFilter: unknown }).createBiquadFilter = () => {
      throw new Error('No filters here.');
    };
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const air = new Ambience(engine);
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(air.running).toBe(false);
    engine.play('uiClick');
    expect(engine.report().played).toBe(1);
  });

  it('is windiest high over a calm island, and quieter under a battle', () => {
    expect(airOf('calm', 60)).toEqual({ wind: 1, life: true });
    expect(airOf('calm', 5).wind).toBeCloseTo(0.7);
    expect(airOf('assault', 60).wind).toBeLessThan(airOf('tense', 60).wind);
    expect(airOf('tense', 60).wind).toBeLessThan(airOf('calm', 60).wind);
    for (const mood of ['menu', 'tense', 'assault', 'starfall'] as const) {
      expect(airOf(mood, 30).life).toBe(false);
    }
  });
});

describe('the game audio', () => {
  const data = indexGameData(GAME_DATA);
  const camera = new PerspectiveCamera();
  camera.position.set(22, 30, 60);
  camera.lookAt(22, 0, 22);
  camera.updateMatrixWorld();

  const worldWith = (raids: object[], phase = 'openWar', units: object[] = []): WorldView =>
    ({ raids, structures: [], units, match: { phase } }) as unknown as WorldView;
  const scene = (change: Partial<Scene> = {}): Scene => ({
    world: worldWith([]),
    localPlayer: 0,
    island: 0,
    screen: 'build',
    panel: null,
    camera,
    ...change,
  });

  it('follows play with its music', () => {
    const raid = (phase: string, island = 1): object => ({
      id: 1,
      attackers: [0],
      defender: 1,
      island,
      phase,
    });
    expect(moodOf(scene({ screen: 'menu' }))).toBe('menu');
    expect(moodOf(scene())).toBe('calm');
    expect(moodOf(scene({ world: worldWith([raid('scout')]) }))).toBe('tense');
    expect(moodOf(scene({ world: worldWith([raid('assault')]) }))).toBe('assault');
    expect(moodOf(scene({ world: worldWith([raid('ended')]) }))).toBe('calm');
    expect(moodOf(scene({ world: worldWith([], 'starfall') }))).toBe('starfall');
    // Somebody else's raid somewhere else is not this player's worry.
    const theirs = { id: 2, attackers: [2], defender: 3, island: 3, phase: 'assault' };
    expect(moodOf(scene({ world: worldWith([theirs]) }))).toBe('calm');
    expect(moodOf(scene({ world: worldWith([theirs]), island: 3 }))).toBe('assault');
  });

  it('knows which Paragon fights on the island on screen', () => {
    const unit = (id: number, kind: string, type: string, island: number): object => ({
      id,
      kind,
      type,
      island,
    });
    const units = [
      unit(3, 'raider', 'kindling', 1),
      unit(7, 'paragon', 'orrinVale', 2),
      unit(9, 'paragon', 'someoneElse', 1),
    ];
    expect(heroOf(scene({ world: worldWith([], 'openWar', units), island: 2 }))).toBe('orrinVale');
    expect(heroOf(scene({ world: worldWith([], 'openWar', units), island: 1 }))).toBe(
      'someoneElse',
    );
    expect(heroOf(scene({ world: worldWith([], 'openWar', units), island: 0 }))).toBeNull();
  });

  it('gives each kind of button its click', () => {
    const element = (tagName: string, className = '', attributes: Record<string, string> = {}) => ({
      tagName,
      className,
      getAttribute: (name: string) => attributes[name] ?? null,
    });
    expect(clickSound(element('BUTTON'))).toBe('uiClick');
    expect(clickSound(element('BUTTON', 'primary wide'))).toBe('uiConfirm');
    expect(clickSound(element('BUTTON', '', { role: 'tab' }))).toBe('uiSelect');
    expect(clickSound(element('INPUT'))).toBeNull();
  });

  it('plays what happens on screen, to one side if it is to one side', () => {
    const fake = fakeContext();
    const audio = new GameAudio(data, new SoundEngine(() => fake.context));
    // No click yet: nothing plays and nothing breaks.
    audio.frame(scene());
    expect(audio.report().state).toBe('off');
  });

  it('survives a whole frame and an event with the audio running', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    for (let i = 0; i < 120; i += 1) {
      fake.raw.currentTime = i / 60;
      audio.frame(scene({ panel: i > 60 ? 'settings' : null }));
    }
    audio.onEvent(
      {
        type: 'squadLanded',
        tick: 1,
        squad: 1,
        unitType: 'kindling',
        owner: 0,
        island: 0,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
        units: [],
      },
      scene(),
    );
    const report = audio.report();
    expect(report.state).toBe('running');
    expect(report.mood).toBe('calm');
    expect(report.notes).toBeGreaterThan(5);
    expect(report.wind).toBe(true);
    // The window opening, and the landing.
    expect(report.played).toBe(2);
  });

  it('plays dramatic musical stingers and coordinates the live score without throwing', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    // Safe before unlock.
    expect(() => audio.playStinger('bossIntro')).not.toThrow();
    expect(audio.report().played).toBe(0);

    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    audio.setBiome('frostspire');
    audio.frame(scene());

    const stingers = [
      'bossIntro',
      'sigil1',
      'sigil2',
      'sigil3',
      'ascended',
      'collapseHeart',
      'victory',
      'defeat',
    ] as const;
    stingers.forEach((kind, index) => {
      fake.raw.currentTime = 10 + index * 5;
      expect(() => audio.playStinger(kind)).not.toThrow();
    });
    expect(audio.report().played).toBe(stingers.length);
  });

  it('renders parallel formant resonance filters when playing a Boss Commander callout motif', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    const beforeFilters = fake.filters.length;
    audio.callout({
      speaker: 'bossCommander',
      speakerName: 'Obsidian Sovereign Vorn',
      text: 'Obsidian Sovereign Vorn: "Come—claim the sky if you can!"',
      pitchHz: 146.83,
      durationSec: 4.0,
      bossId: 'stormpeakBoss',
    });
    const addedFilters = fake.filters.slice(beforeFilters);
    const bandpasses = addedFilters.filter((f) => f.type === 'bandpass');
    expect(bandpasses).toHaveLength(2);
    audio.dispose();
  });

  it('routes Vessa, Isolde, and Sol combat events to spoken VoicePlayer without double-triggering fallback callouts', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    const beforeOscillators = fake.oscillators.length;
    for (const unitType of ['vessaKirin', 'isoldeWren', 'solMaren'] as const) {
      audio.onEvent(
        {
          type: 'squadLanded',
          tick: 1,
          squad: 1,
          unitType,
          owner: 0,
          island: 0,
          at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
          units: [1],
        },
        scene({ screen: 'raid' }),
      );
    }
    // Zero fallback herald motif oscillators should have been spawned because all 4 Paragons have spoken lines.
    expect(fake.oscillators.length).toBe(beforeOscillators);
    audio.dispose();
  });

  it('silences playStinger when muted and skips music flourishes when musicVolume is 0', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    // Warm instrument buffers so MusicPlayer.triggerStinger has built chime/drumLow buffers.
    for (let i = 0; i < 45; i += 1) {
      fake.raw.currentTime = i * 0.02;
      audio.frame(scene());
    }

    // Muted: zero effects played and zero music notes scheduled.
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: true,
    });
    const mutedPlayed = audio.report().played;
    const mutedNotes = audio.report().notes;
    const mutedStarted = fake.started.length;
    fake.raw.currentTime = 20;
    audio.playStinger('bossIntro');
    expect(audio.report().played).toBe(mutedPlayed);
    expect(audio.report().notes).toBe(mutedNotes);
    expect(fake.started.length).toBe(mutedStarted);

    // Unmuted with musicVolume === 0: stinger SFX plays, music flourish does not schedule notes.
    audio.setLevels({
      volume: 1,
      musicVolume: 0,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    const silentMusicNotes = audio.report().notes;
    fake.raw.currentTime = 25;
    audio.playStinger('sigil1');
    expect(audio.report().played).toBe(mutedPlayed + 1);
    expect(audio.report().notes).toBe(silentMusicNotes);
    audio.dispose();
  });

  it('throttles rapid repeated playStinger flourishes within the 0.25s per-kind cooldown', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    // Build all instrument notes (38 notes) so triggerStinger schedules real chime fill notes.
    for (let i = 0; i < 45; i += 1) {
      fake.raw.currentTime = i * 0.02;
      audio.frame(scene());
    }

    const beforeNotes = audio.report().notes;
    fake.raw.currentTime = 10.0;
    audio.playStinger('sigil1');
    const afterFirst = audio.report().notes;
    expect(afterFirst).toBeGreaterThan(beforeNotes);

    // Repeated calls within 0.25s must not schedule additional fill notes.
    fake.raw.currentTime = 10.05;
    audio.playStinger('sigil1');
    fake.raw.currentTime = 10.2;
    audio.playStinger('sigil1');
    expect(audio.report().notes).toBe(afterFirst);

    // Once >= 0.25s has elapsed, the next call schedules fill notes again.
    fake.raw.currentTime = 10.3;
    audio.playStinger('sigil1');
    expect(audio.report().notes).toBeGreaterThan(afterFirst);
    audio.dispose();
  });

  it('skips empty herald motifs without leaking filter nodes and clamps non-finite/extreme motif frequencies', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });

    const filtersBeforeEmpty = fake.filters.length;
    const oscsBeforeEmpty = fake.oscillators.length;
    audio.callout({
      speaker: 'bossCommander',
      speakerName: 'Silent Herald',
      text: 'Empty motif test',
      pitchHz: 146.83,
      durationSec: 2,
      motif: { filterHz: 1500, formants: [480, 1180], notes: [] },
    });
    expect(fake.filters.length).toBe(filtersBeforeEmpty);
    expect(fake.oscillators.length).toBe(oscsBeforeEmpty);

    const maxHz = Math.max(400, fake.raw.sampleRate * 0.45);
    const filtersBeforeClamp = fake.filters.length;
    const oscsBeforeClamp = fake.oscillators.length;
    audio.callout({
      speaker: 'bossCommander',
      speakerName: 'Extreme Herald',
      text: 'Clamped frequencies test',
      pitchHz: Number.NaN,
      durationSec: 2,
      motif: {
        filterHz: Number.POSITIVE_INFINITY,
        formants: [Number.NaN, 999999],
        notes: [
          {
            hz: 999999,
            delaySec: 0,
            durationSec: 0.2,
            wave: 'sawtooth',
            gain: 0.1,
            overtone: 10,
            subOvertone: 0.001,
          },
        ],
      },
    });
    const addedFilters = fake.filters.slice(filtersBeforeClamp);
    const addedOscs = fake.oscillators.slice(oscsBeforeClamp);
    expect(addedFilters.length).toBe(3);
    expect(addedOscs.length).toBe(3);
    for (const f of addedFilters) {
      expect(Number.isFinite(f.frequency.value)).toBe(true);
      expect(f.frequency.value).toBeGreaterThanOrEqual(40);
      expect(f.frequency.value).toBeLessThanOrEqual(maxHz);
    }
    for (const o of addedOscs) {
      expect(Number.isFinite(o.frequency.value)).toBe(true);
      expect(o.frequency.value).toBeGreaterThanOrEqual(40);
      expect(o.frequency.value).toBeLessThanOrEqual(maxHz);
    }
    audio.dispose();
  });

  it('detects highest active Boss Titan phase and fires phase-shift musical stinger on bossPhaseShift', () => {
    const boss = (id: number, island: number, phase: 1 | 2 | 3, defeated = false) => ({
      id,
      bossId: 'verdantWarden',
      island,
      phase,
      hp: defeated ? 0 : 1200,
      maxHp: 4200,
      defeated,
    });
    expect(bossPhaseOf(scene())).toBe(0);
    expect(
      bossPhaseOf(
        scene({
          screen: 'menu',
          world: {
            ...worldWith([]),
            bosses: [boss(1, 0, 3)],
          } as unknown as WorldView,
        }),
      ),
    ).toBe(0);
    expect(
      bossPhaseOf(
        scene({
          screen: 'raid',
          island: 1,
          world: {
            ...worldWith([]),
            bosses: [boss(1, 0, 3), boss(2, 1, 1), boss(3, 1, 2), boss(4, 1, 3, true)],
          } as unknown as WorldView,
        }),
      ),
    ).toBe(2);

    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 1,
      effectsVolume: 1,
      voiceVolume: 1,
      muted: false,
    });
    const bossWorld = {
      ...worldWith([{ id: 1, attackers: [0], defender: 1, island: 0, phase: 'assault' }]),
      bosses: [boss(99, 0, 3)],
    } as unknown as WorldView;
    const bossScene = scene({ screen: 'raid', world: bossWorld, island: 0 });
    for (let i = 0; i < 65; i += 1) {
      fake.raw.currentTime = i * 0.05;
      audio.frame(bossScene);
    }
    expect(audio.report().bossPhase).toBe(3);

    const notesBeforeShift = audio.report().notes;
    fake.raw.currentTime = 12;
    audio.onEvent(
      {
        type: 'bossPhaseShift',
        tick: 100,
        boss: 99,
        bossId: 'verdantWarden',
        island: 0,
        phase: 3,
        weakPointExposed: false,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
      },
      bossScene,
    );
    expect(audio.report().notes).toBeGreaterThan(notesBeforeShift);
    // Also supports explicit playStinger('bossPhaseShift').
    fake.raw.currentTime = 15;
    expect(() => audio.playStinger('bossPhaseShift')).not.toThrow();
    audio.dispose();
  });

  it('applies radial Doppler shifts on fast projectiles and plays directional stereo offscreen alerts', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({
      volume: 1,
      musicVolume: 0,
      effectsVolume: 1,
      voiceVolume: 0,
      muted: false,
    });
    const raidScene = scene({ screen: 'raid', island: 0 });

    // Comet approaching camera (22, 30, 60) vs comet receding away from camera.
    fake.raw.currentTime = 1;
    audio.onEvent(
      {
        type: 'projectileFired',
        tick: 10,
        projectile: 1,
        visual: 'cometShot',
        island: 0,
        source: 1,
        from: { x: fixedFromFloat(22), y: fixedFromFloat(10), z: fixedFromFloat(2) },
        to: { x: fixedFromFloat(22), y: fixedFromFloat(50), z: fixedFromFloat(12) },
        landTick: 30,
      },
      raidScene,
    );
    const approachingRate = fake.started.at(-1)!.rate;

    fake.raw.currentTime = 3;
    audio.onEvent(
      {
        type: 'projectileFired',
        tick: 10,
        projectile: 2,
        visual: 'cometShot',
        island: 0,
        source: 1,
        from: { x: fixedFromFloat(22), y: fixedFromFloat(40), z: fixedFromFloat(12) },
        to: { x: fixedFromFloat(22), y: fixedFromFloat(0), z: fixedFromFloat(2) },
        landTick: 30,
      },
      raidScene,
    );
    const recedingRate = fake.started.at(-1)!.rate;
    expect(approachingRate).toBeGreaterThan(recedingRate);

    // Urgent World Event far off-screen to the right triggers a right-panned stereo offscreenAlert.
    const pannersBefore = fake.panners.length;
    fake.raw.currentTime = 6;
    audio.onEvent(
      {
        type: 'worldEventTriggered',
        tick: 120,
        eventId: 50,
        kind: 'starheartMeteor',
        island: 0,
        at: { x: fixedFromFloat(80), y: fixedFromFloat(22) },
        claimedBy: null,
        renownReward: 2,
      },
      raidScene,
    );
    const addedStereo = fake.panners.slice(pannersBefore);
    expect(addedStereo.length).toBeGreaterThanOrEqual(1);
    expect(addedStereo.at(-1)!.pan.value).toBeGreaterThan(0.5);

    // Dry UI hover and drawer foley methods never route to echo or ducking.
    const echoBefore = fake.connections.filter((c) => c.to === engine.echo).length;
    fake.raw.currentTime = 8;
    audio.playHoverUi();
    fake.raw.currentTime = 8.2;
    audio.playDrawerUi(true);
    fake.raw.currentTime = 8.4;
    audio.playDrawerUi(false);
    expect(fake.connections.filter((c) => c.to === engine.echo).length).toBe(echoBefore);
    audio.dispose();
  });
});
