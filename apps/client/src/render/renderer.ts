/**
 * Creates the renderer: WebGPU where the browser has it, WebGL 2 where it
 * does not. three.js makes the choice itself; we only ask it which one it got.
 */
import { ACESFilmicToneMapping, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';

export type BackendName = 'WebGPU' | 'WebGL 2';

export interface RendererHandle {
  readonly renderer: WebGPURenderer;
  readonly backend: BackendName;
}

export interface RendererOptions {
  /** Use WebGL 2 even when WebGPU is there. For testing the fallback. */
  readonly forceWebGL: boolean;
}

async function start(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<RendererHandle> {
  const renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL });
  // Throws when the browser cannot provide the graphics it was asked for.
  await renderer.init();

  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;

  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  return { renderer, backend: backend.isWebGPUBackend === true ? 'WebGPU' : 'WebGL 2' };
}

/**
 * Creates the renderer on the page's canvas. If WebGPU is there but will not
 * start, it tries once more with WebGL 2 on a fresh canvas, because a canvas
 * can only ever be used for one of the two.
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions,
): Promise<RendererHandle> {
  try {
    return await start(canvas, options.forceWebGL);
  } catch (error) {
    if (options.forceWebGL) throw error;
    console.warn('WebGPU would not start. Trying WebGL 2 instead.', error);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return start(fresh, true);
  }
}

/** Keeps the drawing size equal to the window, at no more than twice the screen's pixel count. */
export function fitToWindow(renderer: WebGPURenderer, onResize: (aspect: number) => void): void {
  const apply = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    onResize(window.innerWidth / Math.max(1, window.innerHeight));
  };
  window.addEventListener('resize', apply);
  apply();
}
