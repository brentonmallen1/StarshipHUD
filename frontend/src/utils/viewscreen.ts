/** What the GM's pages and the viewscreen window tell each other, on a channel per ship */
export type ViewscreenMessage =
  /** From the viewscreen: the console it shows, or null as it closes */
  | { showing: string | null }
  /** From a GM page: show this console */
  | { show: string }
  /** From a GM page that just opened: is there a viewscreen? */
  | { ask: true };

export const viewscreenChannel = (shipId: string) => new BroadcastChannel(`viewscreen-${shipId}`);

/**
 * Whether this window is the viewscreen. Read from the address, because the API client needs
 * it before any component renders. Case is ignored, as the router does: otherwise a typed
 * /Viewscreen/ would open the window with a GM's rights.
 */
export function isViewscreen(pathname = window.location.pathname): boolean {
  return /^\/[^/]+\/viewscreen\//i.test(pathname);
}
