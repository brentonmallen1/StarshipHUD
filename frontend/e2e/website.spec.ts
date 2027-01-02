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
          const bar = button.closest('.vs')?.parentElement;
          // Each click draws the status buttons again, so they are looked up again too
          const statuses = () => bar?.querySelectorAll<HTMLElement>('.pw button') ?? [];
          for (let j = 0; j < statuses().length; j++) {
            statuses()[j].click();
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

  test('another version of a widget replaces the picture without a flicker', async ({ page }) => {
    await openSite(page);
    // Motion on, because the flicker would only play then
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => (location.hash = 'w-holomap'));
    const stage = page.locator('#w-holomap .stage');
    await stage.scrollIntoViewIfNeeded();
    await expect(stage.locator('img')).toHaveJSProperty('complete', true);
    const frames = await page.evaluate(async () => {
      const box = document.querySelector('#w-holomap')!;
      const buttons = [...box.querySelectorAll<HTMLElement>('.vs button')];
      const frames: { file: string; drawn: boolean; moving: number }[] = [];
      buttons[1].click();
      buttons[2].click();
      // Until a little after the new picture shows, because a flicker could also follow it
      const giveUp = performance.now() + 10_000;
      let after = 0;
      while (after < 30 && performance.now() < giveUp) {
        const img = box.querySelector<HTMLImageElement>('.stage img')!;
        frames.push({
          file: img.src.split('/').pop()!,
          drawn: img.complete && img.naturalWidth > 0,
          moving: box.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation).length,
        });
        if (frames.at(-1)!.file !== frames[0].file) after++;
        await new Promise(requestAnimationFrame);
      }
      return frames;
    });
    expect(frames.filter((frame) => !frame.drawn || frame.moving)).toEqual([]);
    // Two quick clicks: only the last choice is ever shown
    expect([...new Set(frames.map((frame) => frame.file))]).toEqual(['l-b-holomap.webp', 'l-b-holomap-3.webp']);
  });

  test("a click on the GM's screen changes the player's screen at once", async ({ page }) => {
    await openSite(page);
    // Motion on, because a fade would only play then
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // The after picture lies on top of the before picture
    const player = page.locator('#dp img:not(.off)').last();
    const examples = page.locator('#dt button');
    await expect(examples).toHaveCount(4);
    for (const example of await examples.all()) {
      await example.click();
      await expect(player).toHaveAttribute('src', /-pl-0\.webp$/);
      const before = await page.locator('#dpt').textContent();
      await expect(page.locator('#dp img.off')).toHaveJSProperty('complete', true);
      // Read in the same moment as the click: the new picture is loaded and nothing is fading
      const after = await page.evaluate(() => {
        const height = () => document.querySelector('#dv')!.getBoundingClientRect().height;
        const before = height();
        document.querySelector<HTMLElement>('#dg .tap')!.click();
        const shown = [...document.querySelectorAll<HTMLImageElement>('#dp img:not(.off)')].at(-1)!;
        const moving = document.querySelector('#dp')!.getAnimations({ subtree: true }).length;
        return { src: shown.src, ready: shown.complete && shown.naturalWidth > 0, moving, grew: height() - before };
      });
      expect(after).toEqual({ src: expect.stringMatching(/-pl-1\.webp$/), ready: true, moving: 0, grew: 0 });
      await expect(page.locator('#dpt')).not.toHaveText(before!);
      await page.getByRole('button', { name: 'Start over' }).click();
      await expect(player).toHaveAttribute('src', /-pl-0\.webp$/);
    }
  });

  test('each moment of a round has its own picture, and the old one stays until it has loaded', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/t-list.webp', async (route) => {
      await held;
      await route.continue();
    });
    // Not openSite: it waits for every picture, and this test holds one back
    await page.goto(SITE, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => (location.hash = 'turns'));
    const shown = page.locator('#tv img:not(.off)');
    const moments = page.locator('#tt button');
    for (const [name, file] of [['On deck', 'd-turn-pl-0'], ['Your turn', 'd-turn-pl-1'], ['Waiting', 't-wait']]) {
      const before = await page.locator('#ti').textContent();
      await moments.filter({ hasText: name }).click();
      await expect(shown).toHaveAttribute('src', `img/${file}.webp`);
      await expect(shown).toHaveAttribute('alt', /gunner's console/);
      await expect(page.locator('#ti')).not.toHaveText(before!);
    }

    await moments.filter({ hasText: 'Whole lineup' }).click();
    await expect(page.locator('#ti')).toContainText('Everyone in the round');
    await page.waitForTimeout(300);
    await expect(shown).toHaveAttribute('src', 'img/t-wait.webp');
    release();
    await expect(shown).toHaveAttribute('src', 'img/t-list.webp');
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
