import type { LatLon } from './types';

/**
 * Terrain elevation from the "Terrain Tiles" open dataset (Mapzen, hosted on AWS Open Data),
 * Terrarium encoding: 256×256 PNG tiles in Web Mercator, elevation = R·256 + G + B/256 − 32768 m.
 * In this region the source is mostly EU-DEM / SRTM (~30–90 m), so this is ground level,
 * smoothed, without buildings and mostly without trees.
 */
export const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const TILE = 256;

/** Decode Terrarium RGBA pixels to elevations in metres. */
export function decodeTerrarium(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  }
  return out;
}

/** Fractional global pixel position of a point at zoom `z` (Web Mercator). */
export function toPixel(p: LatLon, z: number): { x: number; y: number } {
  const scale = TILE * 2 ** z;
  const φ = (p.lat * Math.PI) / 180;
  return {
    x: ((p.lon + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(φ) + 1 / Math.cos(φ)) / Math.PI) / 2) * scale,
  };
}

/** Ground resolution of one tile pixel at latitude `lat`, metres. */
export function pixelSizeM(lat: number, z: number): number {
  return (40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);
}

export type TileLoader = (z: number, x: number, y: number) => Promise<Float32Array>;

/** Browser loader: fetch the PNG and read its pixels through a canvas. */
export const loadTerrariumTile: TileLoader = async (z, x, y) => {
  const url = TERRAIN_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Terrain tile ${z}/${x}/${y}: HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(TILE, TILE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return decodeTerrarium(ctx.getImageData(0, 0, TILE, TILE, { colorSpace: 'srgb' }).data);
};

/** Tile cache + bilinear sampling. Load the tiles you need first, then sample synchronously. */
export class Terrain {
  private tiles = new Map<string, Float32Array>();
  private pending = new Map<string, Promise<void>>();

  constructor(private readonly load: TileLoader = loadTerrariumTile) {}

  private key(z: number, x: number, y: number): string {
    return `${z}/${x}/${y}`;
  }

  /** Tiles (at zoom `z`) needed to sample these points, including bilinear neighbours. */
  tilesFor(points: Iterable<LatLon>, z: number): Array<[number, number]> {
    const seen = new Map<string, [number, number]>();
    for (const p of points) {
      const { x, y } = toPixel(p, z);
      for (const px of [Math.floor(x - 0.5), Math.floor(x + 0.5)]) {
        for (const py of [Math.floor(y - 0.5), Math.floor(y + 0.5)]) {
          const tx = Math.floor(px / TILE);
          const ty = Math.floor(py / TILE);
          seen.set(`${tx}/${ty}`, [tx, ty]);
        }
      }
    }
    return [...seen.values()];
  }

  /** Load the tiles covering `points`. Rejects if any tile fails (it can be retried later). */
  async ensure(points: Iterable<LatLon>, z: number, concurrency = 6): Promise<void> {
    const queue = this.tilesFor(points, z).filter(([x, y]) => !this.tiles.has(this.key(z, x, y)));
    const run = async (): Promise<void> => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [x, y] = next;
        const k = this.key(z, x, y);
        let p = this.pending.get(k);
        if (!p) {
          p = this.load(z, x, y).then((data) => void this.tiles.set(k, data));
          p.finally(() => this.pending.delete(k)).catch(() => {});
          this.pending.set(k, p);
        }
        await p;
      }
    };
    await Promise.all(Array.from({ length: concurrency }, run));
  }

  /** Bilinear elevation at a point from loaded tiles at zoom `z`; `null` if a tile is missing. */
  elevation(p: LatLon, z: number): number | null {
    const { x, y } = toPixel(p, z);
    const x0 = Math.floor(x - 0.5);
    const y0 = Math.floor(y - 0.5);
    const fx = x - 0.5 - x0;
    const fy = y - 0.5 - y0;
    const v00 = this.pixel(z, x0, y0);
    const v10 = this.pixel(z, x0 + 1, y0);
    const v01 = this.pixel(z, x0, y0 + 1);
    const v11 = this.pixel(z, x0 + 1, y0 + 1);
    if (v00 === null || v10 === null || v01 === null || v11 === null) return null;
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  }

  private pixel(z: number, px: number, py: number): number | null {
    const tile = this.tiles.get(this.key(z, Math.floor(px / TILE), Math.floor(py / TILE)));
    if (!tile) return null;
    const ix = ((px % TILE) + TILE) % TILE;
    const iy = ((py % TILE) + TILE) % TILE;
    return tile[iy * TILE + ix];
  }
}
