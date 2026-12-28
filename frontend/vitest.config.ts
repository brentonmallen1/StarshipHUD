import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Playwright owns e2e/; its files end in .spec.ts too
    include: ['src/**/*.test.ts'],
  },
});
