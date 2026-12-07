/**
 * Starts the graphics: WebGPU where the browser has it and it can be trusted,
 * and WebGL 2 everywhere else. Then says which one it got, and whether a real
 * graphics card is behind it.
 */
import { NoToneMapping, PCFShadowMap, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';
import { isStrongCard, type MachineHints } from './quality.ts';

export type BackendName = 'WebGPU' | 'WebGL 2';

export interface Gpu {
  readonly renderer: WebGPURenderer;
  readonly backend: BackendName;
  readonly hints: MachineHints;
  /** What is doing the drawing, as the browser names it. Empty when it tells nothing. */
  readonly card: string;
}

/** Names that graphics drivers give themselves when the processor is doing the drawing. */
const SOFTWARE = /swiftshader|llvmpipe|software|basic render|warp/i;

/** What the browser says is doing the drawing, and whether it says it is a stand-in for a graphics card. */
function cardOf(renderer: WebGPURenderer, webgpu: boolean): { name: string; fallback: boolean } {
  try {
    if (webgpu) {
      const device = (renderer.backend as { device?: GPUDevice | null }).device;
      const info = device?.adapterInfo;
      if (info === undefined) return { name: '', fallback: false };
      const fallback = (info as { isFallbackAdapter?: boolean }).isFallbackAdapter === true;
      // Browsers often give only the maker and the family, and leave the rest empty.
      const name = [info.description, info.vendor, info.architecture]
        .filter((part) => part !== '')
        .join(' ');
      return { name, fallback };
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    if (extension === null) return { name: '', fallback: false };
    return { name: String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)), fallback: false };
  } catch {
    return { name: '', fallback: false };
  }
}

/**
 * Whether this browser's WebGPU is one the game draws with, going by the name
 * the browser gives itself.
 *
 * Safari's engine is the only one turned away for now. On the build server's
 * Mac its WebGPU now and then loses the graphics card as the game starts, and
 * a good start takes three times as long as with WebGL 2, which draws the
 * same picture. Chrome, Edge and Firefox keep WebGPU wherever they have it.
 */
export function trustsWebGpu(userAgent: string): boolean {
  // Chrome and Edge also call themselves Safari, so they are ruled out first.
  if (/Chrome\/|Chromium\//.test(userAgent)) return true;
  // Every browser on an iPhone or iPad is Safari's engine, whatever it is called.
  return !userAgent.includes('AppleWebKit/');
}

async function start(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<Gpu> {
  // Edges are smoothed later, after the whole picture is drawn, which does a
  // better job than the built-in smoothing and costs less.
  // On a laptop with two graphics cards, the browser is asked for the strong
  // one. It is free to say no, and some do while running on the battery.
  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    forceWebGL,
    powerPreference: 'high-performance',
  });
  // Throws when the browser cannot provide the graphics it was asked for.
  try {
    await renderer.init();
  } catch (error) {
    void renderer.dispose().catch(() => undefined);
    throw error;
  }

  // Brightness and colour are finished by the post-processing chain, by hand.
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The stage counts a whole frame's drawing itself.
  renderer.info.autoReset = false;

  const webgpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const card = cardOf(renderer, webgpu);
  return {
    renderer,
    backend: webgpu ? 'WebGPU' : 'WebGL 2',
    hints: {
      webgpu,
      software: card.fallback || SOFTWARE.test(card.name),
      strong: !card.fallback && isStrongCard(card.name),
    },
    card: card.name,
  };
}

/**
 * Starts the graphics on the given canvas. If WebGPU is there but will not
 * start, it tries once more with WebGL 2 on a fresh canvas, because a canvas
 * can only ever be used for one of the two.
 *
 * `forceWebGL` asks for WebGL 2 whatever the browser. `anyWebGPU` tries WebGPU
 * even in a browser where it is not trusted, for testing one.
 */
export async function createGpu(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
  anyWebGPU = false,
): Promise<Gpu> {
  const name = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const webgl = forceWebGL || (!anyWebGPU && !trustsWebGpu(name));
  try {
    return await start(canvas, webgl);
  } catch (error) {
    if (webgl) throw error;
    console.warn('WebGPU would not start. Trying WebGL 2 instead.', error);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return start(fresh, true);
  }
}

/**
 * Starts the graphics again on a canvas that has drawn before, after the
 * graphics card stopped answering. By default the canvas keeps the kind of
 * graphics it began with. When `allowFallback` is true and WebGPU fails to
 * recover, it replaces the canvas with a fresh clone and falls back cleanly
 * to WebGL 2.
 */
export async function restartGpu(
  canvas: HTMLCanvasElement,
  backend: BackendName,
  allowFallback = false,
): Promise<Gpu> {
  const webgl = backend === 'WebGL 2';
  try {
    return await start(canvas, webgl);
  } catch (error) {
    if (webgl || !allowFallback) throw error;
    console.warn('WebGPU device recovery failed. Falling back to WebGL 2.', error);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return start(fresh, true);
  }
}
