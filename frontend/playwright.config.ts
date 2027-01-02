import { createServer } from 'node:net';
import { defineConfig, devices } from '@playwright/test';

const isFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });

/** The first free pair of ports, so two test runs can go at the same time. */
async function freePorts(): Promise<number> {
  for (let port = 18731; port < 18771; port += 2) {
    if ((await isFree(port)) && (await isFree(port + 1))) return port;
  }
  throw new Error('No free port pair for the browser tests between 18731 and 18770');
}

// Smoke tests run against a throwaway backend + Vite dev server on uncommon
// ports so they never collide with a running dev stack or container. Playwright
// loads this file again in each worker, after the servers have taken the ports,
// so the choice is kept in the environment that workers inherit.
process.env.E2E_API_PORT ??= String(await freePorts());
const API_PORT = Number(process.env.E2E_API_PORT);
const WEB_PORT = API_PORT + 1;
// Per port, because each run deletes these folders when it starts
const DATA_DIR = `e2e/.data/${API_PORT}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/setup.ts',
  outputDir: `test-results/${API_PORT}`,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        // Locally, drive the installed Google Chrome (no browser download);
        // CI installs Playwright's Chromium instead
        channel: process.env.CI ? undefined : 'chrome',
      },
    },
  ],
  webServer: [
    {
      // Fresh database every run; auth disabled (trusted-table mode)
      command:
        `rm -rf ${DATA_DIR} && mkdir -p ${DATA_DIR} && cd ../backend && ` +
        `DATABASE_URL=sqlite+aiosqlite:///../frontend/${DATA_DIR}/e2e.db ` +
        `UPLOADS_DIR=../frontend/${DATA_DIR}/uploads AUTH_ENABLED=false ` +
        `uv run uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT}`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort --bypass-lock`,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
