import { describe, expect, it } from 'vitest';
import { isThisDevice, parseAddress } from './join';

const page = { protocol: 'http:', port: '7891' };

describe('parseAddress', () => {
  it.each([
    // An address alone is on the port where the HUD answers now
    ['192.168.1.20', 'http://192.168.1.20:7891'],
    [' ship.local ', 'http://ship.local:7891'],
    ['hud.local:80', 'http://hud.local'],
    ['192.168.1.20/ship_1', 'http://192.168.1.20:7891'],
    ['192.168.1.20:3000', 'http://192.168.1.20:3000'],
    // A full address is taken as it is
    ['https://hud.example.com', 'https://hud.example.com'],
    ['http://192.168.1.20:7891/ship_1/admin', 'http://192.168.1.20:7891'],
  ])('reads %s as %s', (typed, origin) => {
    expect(parseAddress(typed, page)).toBe(origin);
  });

  it.each(['', '   ', 'not an address', 'ftp://192.168.1.20', 'http://'])('refuses "%s"', (typed) => {
    expect(parseAddress(typed, page)).toBeNull();
  });
});

describe('isThisDevice', () => {
  it.each(['http://localhost:3000', 'http://hud.localhost', 'http://127.0.0.1:7891', 'http://[::1]:7891', 'http://0.0.0.0:7891'])(
    '%s leads a phone to itself',
    (origin) => expect(isThisDevice(origin)).toBe(true),
  );

  it.each(['http://192.168.1.20:7891', 'https://localhost.example.com', 'http://[fd00::1]:7891'])(
    '%s works for other devices',
    (origin) => expect(isThisDevice(origin)).toBe(false),
  );
});
