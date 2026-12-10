import {
  AZIMUTH_RE,
  CIESZYN,
  denyGeolocation,
  expect,
  listCount,
  listNames,
  resultPanel,
  setRadius,
  settledWidth,
  test,
  WARSAW,
} from './fixtures';

test.describe('in Košice (Slovak local multiplexes)', () => {
  test.use({ geolocation: { latitude: 48.7164, longitude: 21.2611 }, permissions: ['geolocation'] });

  test('lists local transmitters with "Local" channels after the national ones', async ({ page }) => {
    await page.goto('/');
    const bankov = page.locator('.list__row[data-id="sk-kosice-bankov"]');
    await expect(bankov.locator('.list__channels')).toHaveText('Local ch 39 · Local ch 41');
    // The national Košice transmitter lists only MUX-1.
    await expect(page.locator('.list__row[data-id="sk-kosice-dubnik"] .list__channels')).toHaveText(/^MUX-1 ch \d+$/);
  });
});

test.describe('with location in central Warsaw', () => {
  test.use({ geolocation: WARSAW, permissions: ['geolocation'] });

  test('lists the nearby transmitters, nearest first', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');
    await expect(listNames(page)).toHaveText(['Warszawa PKiN', 'Warszawa Raszyn']);
  });

  test('clicking a list row selects it, highlights the marker and shows the azimuth', async ({ page }) => {
    await page.goto('/');
    const row = page.locator('.list__row', { hasText: 'Warszawa Raszyn' });
    await row.click();

    await expect(row).toHaveClass(/is-selected/);
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#map')).toHaveAttribute('data-selected-transmitter', 'pl-warszawa-raszyn');
    await expect(resultPanel(page)).toBeVisible();
    await expect(resultPanel(page)).toContainText('Warszawa Raszyn');
    await expect(resultPanel(page).locator('.result__azimuth')).toHaveText('207° SSW');
    await expect(resultPanel(page).locator('.result__distance')).toHaveText('19.5 km');
    await expect(page.locator('path.target-line')).toHaveCount(1);
  });

  test('clicking any map point draws a line and shows azimuth and distance', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toBeVisible();
    const map = page.locator('#map');
    const box = (await map.boundingBox())!;
    await map.click({ position: { x: box.width * 0.8, y: box.height * 0.35 } });

    await expect(page.locator('path.target-line')).toHaveCount(1);
    await expect(resultPanel(page).locator('.result__name')).toHaveText(/^\d+\.\d{5}° N, \d+\.\d{5}° E$/);
    await expect(resultPanel(page).locator('.result__azimuth')).toHaveText(AZIMUTH_RE);
    await expect(resultPanel(page).locator('.result__distance')).toHaveText(/^\d+\.\d km$/);
    // A map point is not a transmitter: nothing is highlighted in the list.
    await expect(page.locator('.list__row.is-selected')).toHaveCount(0);

    await resultPanel(page).getByRole('button', { name: 'Clear target' }).click();
    await expect(resultPanel(page)).toBeHidden();
    await expect(page.locator('path.target-line')).toHaveCount(0);
  });

  test('moving the radius slider updates the list and the circle', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');
    const before = await settledWidth(page, 'path.radius-circle');

    await page.getByRole('slider', { name: 'Radius' }).fill('150');

    await expect(listCount(page)).toHaveText(/^\d+ transmitters within 150 km$/);
    expect(await listNames(page).count()).toBeGreaterThan(2);
    await expect(page.getByLabel('Radius in km')).toHaveValue('150');
    // 150 km vs 50 km: three times wider (allow for the map panning to fit).
    expect(await settledWidth(page, 'path.radius-circle')).toBeGreaterThan(before * 2.5);
  });
});

test.describe('near the PL/CZ/SK borders (Cieszyn)', () => {
  test.use({ geolocation: CIESZYN, permissions: ['geolocation'] });

  test('toggling countries updates the list', async ({ page }) => {
    await page.goto('/');
    await setRadius(page, 50);
    const boxes = {
      PL: page.getByRole('checkbox', { name: 'Poland' }),
      CZ: page.getByRole('checkbox', { name: 'Czech Republic' }),
      SK: page.getByRole('checkbox', { name: 'Slovakia' }),
    };
    /** One known transmitter per country within 50 km of Cieszyn. */
    const sample = { PL: 'Cieszyn ul. Mickiewicza', CZ: 'Trinec Lidicka', SK: 'TVP Čadca I.' };
    const count = async () => Number((await listCount(page).textContent())!.split(' ')[0]);

    // All three
    await expect(listNames(page)).toContainText(Object.values(sample));
    const all = await count();
    for (const code of ['PL', 'CZ', 'SK']) {
      await expect(page.locator('.list__country', { hasText: code }).first()).toBeVisible();
    }

    // None
    for (const box of Object.values(boxes)) await box.uncheck();
    await expect(page.locator('.list__message')).toHaveText('Select at least one country.');

    // Each country alone: only its own transmitters
    let sum = 0;
    for (const [code, box] of Object.entries(boxes) as Array<[keyof typeof boxes, (typeof boxes)['PL']]>) {
      await box.check();
      for (const [other, name] of Object.entries(sample)) {
        const rows = listNames(page).filter({ hasText: name });
        if (other === code) await expect(rows).toHaveCount(1);
        else await expect(rows).toHaveCount(0);
      }
      const n = await count();
      expect(n, code).toBeGreaterThan(0);
      sum += n;
      await box.uncheck();
    }

    // All again
    for (const box of Object.values(boxes)) await box.check();
    await expect(listCount(page)).toHaveText(`${all} transmitters within 50 km`);
    expect(sum).toBe(all);
  });

  test('settings persist after reload', async ({ page }) => {
    await page.goto('/');
    await setRadius(page, 100);
    await page.getByRole('checkbox', { name: 'Czech Republic' }).uncheck();
    await page.locator('.list__row', { hasText: 'Ustroń g. Czantoria' }).click();
    await expect(resultPanel(page)).toContainText('Ustroń g. Czantoria');

    await page.reload();

    await expect(page.getByRole('checkbox', { name: 'Poland' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Czech Republic' })).not.toBeChecked();
    await expect(page.getByLabel('Radius in km')).toHaveValue('100');
    await expect(listCount(page)).toHaveText(/within 100 km$/);
    await expect(page.locator('.list__row.is-selected')).toContainText('Ustroń g. Czantoria');
    await expect(resultPanel(page)).toContainText('Ustroń g. Czantoria');
    await expect(page.locator('#map')).toHaveAttribute('data-selected-transmitter', 'pl-ustron-g-czantoria');
  });
});

test.describe('without geolocation', () => {
  test('denied location asks for a manual pin, and a click on the map sets it', async ({ page }) => {
    await denyGeolocation(page);
    await page.goto('/');

    await expect(page.getByRole('status')).toContainText('Location access was denied');
    await expect(page.getByRole('status')).toContainText('Click the map to set your position');
    await expect(page.locator('.list__message')).toHaveText('Set your position to see transmitters near you.');

    const map = page.locator('#map');
    const box = (await map.boundingBox())!;
    await map.click({ position: { x: box.width / 2, y: box.height / 2 } });

    await expect(page.locator('.user-marker')).toHaveCount(1);
    await expect(listCount(page)).toHaveText(/^\d+ transmitters? within 50 km$/);
    await expect(page.getByRole('status')).not.toContainText('denied');
  });
});

test.describe('mobile viewport', () => {
  test.use({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    geolocation: WARSAW,
    permissions: ['geolocation'],
  });

  test('smoke: map on top, list below, selection works', async ({ page }) => {
    await page.goto('/');
    await expect(listCount(page)).toHaveText('2 transmitters within 50 km');

    const mapBox = (await page.locator('.map-wrap').boundingBox())!;
    const listBox = (await page.locator('#list').boundingBox())!;
    expect(listBox.y).toBeGreaterThanOrEqual(mapBox.y + mapBox.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

    await page.locator('.list__row', { hasText: 'Warszawa Raszyn' }).tap();
    await expect(resultPanel(page).locator('.result__azimuth')).toHaveText('207° SSW');
  });
});

test('is installable: manifest and icons are served', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const res = await request.get(href!);
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest).toMatchObject({ name: expect.any(String), display: 'standalone', start_url: './' });
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons) {
    const iconRes = await request.get(new URL(icon.src, new URL(href!, page.url())).href);
    expect(iconRes.ok(), icon.src).toBe(true);
  }
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null))
    .toBe('activated');
});
