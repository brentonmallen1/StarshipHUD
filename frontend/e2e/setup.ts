import { request, type FullConfig } from '@playwright/test';

/** A new install has no ship, so give the tests the demo ship. It comes first in the ship list. */
export default async function createDemoShip(config: FullConfig): Promise<void> {
  const api = await request.newContext({ baseURL: config.projects[0].use.baseURL });
  const response = await api.post('/api/ships', { data: { name: 'ISV Constellation', starter: 'explorer' } });
  if (!response.ok()) throw new Error(`No demo ship: ${await response.text()}`);
  await api.dispose();
}
