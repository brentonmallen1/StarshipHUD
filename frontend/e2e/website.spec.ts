import { existsSync } from 'node:fs';
import { test, expect, type Page } from './console';

// The project's website (website/) is plain files, so it is opened from disk
const SITE = new URL('../../website/index.html', import.meta.url).href;
const PAGES = ['how-it-plays', 'consoles', 'gm-tools'];

/** Opens the site and collects script errors and files that are missing or come from another site. */
async function openSite(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('requestfailed', (request) => problems.push(`missing: ${request.url()}`));
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) problems.push(`from another site: ${request.url()}`);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(SITE);
  return problems;
}

test.describe('website', () => {
  // The browser never loads this picture, and .gitignore skips *.png, so nothing else notices when it is missing
  test('the picture shown when the link is shared is part of the site', async ({ page }) => {
    await openSite(page);
    const url = await page.locator('meta[property="og:image"]').getAttribute('content');
    const file = url!.replace('https://brentonmallen1.github.io/StarshipHUD/', '');
    expect(existsSync(new URL(file, SITE))).toBe(true);
  });

  test('each "On this page" link goes to its section and marks it', async ({ page }) => {
    await openSite(page);
    for (const id of PAGES) {
      await page.locator(`header nav a[href="#${id}"]`).click();
      const links = page.locator(`#${id} .toc a`);
      expect(await links.count()).toBeGreaterThan(2);
      for (const link of await links.all()) {
        await link.click();
        await expect(link).toHaveAttribute('aria-current', 'true');
        await expect(page.locator((await link.getAttribute('href'))!)).toBeInViewport();
      }
    }
  });

  test('the marker follows the reader to the bottom of a page', async ({ page }) => {
    await openSite(page);
    for (const id of PAGES) {
      await page.locator(`header nav a[href="#${id}"]`).click();
      await page.locator(`#${id} .toc a`).first().click();
      // The jump from the click may still be under way and undo the first scroll
      await expect(async () => {
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.locator(`#${id} .toc a`).last()).toHaveAttribute('aria-current', 'true', { timeout: 300 });
      }).toPass({ timeout: 5_000 });
    }
  });

  test('a link to another page moves focus there, and Back returns to the same place', async ({ page }) => {
    await openSite(page);
    await page.locator('header nav a[href="#how-it-plays"]').click();
    await expect(page.locator('#how-it-plays h1')).toBeFocused();
    await expect(page.locator('header nav [aria-current="page"]')).toHaveText('How it plays');
    const link = page.getByRole('link', { name: 'See the widget' });
    await link.scrollIntoViewIfNeeded();
    const left = await page.evaluate(() => scrollY);
    expect(left).toBeGreaterThan(100);
    await link.click();
    await expect(page.locator('#w-transmission-console h3')).toBeFocused();
    await page.goBack();
    await expect(page.locator('#how-it-plays')).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBe(left);
  });

  test('every button works, and every picture is there', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = await openSite(page);
    let clicked = 0;
    for (const id of ['top', ...PAGES, 'widgets', 'gm-widgets']) {
      await page.evaluate((hash) => (location.hash = hash), id);
      await expect(page.locator('main:visible')).toHaveCount(1);
      clicked += await page.evaluate(async () => {
        const main = document.querySelector('main:not([hidden])')!;
        main.querySelectorAll('img').forEach((img) => (img.loading = 'eager'));
        // A click can redraw its group, so each button is looked up again by its place. A widget's
        // option buttons come before its status buttons, so every option is tried with every status.
        const loaded = (box: Element) =>
          Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
        const count = main.querySelectorAll('button').length;
        for (let i = 0; i < count; i++) {
          const button = main.querySelectorAll('button')[i];
          if (!button) continue;
          button.click();
          const box = button.closest('article') ?? button.closest('section') ?? main;
          await loaded(box);
          const statuses = button.closest('.vs')?.parentElement?.querySelectorAll<HTMLElement>('.pw button') ?? [];
          for (const status of statuses) {
            status.click();
            await loaded(box);
          }
        }
        return count;
      });
      await page.waitForLoadState('networkidle');
    }
    expect(clicked).toBeGreaterThan(50);
    expect(problems).toEqual([]);
  });

  test('the whole menu fits on one line from tablets up', async ({ page }) => {
    await openSite(page);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [641, 740, 741, 940, 941]) {
      await page.setViewportSize({ width, height: 800 });
      const hidden = await page.locator('header nav').evaluate((nav) => nav.scrollWidth - nav.clientWidth);
      expect(hidden, `menu cut off at ${width} px`).toBe(0);
    }
  });

  test('nothing is wider than a phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openSite(page);
    for (const id of ['top', ...PAGES, 'widgets', 'gm-widgets']) {
      await page.evaluate((hash) => (location.hash = hash), id);
      await expect(page.locator('main:visible')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), id).toBe(360);
    }
  });
});
