/**
 * A stand-in for the browser's audio, for tests. It plays nothing: it keeps a
 * record of what it was asked to do.
 */

/** Enough of a browser's audio for the engine to run on, and a record of what it was asked. */
export function fakeContext(state: AudioContextState = 'running') {
  const started: { at: number; rate: number }[] = [];
  const stopped: { at: number | undefined }[] = [];
  const gains: { value: number; target: number }[] = [];
  const filters: {
    type: string;
    frequency: { value: number; target: number };
    Q: { value: number; target: number };
  }[] = [];
  const panners: { pan: { value: number; target: number } }[] = [];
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
  const makeNode = () => {
    const self: { connect: (target: unknown) => void; disconnect: () => void } = {
      connect: (target: unknown) => {
        connections.push({ from: self, to: target });
      },
      disconnect: () => undefined,
    };
    return self;
  };
  const context = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: makeNode(),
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
    createBiquadFilter: () => {
      const frequency = param(0);
      const Q = param(0);
      const record = { type: 'lowpass', frequency: frequency.record, Q: Q.record };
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
      return {
        ...makeNode(),
        buffer: null,
        loop: false,
        playbackRate,
        onended: null,
        start: (at: number) => started.push({ at, rate: playbackRate.value }),
        stop: (at?: number) => stopped.push({ at }),
      };
    },
  };
  return {
    context: context as unknown as AudioContext,
    raw: context,
    started,
    stopped,
    gains,
    filters,
    panners,
    oscillators,
    connections,
  };
}
