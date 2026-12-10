import { describe, expect, it, vi } from 'vitest';
import { decodeTerrarium, pixelSizeM, Terrain, toPixel, type TileLoader } from '../../src/terrain';

const rgba = (...px: Array<[number, number, number]>) => new Uint8ClampedArray(px.flatMap(([r, g, b]) => [r, g, b, 255]));

describe('decodeTerrarium', () => {
  it('decodes R·256 + G + B/256 − 32768', () => {
    expect([...decodeTerrarium(rgba([128, 0, 0], [129, 44, 128], [127, 156, 0]))]).toEqual([0, 300.5, -100]);
  });
});

describe('toPixel / pixelSizeM', () => {
  it('maps 0°,0° to the centre of the world at zoom 0', () => {
    expect(toPixel({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
  });

  it('maps Warsaw to tile 10/571/337', () => {
    const { x, y } = toPixel({ lat: 52.2297, lon: 21.0122 }, 10);
    expect([Math.floor(x / 256), Math.floor(y / 256)]).toEqual([571, 337]);
  });

  it('gives ~98 m per pixel at zoom 10 and 50° N', () => {
    expect(pixelSizeM(50, 10)).toBeCloseTo(98.3, 0);
  });
});

/** A loader whose tiles hold `value(x, y)` for global pixel coordinates (x, y). */
function fakeLoader(value: (gx: number, gy: number) => number): TileLoader {
  return vi.fn(async (_z: number, tx: number, ty: number) => {
    const data = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) data[y * 256 + x] = value(tx * 256 + x, ty * 256 + y);
    return data;
  });
}

describe('Terrain', () => {
  const p = { lat: 50, lon: 18 };

  it('returns null before the tiles are loaded, a value after', async () => {
    const terrain = new Terrain(fakeLoader(() => 321));
    expect(terrain.elevation(p, 10)).toBeNull();
    await terrain.ensure([p], 10);
    expect(terrain.elevation(p, 10)).toBeCloseTo(321, 6);
  });

  it('interpolates bilinearly, also across tile edges', async () => {
    // Elevation = global pixel x: a smooth east-west slope.
    const terrain = new Terrain(fakeLoader((gx) => gx));
    const edge = { lat: 50, lon: 0 }; // x = 128·2^10 is exactly on a tile boundary
    await terrain.ensure([p, edge], 10);
    const { x } = toPixel(p, 10);
    expect(terrain.elevation(p, 10)).toBeCloseTo(x - 0.5, 6);
    expect(terrain.elevation(edge, 10)).toBeCloseTo(toPixel(edge, 10).x - 0.5, 6);
  });

  it('loads each tile once, even with overlapping requests', async () => {
    const loader = fakeLoader(() => 0);
    const terrain = new Terrain(loader);
    await Promise.all([terrain.ensure([p], 10), terrain.ensure([p], 10)]);
    await terrain.ensure([p], 10);
    const tiles = terrain.tilesFor([p], 10).length;
    expect(loader).toHaveBeenCalledTimes(tiles);
  });

  it('rejects when a tile fails, and retries it next time', async () => {
    let fail = true;
    const terrain = new Terrain(async () => {
      if (fail) throw new Error('offline');
      return new Float32Array(256 * 256).fill(7);
    });
    await expect(terrain.ensure([p], 10)).rejects.toThrow('offline');
    fail = false;
    await terrain.ensure([p], 10);
    expect(terrain.elevation(p, 10)).toBe(7);
  });
});
