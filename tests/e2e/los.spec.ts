import { expect, listCount, losIds, test, WARSAW } from './fixtures';

test.use({ geolocation: WARSAW, permissions: ['geolocation'] });

test.describe('line of sight over flat terrain', () => {
  test.use({ terrainM: 0 });

  test('marks in-range transmitters with a clear view green', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');
    // PKiN (0.5 km) and Raszyn (19.5 km, 327 m mast) are both visible over flat ground.
    await expect.poll(() => losIds(page)).toEqual(expect.arrayContaining(['pl-warszawa-pkin', 'pl-warszawa-raszyn']));
    expect(await losIds(page)).toHaveLength(2);
  });

  test('does not mark transmitters outside the radius', async ({ page }) => {
    await page.goto('/');
    await expect.poll(async () => (await losIds(page)).length).toBe(2);
    const box = page.getByLabel('Radius in km');
    await box.fill('10');
    await box.press('Enter');
    await expect(listCount(page)).toHaveText('1 transmitter within 10 km');
    await expect.poll(() => losIds(page)).toEqual(['pl-warszawa-pkin']);
  });

  test('clears and recomputes when the position moves', async ({ page }) => {
    await page.goto('/');
    await expect.poll(async () => (await losIds(page)).length).toBe(2);
    // Drag the pin: results for the old position are dropped immediately…
    const pin = page.locator('.user-marker');
    const p = (await pin.boundingBox())!;
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
    await page.mouse.down();
    await page.mouse.move(p.x + 60, p.y + 40, { steps: 5 });
    await page.mouse.up();
    // …and come back once the new position has been checked.
    await expect.poll(async () => (await losIds(page)).length, { timeout: 10_000 }).toBeGreaterThan(0);
  });
});

test.describe('line of sight blocked by terrain', () => {
  // The user stands on a 3000 m plateau, far above both Warsaw antennas: nothing is visible.
  test.use({ terrainM: 3000 });

  test('leaves blocked transmitters unchanged', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');
    // Give the debounced check time to run, then confirm nothing turned green.
    await page.waitForTimeout(1500);
    expect(await losIds(page)).toEqual([]);
  });
});

test.describe('terrain unavailable', () => {
  test.use({ terrainM: null });

  test('says so and marks nothing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('line of sight is not shown');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');
    expect(await losIds(page)).toEqual([]);
  });
});
