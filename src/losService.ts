import { lineOfSight, RX_ANTENNA_M, samplePath, transmitterEndpoint, type LosResult } from './los';
import { pixelSizeM, Terrain } from './terrain';
import type { Transmitter } from './transmitter';
import type { LatLon } from './types';

/** Terrain zoom: z10 is ~100 m per pixel here; z9 (~200 m) is used when z10 would need too many tiles. */
const ZOOMS = [10, 9] as const;
const MAX_TILES = 120;

/**
 * Line of sight from `user` to each transmitter. Loads the terrain tiles that cover all paths,
 * then checks every path. A transmitter maps to `null` when its result is unknown.
 */
export async function computeLos(
  user: LatLon,
  transmitters: readonly Transmitter[],
  terrain: Terrain,
): Promise<Map<string, LosResult | null>> {
  const results = new Map<string, LosResult | null>();
  if (transmitters.length === 0) return results;

  let z: number = ZOOMS[ZOOMS.length - 1];
  let stepM = 0;
  let points: LatLon[] = [];
  for (const zoom of ZOOMS) {
    stepM = Math.round(pixelSizeM(user.lat, zoom));
    points = [user, ...transmitters.flatMap((t) => [t, ...samplePath(user, t, stepM).map((s) => s.pos)])];
    z = zoom;
    if (terrain.tilesFor(points, zoom).length <= MAX_TILES) break;
  }
  await terrain.ensure(points, z);

  const elevation = (p: LatLon) => terrain.elevation(p, z);
  const userGround = elevation(user);
  for (const t of transmitters) {
    const tx = userGround === null ? null : transmitterEndpoint(t, elevation);
    results.set(
      t.id,
      tx && userGround !== null
        ? lineOfSight({ pos: user, groundM: userGround, antennaM: RX_ANTENNA_M }, tx, elevation, stepM)
        : null,
    );
  }
  return results;
}
