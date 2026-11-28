/**
 * The probe: a small script put into the game's page before the game starts,
 * to count what the game asks the graphics card to do.
 *
 * It needs nothing from the game's own code. It wraps the browser's drawing
 * functions (WebGL 2 and WebGPU) and its frame timer, and writes down for each
 * frame: when it began, how long the game's code ran, how many draw calls it
 * made and roughly how many triangles they held. So it keeps working however
 * the renderer is rebuilt.
 *
 * `installProbe` is sent to the page as text, so it must stand alone: it can
 * use nothing from outside its own body.
 */

/** One frame as the probe saw it. */
export interface FrameSample {
  /** The frame's time stamp from the browser, in milliseconds. */
  t: number;
  /** How long the game's own code ran in this frame, in milliseconds. */
  script: number;
  draws: number;
  /** An estimate: it takes every draw to be made of triangles. */
  triangles: number;
}

export interface Probe {
  /** True once the game has asked for its first frame, so its loop is running. */
  firstFrameAsked: boolean;
  /** Forgets the frames seen so far. */
  reset(): void;
  /** Hands over the frames seen since the last reset, and forgets them. */
  take(): FrameSample[];
}

declare global {
  interface Window {
    __shatterskyProbe?: Probe;
  }
}

export function installProbe(): void {
  type Method = (this: unknown, ...args: never[]) => unknown;
  type Prototype = Record<string, Method | undefined>;

  const samples: FrameSample[] = [];
  let draws = 0;
  let triangles = 0;

  const probe: Probe = {
    firstFrameAsked: false,
    reset: () => {
      samples.length = 0;
    },
    take: () => samples.splice(0),
  };
  window.__shatterskyProbe = probe;

  /** Replaces one drawing function with a copy that counts, then draws as before. */
  const count = (
    holder: Prototype | undefined,
    name: string,
    trianglesOf: (args: number[]) => number,
  ): void => {
    const original = holder?.[name];
    if (holder === undefined || typeof original !== 'function') return;
    holder[name] = function (this: unknown, ...args: never[]): unknown {
      draws += 1;
      const found = trianglesOf(args);
      if (Number.isFinite(found)) triangles += found;
      return original.apply(this, args);
    };
  };

  // WebGL: mode 4 is separate triangles, 5 a strip and 6 a fan.
  const inMode = (mode: number, vertices: number, instances: number): number => {
    if (mode === 4) return Math.floor(vertices / 3) * instances;
    if (mode === 5 || mode === 6) return Math.max(0, vertices - 2) * instances;
    return 0;
  };
  const everything = globalThis as unknown as Record<string, { prototype: Prototype } | undefined>;
  for (const kind of ['WebGL2RenderingContext', 'WebGLRenderingContext']) {
    const gl = everything[kind]?.prototype;
    count(gl, 'drawArrays', (a) => inMode(a[0] ?? 0, a[2] ?? 0, 1));
    count(gl, 'drawElements', (a) => inMode(a[0] ?? 0, a[1] ?? 0, 1));
    count(gl, 'drawRangeElements', (a) => inMode(a[0] ?? 0, a[3] ?? 0, 1));
    count(gl, 'drawArraysInstanced', (a) => inMode(a[0] ?? 0, a[2] ?? 0, a[3] ?? 1));
    count(gl, 'drawElementsInstanced', (a) => inMode(a[0] ?? 0, a[1] ?? 0, a[4] ?? 1));

    // Many draws sent in one call, which three.js uses for batched meshes.
    const getExtension = gl?.getExtension;
    if (gl !== undefined && typeof getExtension === 'function') {
      const seen = new WeakSet<object>();
      gl.getExtension = function (this: unknown, ...args: never[]): unknown {
        const extension = getExtension.apply(this, args) as Prototype | null;
        const name = String((args as unknown as string[])[0]);
        if (extension !== null && name === 'WEBGL_multi_draw' && !seen.has(extension)) {
          seen.add(extension);
          for (const method of [
            'multiDrawArraysWEBGL',
            'multiDrawElementsWEBGL',
            'multiDrawArraysInstancedWEBGL',
            'multiDrawElementsInstancedWEBGL',
          ]) {
            count(extension, method, () => 0);
          }
        }
        return extension;
      };
    }
  }

  // WebGPU: each draw on a render pass or a render bundle.
  for (const kind of ['GPURenderPassEncoder', 'GPURenderBundleEncoder']) {
    const pass = everything[kind]?.prototype;
    count(pass, 'draw', (a) => Math.floor((a[0] ?? 0) / 3) * (a[1] ?? 1));
    count(pass, 'drawIndexed', (a) => Math.floor((a[0] ?? 0) / 3) * (a[1] ?? 1));
    count(pass, 'drawIndirect', () => 0);
    count(pass, 'drawIndexedIndirect', () => 0);
  }

  // Frames. Everything the page does in one frame shares one time stamp.
  const requestFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function (callback: FrameRequestCallback): number {
    probe.firstFrameAsked = true;
    return requestFrame((time: number) => {
      const drawsBefore = draws;
      const trianglesBefore = triangles;
      const started = performance.now();
      try {
        callback(time);
      } finally {
        const script = performance.now() - started;
        const last = samples[samples.length - 1];
        if (last?.t === time) {
          last.script += script;
          last.draws += draws - drawsBefore;
          last.triangles += triangles - trianglesBefore;
        } else {
          samples.push({
            t: time,
            script,
            draws: draws - drawsBefore,
            triangles: triangles - trianglesBefore,
          });
        }
      }
    });
  };
}
