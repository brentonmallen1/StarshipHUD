/** A random id. crypto.randomUUID is missing on http, which is how most tables open the HUD. */
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');
}
