import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { initialState } from '../src/model';
const savedFixture = structuredClone(initialState);
savedFixture.layouts.forEach(layout => { layout.room.width = 6.2; });

const storageKey = 'roomshift.v1';
async function openEditor(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make room for a better layout.' })).toBeVisible();
}
async function setWidth(page: Page, width: string) {
  await page.getByRole('spinbutton', { name: 'Room width', exact: true }).fill(width);
  await page.getByRole('spinbutton', { name: 'Room width', exact: true }).press('Enter');
}
async function exportPlan(page: Page) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 2D plan', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^roomshift-layout-[ab]\.svg$/);
  return readFile((await file.path())!, 'utf8');
}

test('production scene opens without injected XR and room edits survive restart', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openEditor(page);
  await expect(page.locator('.scene-host canvas')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Opening your room…')).toHaveCount(0);
  await expect(page.getByText('The 3D view could not start.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enter VR', exact: true })).toBeDisabled();
  await setWidth(page, '6.2');
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room width', exact: true })).toHaveValue('5.4');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room width', exact: true })).toHaveValue('6.2');
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state.layouts[0].room.width, storageKey)).toBe(6.2);
  await page.reload();
  await expect(page.getByRole('spinbutton', { name: 'Room width', exact: true })).toHaveValue('6.2');
  expect(await exportPlan(page)).toContain('620');
  expect(errors).toEqual([]);
});

test('repeated modal cancellation and invalid inputs leave the plan unchanged', async ({ page }) => {
  await openEditor(page);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (i === 0) await page.getByRole('button', { name: 'Close dialog' }).click();
    else await page.getByRole('dialog').press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('6 of 12 items')).toBeVisible();
  }
  await setWidth(page, '0');
  await expect(page.getByRole('spinbutton', { name: 'Room width', exact: true })).toHaveValue('5.4');
  await expect(page.getByText('Room width must be between 2 and 20.')).toBeVisible();
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await page.getByRole('button', { name: 'Bookshelf Storage with a tall footprint' }).click();
  await expect(page.getByText('7 of 12 items')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('6 of 12 items')).toBeVisible();
});

for (const original of ['{broken', '', '{"version":2,"state":{}}']) {
  test(`unreadable saved bytes survive editing, autosave and restart: ${JSON.stringify(original)}`, async ({ page }) => {
    await page.addInitScript(({ key, value }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }, { key: storageKey, value: original });
    await openEditor(page);
    await expect(page.getByRole('button', { name: 'Changes not saved', exact: true })).toBeVisible();
    await setWidth(page, '6.2');
    await page.getByRole('button', { name: 'Changes not saved', exact: true }).click();
    await expect(page.getByText(/Existing saved data is preserved/)).toBeVisible();
    await expect(page.getByText(/Reloading will lose unsaved edits.*not an editable backup.*other layout or photos/)).toBeVisible();
    expect(await exportPlan(page)).toContain('620');
    expect(await page.evaluate(key => localStorage.getItem(key), storageKey)).toBe(original);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Changes not saved', exact: true })).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), storageKey)).toBe(original);
  });
}

test('quota failure retains in-memory changes and permits explicit retry', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Object.defineProperty(window, 'fixtureStorageBlocked', { value: true, writable: true });
    Storage.prototype.setItem = function(key, value) {
      if (key === 'roomshift.v1' && (window as unknown as { fixtureStorageBlocked: boolean }).fixtureStorageBlocked) throw new DOMException('Synthetic quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await openEditor(page);
  await setWidth(page, '6.3');
  await expect(page.getByRole('button', { name: 'Changes not saved', exact: true })).toBeVisible();
  expect(await exportPlan(page)).toContain('630');
  await page.evaluate(() => { (window as unknown as { fixtureStorageBlocked: boolean }).fixtureStorageBlocked = false; });
  await page.getByRole('button', { name: 'Changes not saved', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state.layouts[0].room.width, storageKey)).toBe(6.3);
});

test('art import rejects invalid data and persists a locally generated image', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: 'Select Wall art', exact: true }).click();
  const picker = page.getByLabel('Choose art photo');
  await picker.setInputFiles({ name: 'not-an-image.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic invalid image') });
  await expect(page.getByText('Choose a JPG, PNG or WebP image.')).toBeVisible();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
    const context = canvas.getContext('2d')!; context.fillStyle = '#123456'; context.fillRect(0, 0, 2, 2);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await picker.setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByRole('button', { name: 'Remove art photo', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(key => !!JSON.parse(localStorage.getItem(key) ?? 'null')?.state.layouts[0].items.find((item: { id: string }) => item.id === 'art-1').photo, storageKey)).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Select Wall art', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove art photo', exact: true })).toBeVisible();
});

test('a transient startup read failure preserves an unseen valid saved plan', async ({ page }) => {
  await page.addInitScript(({ key, original }) => {
    localStorage.setItem(key, original);
    const get = Storage.prototype.getItem;
    let failOnce = true;
    Storage.prototype.getItem = function(k) {
      if (k === key && failOnce) { failOnce = false; throw new DOMException('Synthetic read denial', 'SecurityError'); }
      return get.call(this, k);
    };
  }, { key: storageKey, original: JSON.stringify({ version: 1, state: savedFixture }) });
  await openEditor(page);
  await expect(page.getByRole('button', { name: 'Changes not saved', exact: true })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state.layouts[0].room.width, storageKey)).toBe(6.2);
});

test('armchair layout label follows switching and undo', async ({ page }) => {
  await openEditor(page);
  const guide = page.locator('.armchair-guide');
  await guide.getByRole('button', { name: 'Select the armchair' }).click();
  await guide.getByRole('button', { name: 'Move 30 cm left' }).click();
  await page.getByRole('button', { name: /Layout B/ }).click();
  await expect(guide).toHaveCount(0);
  await expect(page.getByText('Editing Layout B · Open floor')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(guide.getByText('Editing Layout A · Everyday')).toBeVisible();
  await expect(guide.getByRole('button')).toHaveText('Move 30 cm left');
});

for (const width of [360, 1440]) {
  test(`armchair walkthrough moves the sample and supports undo at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await openEditor(page);
    const vr = page.getByRole('button', { name: 'Enter VR' });
    await expect(vr).toHaveAccessibleDescription(/HTTPS.*WebXR.*hand tracking/);
    await expect(page.getByText(/VR is optional/)).toBeInViewport();
    const guide = page.locator('.armchair-guide');
    const action = guide.getByRole('button');
    await expect(action).toBeInViewport();
    await expect(action).toHaveText('Select the armchair');
    await action.press('Enter');
    const x = page.getByRole('spinbutton', { name: 'Item X position' });
    await expect(x).toHaveValue('160');
    await expect(guide).toContainText('70 cm');
    await expect(action).toHaveText('Move 30 cm left');
    await expect(guide.getByText('Editing Layout A · Everyday')).toBeInViewport({ ratio: 1 });
    await expect(action).toHaveAccessibleDescription('Editing Layout A · Everyday');
    await action.click();
    await expect(x).toHaveValue('130');
    await expect(guide).toContainText('Right wall gap: 100 cm');
    await expect(guide.getByRole('status')).toContainText('Side table: 22 cm');
    const closest = page.locator('.clearance-list > div').first();
    await expect(closest.locator('dt')).toHaveText('Closest item: Side table');
    await expect(closest.locator('dd')).toHaveText('22 cm');
    await expect(page.locator('.scene-issue')).toHaveCount(0);
    await expect(action).toHaveText('Undo armchair move');
    await action.click();
    await expect(x).toHaveValue('160');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(x).toHaveValue('130');
    await page.getByRole('button', { name: /Layout B/ }).click();
    await page.getByRole('button', { name: /Layout A/ }).click();
    await expect(action).toHaveText('Undo armchair move');
    // The chair in A can already be at 1.3 while B is still the saved active layout.
    await expect.poll(() => page.evaluate(key => {
      const state = JSON.parse(localStorage.getItem(key) ?? 'null')?.state;
      return {
        activeId: state?.activeId,
        selectionId: state?.selectionId,
        chairX: state?.layouts[0].items.find((item: { id: string }) => item.id === 'chair-1')?.x,
      };
    }, storageKey)).toEqual({ activeId: 'A', selectionId: 'chair-1', chairX: 1.3 });
    await page.reload();
    await expect(page.getByText('Editing Layout A · Everyday')).toBeVisible();
    await expect(guide).toHaveCount(0);
    await expect(x).toHaveValue('130');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('an older tab keeps its edits until the user confirms loading the saved version', async ({ page, context }) => {
  await openEditor(page);
  await expect(page.getByText('Saved on this device')).toBeVisible();
  const older = await context.newPage();
  await openEditor(older);
  await setWidth(page, '6.2');
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await older.getByRole('button', { name: /Layout B/ }).click();
  await expect(older.getByRole('alert')).toContainText('another tab');
  await older.getByRole('button', { name: 'Changes not saved' }).click();
  expect(await exportPlan(older)).toContain('540 cm × 420 cm');
  await page.reload();
  await expect(page.getByLabel('Room width')).toHaveValue('6.2');
  await older.setViewportSize({ width: 390, height: 844 });
  const load = older.getByRole('button', { name: 'Load saved version' });
  await expect(load).toBeInViewport();
  older.once('dialog', dialog => dialog.dismiss());
  await load.click();
  await expect(older.getByLabel('Room width')).toHaveValue('5.4');
  older.once('dialog', dialog => dialog.accept());
  await load.click();
  await expect(older.getByLabel('Room width')).toHaveValue('6.2');
  await expect(load).toHaveCount(0);
  await setWidth(older, '6.4');
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state.layouts[0].room.width, storageKey)).toBe(6.4);
});

test('two queued autosaves commit just one version and retain the other edit locally', async ({ page, context }) => {
  await openEditor(page);
  await expect(page.getByText('Saved on this device')).toBeVisible();
  const other = await context.newPage();
  await openEditor(other);
  await expect(other.getByText('Saved on this device')).toBeVisible();

  // Hold the real origin lock until both debounce timers have fired.
  await page.evaluate(key => new Promise<void>(ready => {
    void navigator.locks.request(key, () => new Promise<void>(release => {
      window.addEventListener('release-lock', () => release(), { once: true });
      ready();
    }));
  }), storageKey);
  await Promise.all([setWidth(page, '6.2'), setWidth(other, '6.3')]);
  await expect.poll(() => page.evaluate(async key =>
    (await navigator.locks.query()).pending?.filter(lock => lock.name === key).length, storageKey)).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event('release-lock')));
  await expect.poll(() => Promise.all([page, other].map(tab => tab.locator('.save-status').innerText())).then(values => values.sort()))
    .toEqual(['Changes not saved', 'Saved on this device']);
  const winner = await page.getByText('Saved on this device').isVisible() ? page : other;
  const loser = winner === page ? other : page;
  await expect(loser.getByRole('alert')).toContainText('another tab');
  await expect(loser.getByLabel('Room width')).toHaveValue(loser === page ? '6.2' : '6.3');
  await winner.reload();
  await expect(winner.getByLabel('Room width')).toHaveValue(winner === page ? '6.2' : '6.3');
});

test('the downloaded SVG fits wide names and readable measurements inside the page', async ({ page }) => {
  await openEditor(page);
  const name = 'W'.repeat(60);
  await page.getByRole('button', { name: 'My living room' }).click();
  await page.getByLabel('Layout A name').fill(name);
  await page.getByLabel('Layout A name').press('Enter');
  await page.keyboard.press('Escape');
  await page.getByLabel('Item name').fill(name);
  await page.getByLabel('Item name').press('Enter');
  const svg = await exportPlan(page);
  await page.route('**/plan.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: svg }));
  await page.goto('/plan.svg');
  const text = await page.locator('text').allTextContents();
  expect(text.join('')).toContain('Roomshift · ' + name);
  expect(text.join('')).toContain('1. ' + name);
  expect(text).toContain('210 cm × 85 cm × 78 cm · x -60 cm, z -85 cm · 0°');
  const overflow = await page.locator('svg').evaluate(root => {
    const page = root.getBoundingClientRect();
    return Array.from(root.querySelectorAll('text')).filter(label => {
      const box = label.getBoundingClientRect();
      return box.width === 0 || box.left < page.left || box.right > page.right || box.top < page.top || box.bottom > page.bottom;
    }).map(label => label.textContent);
  });
  expect(overflow).toEqual([]);
});

test('leaving a rounded measurement untouched preserves its precision and undo history', async ({ page }) => {
  await openEditor(page);
  await setWidth(page, '5.456');
  const width = page.getByLabel('Room width', { exact: true });
  await width.focus();
  await width.press('Tab');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(width).toHaveValue('5.4');
});
