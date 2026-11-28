/**
 * Starts the graphics: WebGPU where the browser has it, WebGL 2 where it does
 * not. three.js makes the choice itself; we ask which one it got, and whether
 * a real graphics card is behind it.
 */
import { NoToneMapping, PCFShadowMap, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';
import type { MachineHints } from './quality.ts';

export type BackendName = 'WebGPU' | 'WebGL 2';

export interface Gpu {
  readonly renderer: WebGPURenderer;
  readonly backend: BackendName;
  readonly hints: MachineHints;
}

/** Names that graphics drivers give themselves when the processor is doing the drawing. */
const SOFTWARE = /swiftshader|llvmpipe|software|basic render|warp/i;

function isSoftware(renderer: WebGPURenderer, webgpu: boolean): boolean {
  try {
    if (webgpu) {
      const device = (renderer.backend as { device?: GPUDevice | null }).device;
      const info = device?.adapterInfo;
      if (info === undefined) return false;
      const fallback = (info as { isFallbackAdapter?: boolean }).isFallbackAdapter === true;
      return fallback || SOFTWARE.test(`${info.vendor} ${info.architecture} ${info.description}`);
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    if (extension === null) return false;
    return SOFTWARE.test(String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)));
  } catch {
    return false;
  }
}

async function start(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<Gpu> {
  // Edges are smoothed later, after the whole picture is drawn, which does a
  // better job than the built-in smoothing and costs less.
  const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL });
  // Throws when the browser cannot provide the graphics it was asked for.
  await renderer.init();

  // Brightness and colour are finished by the post-processing chain, by hand.
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The stage counts a whole frame's drawing itself.
  renderer.info.autoReset = false;

  const webgpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  return {
    renderer,
    backend: webgpu ? 'WebGPU' : 'WebGL 2',
    hints: { webgpu, software: isSoftware(renderer, webgpu) },
  };
}

/**
 * Starts the graphics on the given canvas. If WebGPU is there but will not
 * start, it tries once more with WebGL 2 on a fresh canvas, because a canvas
 * can only ever be used for one of the two.
 */
export async function createGpu(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<Gpu> {
  try {
    return await start(canvas, forceWebGL);
  } catch (error) {
    if (forceWebGL) throw error;
    console.warn('WebGPU would not start. Trying WebGL 2 instead.', error);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return start(fresh, true);
  }
}
