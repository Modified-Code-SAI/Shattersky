/**
 * A stand-in for the browser's audio, for tests. It plays nothing: it keeps a
 * record of what it was asked to do.
 */

export interface FakeContextOptions {
  /** When false, omits `createPanner` to exercise the StereoPannerNode fallback path. Defaults to true. */
  readonly supportsPanner?: boolean;
}

/** Enough of a browser's audio for the engine to run on, and a record of what it was asked. */
export function fakeContext(
  state: AudioContextState = 'running',
  options: FakeContextOptions = {},
) {
  const started: { at: number; rate: number }[] = [];
  const stopped: { at: number | undefined }[] = [];
  const gains: { value: number; target: number }[] = [];
  const filters: {
    type: string;
    frequency: { value: number; target: number };
    Q: { value: number; target: number };
    gain: { value: number; target: number };
  }[] = [];
  const panners: { pan: { value: number; target: number } }[] = [];
  const panners3d: {
    panningModel: string;
    distanceModel: string;
    refDistance: number;
    maxDistance: number;
    rolloffFactor: number;
    coneInnerAngle: number;
    coneOuterAngle: number;
    coneOuterGain: number;
    positionX: { value: number; target: number };
    positionY: { value: number; target: number };
    positionZ: { value: number; target: number };
    disconnected: number;
  }[] = [];
  const oscillators: {
    type: string;
    frequency: { value: number; target: number };
    started: boolean;
    stopped: boolean;
  }[] = [];
  const connections: { from: unknown; to: unknown }[] = [];

  const param = (value: number) => {
    const record = { value, target: value };
    return {
      record,
      get value() {
        return record.value;
      },
      set value(next: number) {
        record.value = next;
        record.target = next;
      },
      setTargetAtTime(next: number) {
        record.target = next;
      },
      setValueAtTime(next: number) {
        record.value = next;
        record.target = next;
      },
      linearRampToValueAtTime(next: number) {
        record.target = next;
      },
      exponentialRampToValueAtTime(next: number) {
        record.target = next;
      },
      cancelScheduledValues() {
        return undefined;
      },
      cancelAndHoldAtTime() {
        return undefined;
      },
    };
  };
  const makeNode = (onDisconnect?: () => void) => {
    const self: { connect: (target: unknown) => void; disconnect: () => void } = {
      connect: (target: unknown) => {
        connections.push({ from: self, to: target });
      },
      disconnect: () => {
        onDisconnect?.();
      },
    };
    return self;
  };

  const listenerPosX = param(0);
  const listenerPosY = param(0);
  const listenerPosZ = param(0);
  const listenerFwdX = param(0);
  const listenerFwdY = param(0);
  const listenerFwdZ = param(-1);
  const listenerUpX = param(0);
  const listenerUpY = param(1);
  const listenerUpZ = param(0);
  const listenerRecord = {
    positionX: listenerPosX.record,
    positionY: listenerPosY.record,
    positionZ: listenerPosZ.record,
    forwardX: listenerFwdX.record,
    forwardY: listenerFwdY.record,
    forwardZ: listenerFwdZ.record,
    upX: listenerUpX.record,
    upY: listenerUpY.record,
    upZ: listenerUpZ.record,
  };
  const listener = {
    positionX: listenerPosX,
    positionY: listenerPosY,
    positionZ: listenerPosZ,
    forwardX: listenerFwdX,
    forwardY: listenerFwdY,
    forwardZ: listenerFwdZ,
    upX: listenerUpX,
    upY: listenerUpY,
    upZ: listenerUpZ,
    setPosition: (x: number, y: number, z: number) => {
      listenerPosX.value = x;
      listenerPosY.value = y;
      listenerPosZ.value = z;
    },
    setOrientation: (fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) => {
      listenerFwdX.value = fx;
      listenerFwdY.value = fy;
      listenerFwdZ.value = fz;
      listenerUpX.value = ux;
      listenerUpY.value = uy;
      listenerUpZ.value = uz;
    },
  };

  const createPanner = () => {
    const positionX = param(0);
    const positionY = param(0);
    const positionZ = param(0);
    const record = {
      panningModel: 'equalpower',
      distanceModel: 'inverse',
      refDistance: 1,
      maxDistance: 10000,
      rolloffFactor: 1,
      coneInnerAngle: 360,
      coneOuterAngle: 360,
      coneOuterGain: 0,
      positionX: positionX.record,
      positionY: positionY.record,
      positionZ: positionZ.record,
      disconnected: 0,
    };
    panners3d.push(record);
    return {
      ...makeNode(() => {
        record.disconnected += 1;
      }),
      get panningModel() {
        return record.panningModel;
      },
      set panningModel(next: string) {
        record.panningModel = next;
      },
      get distanceModel() {
        return record.distanceModel;
      },
      set distanceModel(next: string) {
        record.distanceModel = next;
      },
      get refDistance() {
        return record.refDistance;
      },
      set refDistance(next: number) {
        record.refDistance = next;
      },
      get maxDistance() {
        return record.maxDistance;
      },
      set maxDistance(next: number) {
        record.maxDistance = next;
      },
      get rolloffFactor() {
        return record.rolloffFactor;
      },
      set rolloffFactor(next: number) {
        record.rolloffFactor = next;
      },
      get coneInnerAngle() {
        return record.coneInnerAngle;
      },
      set coneInnerAngle(next: number) {
        record.coneInnerAngle = next;
      },
      get coneOuterAngle() {
        return record.coneOuterAngle;
      },
      set coneOuterAngle(next: number) {
        record.coneOuterAngle = next;
      },
      get coneOuterGain() {
        return record.coneOuterGain;
      },
      set coneOuterGain(next: number) {
        record.coneOuterGain = next;
      },
      positionX,
      positionY,
      positionZ,
      setPosition: (x: number, y: number, z: number) => {
        positionX.value = x;
        positionY.value = y;
        positionZ.value = z;
      },
    };
  };

  const sources: { onended: (() => void) | null }[] = [];
  const context = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: makeNode(),
    listener,
    resume: () => Promise.reject(new Error('The browser said no.')),
    suspend: () => Promise.resolve(),
    createGain: () => {
      const gain = param(1);
      gains.push(gain.record);
      return { ...makeNode(), gain };
    },
    createDynamicsCompressor: () => ({
      ...makeNode(),
      threshold: param(0),
      knee: param(0),
      ratio: param(0),
      attack: param(0),
      release: param(0),
    }),
    createConvolver: () => ({ ...makeNode(), buffer: null }),
    createStereoPanner: () => {
      const pan = param(0);
      panners.push({ pan: pan.record });
      return { ...makeNode(), pan };
    },
    ...(options.supportsPanner === false ? {} : { createPanner }),
    createBiquadFilter: () => {
      const frequency = param(0);
      const Q = param(0);
      const gain = param(0);
      const record = {
        type: 'lowpass',
        frequency: frequency.record,
        Q: Q.record,
        gain: gain.record,
      };
      filters.push(record);
      return {
        ...makeNode(),
        get type() {
          return record.type;
        },
        set type(next: string) {
          record.type = next;
        },
        frequency,
        Q,
        gain,
      };
    },
    createOscillator: () => {
      const frequency = param(0);
      const record = { type: 'sine', frequency: frequency.record, started: false, stopped: false };
      oscillators.push(record);
      return {
        ...makeNode(),
        get type() {
          return record.type;
        },
        set type(next: string) {
          record.type = next;
        },
        frequency,
        detune: param(0),
        onended: null,
        start: () => {
          record.started = true;
        },
        stop: () => {
          record.stopped = true;
        },
      };
    },
    createBuffer: (_channels: number, length: number, sampleRate = 8000) => {
      const data = new Float32Array(length);
      return {
        length,
        sampleRate,
        duration: length / Math.max(1, sampleRate),
        getChannelData: () => data,
      };
    },
    // A sound file "decodes" to a buffer that lasts a second for every thousand bytes.
    decodeAudioData: (bytes: ArrayBuffer, done: (buffer: unknown) => void) => {
      done({ duration: bytes.byteLength / 1000 });
      return Promise.resolve();
    },
    createBufferSource: () => {
      const playbackRate = param(1);
      const source = {
        ...makeNode(),
        buffer: null,
        loop: false,
        playbackRate,
        onended: null as (() => void) | null,
        start: (at: number) => started.push({ at, rate: playbackRate.value }),
        stop: (at?: number) => stopped.push({ at }),
      };
      sources.push(source);
      return source;
    },
  };
  const finishAll = (): void => {
    for (const source of sources) {
      const handler = source.onended;
      source.onended = null;
      handler?.();
    }
  };
  return {
    context: context as unknown as AudioContext,
    raw: context,
    listener: listenerRecord,
    started,
    stopped,
    gains,
    filters,
    panners,
    panners3d,
    oscillators,
    connections,
    finishAll,
  };
}
