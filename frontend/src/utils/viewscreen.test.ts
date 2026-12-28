import { describe, expect, it } from 'vitest';
import { isViewscreen } from './viewscreen';

describe('isViewscreen', () => {
  it.each([
    ['/ship_1/viewscreen/tactical', true],
    ['/ship_1/Viewscreen/tactical', true],
    ['/ship_1/panel/tactical', false],
    // A console that is called viewscreen is still an ordinary console
    ['/ship_1/panel/viewscreen/', false],
    ['/ship_1/admin/panel/viewscreen', false],
  ])('%s: %s', (path, expected) => expect(isViewscreen(path)).toBe(expected));
});
