import { test as base, expect } from '@playwright/test';

export { expect };
export type { APIRequestContext, Page } from '@playwright/test';

/** Opens consoles without the boot-up, which covers a console for its first seconds. boot.spec.ts tests it. */
export const test = base.extend({
  page: async ({ page }, run) => {
    await page.addInitScript(() => sessionStorage.setItem('booted-ship', location.pathname.split('/')[1]));
    await run(page);
  },
});
