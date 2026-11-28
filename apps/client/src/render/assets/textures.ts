/**
 * Loading textures.
 *
 * The ground materials (grass, soil, sand, rock) are loaded into three stacked
 * textures: one stack of colours, one of bump detail and one that packs
 * ambient occlusion, roughness and height together. A stack counts as a single
 * texture to the graphics card, which matters because a shader may only use
 * sixteen, and the terrain alone would otherwise need twelve.
 */
import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import { fbm3, seededRandom } from '../noise.ts';

/** Where a file under `public/` is served from, wherever the game is hosted. */
export function assetUrl(path: string): string {
  return new URL(path, document.baseURI).toString();
}

async function loadPixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('This browser cannot read image pixels.');
  // Flipped, so the bottom row comes first, the way textures are addressed.
  context.translate(0, size);
  context.scale(1, -1);
  context.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  return context.getImageData(0, 0, size, size).data;
}

function stack(
  layers: readonly Uint8ClampedArray[],
  size: number,
  colour: boolean,
  anisotropy: number,
): DataArrayTexture {
  const data = new Uint8Array(size * size * 4 * layers.length);
  layers.forEach((pixels, i) => data.set(pixels, i * size * size * 4));
  const texture = new DataArrayTexture(data, size, size, layers.length);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** A set of tiling surface materials, stacked. Layer i is the i-th name given to the loader. */
export interface MaterialLayers {
  readonly names: readonly string[];
  readonly colour: DataArrayTexture;
  readonly normal: DataArrayTexture;
  /** Red: ambient occlusion. Green: roughness. Blue: height. */
  readonly arh: DataArrayTexture;
}

/**
 * Loads `<folder>/<name>_colour.webp`, `_normal.webp` and `_arh.webp` for each
 * name and stacks them.
 */
export async function loadMaterialLayers(
  folder: string,
  names: readonly string[],
  size: number,
  anisotropy: number,
): Promise<MaterialLayers> {
  const load = (kind: string): Promise<Uint8ClampedArray[]> =>
    Promise.all(names.map((name) => loadPixels(assetUrl(`${folder}/${name}_${kind}.webp`), size)));
  const [colour, normal, arh] = await Promise.all([load('colour'), load('normal'), load('arh')]);
  return {
    names,
    colour: stack(colour, size, true, anisotropy),
    normal: stack(normal, size, false, anisotropy),
    arh: stack(arh, size, false, anisotropy),
  };
}

/**
 * A small tiling texture of soft noise with four different patterns in its
 * four channels. Shaders read it wherever they need something irregular:
 * patches of soil, the wobble of an edge, gusts of wind.
 */
export function createNoiseTexture(size = 256): DataTexture {
  const data = new Uint8Array(size * size * 4);
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Walking two circles in four dimensions makes noise that tiles exactly.
      const u = (x / size) * tau;
      const v = (y / size) * tau;
      const a = Math.cos(u);
      const b = Math.sin(u);
      const c = Math.cos(v);
      const d = Math.sin(v);
      const i = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const scale = [0.9, 1.7, 3.1, 5.3][channel] ?? 1;
        const first = fbm3(a * scale + 7.1, b * scale + 3.3, c * scale, 4, 11 + channel * 37);
        const second = fbm3(c * scale + 1.7, d * scale + 9.2, b * scale, 4, 23 + channel * 53);
        const value = (first + second) * 0.5 * 1.9 + 0.5;
        data[i + channel] = Math.max(0, Math.min(255, Math.round(value * 255)));
      }
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A small tiling texture of puffy, cauliflower-like noise for clouds. Red,
 * green and blue hold puffs of three sizes, large to small. Alpha holds the
 * three mixed, which is the one most shaders want.
 */
export function createBillowTexture(size = 256): DataTexture {
  const scales = [4, 9, 19] as const;
  // One point in each cell of a grid. A puff is the nearness of the closest point.
  const points = scales.map((cells, index) => {
    const random = seededRandom(977 + index * 131);
    const list = new Float32Array(cells * cells * 2);
    for (let i = 0; i < list.length; i++) list[i] = random();
    return list;
  });
  const puff = (index: number, u: number, v: number): number => {
    const cells = scales[index] ?? 4;
    const list = points[index];
    if (list === undefined) return 0;
    const x = u * cells;
    const y = v * cells;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let nearest = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        // Cells wrap round at the edges, so the texture tiles.
        const wx = (((cx + dx) % cells) + cells) % cells;
        const wy = (((cy + dy) % cells) + cells) % cells;
        const px = cx + dx + (list[(wy * cells + wx) * 2] ?? 0);
        const py = cy + dy + (list[(wy * cells + wx) * 2 + 1] ?? 0);
        nearest = Math.min(nearest, Math.hypot(px - x, py - y));
      }
    }
    return Math.max(0, 1 - nearest);
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const large = puff(0, u, v);
      const medium = puff(1, u, v);
      const small = puff(2, u, v);
      const i = (y * size + x) * 4;
      data[i] = Math.round(large * 255);
      data[i + 1] = Math.round(medium * 255);
      data[i + 2] = Math.round(small * 255);
      data[i + 3] = Math.round((large * 0.56 + medium * 0.3 + small * 0.14) * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}
