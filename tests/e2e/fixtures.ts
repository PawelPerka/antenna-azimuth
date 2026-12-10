import { crc32, deflateSync } from 'node:zlib';
import { test as base, expect, type Page } from '@playwright/test';

export const WARSAW = { latitude: 52.2297, longitude: 21.0122 };
/** Near the PL/CZ/SK borders: all three countries have transmitters within 50 km. */
export const CIESZYN = { latitude: 49.7488, longitude: 18.6324 };

// 1×1 transparent PNG served for every map tile, so tests never hit the live tile server.
const TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** A 256×256 PNG with every pixel set to one RGB colour. */
function solidPng([r, g, b]: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 256 }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: 256 }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Terrarium tile with the same elevation everywhere: elevation + 32768 = R·256 + G + B/256. */
export function terrariumTile(elevationM: number): Buffer {
  const v = elevationM + 32768;
  return solidPng([Math.floor(v / 256), Math.floor(v % 256), Math.round((v % 1) * 256)]);
}

export const test = base.extend<{
  /** Elevation served by the stubbed terrain tiles, m; `null` makes every terrain tile fail. */
  terrainM: number | null;
  tilesStubbed: void;
}>({
  terrainM: [0, { option: true }],
  tilesStubbed: [
    async ({ page, terrainM }, use) => {
      await page.route('https://tile.openstreetmap.org/**', (route) =>
        route.fulfill({ status: 200, contentType: 'image/png', body: TILE }),
      );
      const terrain = terrainM === null ? null : terrariumTile(terrainM);
      await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', (route) =>
        terrain
          ? route.fulfill({
              status: 200,
              contentType: 'image/png',
              body: terrain,
              headers: { 'Access-Control-Allow-Origin': '*' },
            })
          : route.abort('failed'),
      );
      await use();
    },
    { auto: true },
  ],
});

/** Ids of transmitters currently drawn green (in range and in line of sight). */
export async function losIds(page: Page): Promise<string[]> {
  const v = await page.locator('#map').getAttribute('data-los-transmitters');
  return (v ?? '').split(' ').filter(Boolean);
}

export { expect };

/** Make geolocation fail with PERMISSION_DENIED before the app asks for it. */
export async function denyGeolocation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const denied = { code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: unknown, fail: (e: unknown) => void) => setTimeout(() => fail(denied), 10),
        watchPosition: () => 0,
        clearWatch: () => {},
      },
    });
  });
}

export const listCount = (page: Page) => page.locator('.list__count');
export const listNames = (page: Page) => page.locator('.list__name');
export const resultPanel = (page: Page) => page.locator('#result');

/** Set the radius with the number box (commits on change, like typing + Enter). */
export async function setRadius(page: Page, km: number): Promise<void> {
  const box = page.getByLabel('Radius in km');
  await box.fill(String(km));
  await box.press('Enter');
}

/** Distance and bearing text as shown in the result panel. */
export const AZIMUTH_RE = /\d{1,3}° (N|NNE|NE|ENE|E|ESE|SE|SSE|S|SSW|SW|WSW|W|WNW|NW|NNW)/;

/**
 * Bounding-box width of a map overlay once the map has stopped animating
 * (Leaflet scales overlays with CSS transforms during zoom, so earlier readings are wrong).
 */
export async function settledWidth(page: Page, selector: string): Promise<number> {
  await expect(page.locator('#map')).not.toHaveClass(/leaflet-zoom-anim/);
  let last = -1;
  let width = -2;
  await expect
    .poll(async () => {
      last = width;
      width = (await page.locator(selector).boundingBox())?.width ?? -3;
      return width === last;
    }, { intervals: [100] })
    .toBe(true);
  return width;
}
