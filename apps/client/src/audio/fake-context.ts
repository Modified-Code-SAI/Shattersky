/**
 * A stand-in for the browser's audio, for tests. It plays nothing: it keeps a
 * record of what it was asked to do.
 */

/** Enough of a browser's audio for the engine to run on, and a record of what it was asked. */
export function fakeContext(state: AudioContextState = 'running') {
  const started: { at: number; rate: number }[] = [];
  const gains: { value: number; target: number }[] = [];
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
      setValueAtTime() {
        return undefined;
      },
      linearRampToValueAtTime() {
        return undefined;
      },
      cancelScheduledValues() {
        return undefined;
      },
    };
  };
  const node = () => ({ connect: () => undefined, disconnect: () => undefined });
  const context = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: node(),
    resume: () => Promise.reject(new Error('The browser said no.')),
    suspend: () => Promise.resolve(),
    createGain: () => {
      const gain = param(1);
      gains.push(gain.record);
      return { ...node(), gain };
    },
    createDynamicsCompressor: () => ({
      ...node(),
      threshold: param(0),
      knee: param(0),
      ratio: param(0),
      attack: param(0),
      release: param(0),
    }),
    createConvolver: () => ({ ...node(), buffer: null }),
    createStereoPanner: () => ({ ...node(), pan: param(0) }),
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: param(0), Q: param(0) }),
    createOscillator: () => ({
      ...node(),
      type: 'sine',
      frequency: param(0),
      detune: param(0),
      start: () => undefined,
      stop: () => undefined,
    }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    // A sound file "decodes" to a buffer that lasts a second for every thousand bytes.
    decodeAudioData: (bytes: ArrayBuffer, done: (buffer: unknown) => void) => {
      done({ duration: bytes.byteLength / 1000 });
      return Promise.resolve();
    },
    createBufferSource: () => {
      const playbackRate = param(1);
      return {
        ...node(),
        buffer: null,
        playbackRate,
        onended: null,
        start: (at: number) => started.push({ at, rate: playbackRate.value }),
        stop: () => undefined,
      };
    },
  };
  return { context: context as unknown as AudioContext, raw: context, started, gains };
}
