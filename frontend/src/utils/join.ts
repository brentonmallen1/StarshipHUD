const SCREEN_KEY = 'screen-id';
const NAME_KEY = 'player-name';
const ADDRESS_KEY = 'join-address';

/**
 * Names this tab to the server. It survives a refresh, so a refresh doesn't add a second screen.
 * Browsers copy it to a duplicated tab, so those two count as one screen.
 */
export function getScreenId(): string {
  let id = sessionStorage.getItem(SCREEN_KEY);
  if (!id) {
    // crypto.randomUUID is missing on http, which is how most tables open the HUD
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(SCREEN_KEY, id);
  }
  return id;
}

export function getPlayerName(): string {
  return localStorage.getItem(NAME_KEY) ?? '';
}

export function savePlayerName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}

/**
 * The address a GM typed, as an origin, or null when it isn't one. "192.168.1.20" alone gets
 * the protocol and port of the page, because that is where the HUD answers.
 */
export function parseAddress(typed: string, page: { protocol: string; port: string }): string | null {
  const text = typed.trim();
  const isFull = /^[a-z]+:\/\//i.test(text);
  let url: URL;
  try {
    url = new URL(isFull ? text : `${page.protocol}//${text}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  // Read from the text, because URL drops a typed port that is the protocol's default
  const hasPort = /^[^/]*:\d+(\/|$)/.test(text);
  if (!isFull && !hasPort) url.port = page.port;
  return url.origin;
}

/** Whether the address means "this device", so it leads a phone to itself */
export function isThisDevice(origin: string): boolean {
  const { hostname } = new URL(origin);
  return /^(localhost|.+\.localhost|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/.test(hostname);
}

/** The page's own address, or the one typed before when the page's own is no use to a phone */
export function getJoinAddress(): string {
  const { origin } = window.location;
  return (isThisDevice(origin) && localStorage.getItem(ADDRESS_KEY)) || origin;
}

export function saveJoinAddress(address: string): void {
  // Elsewhere the page's own address works for phones, so it is the better start next time
  if (isThisDevice(window.location.origin) && !isThisDevice(address)) localStorage.setItem(ADDRESS_KEY, address);
}
