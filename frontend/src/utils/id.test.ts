import { expect, it } from 'vitest';
import { newId } from './id';

it('gives a different id of 24 hex digits each time', () => {
  const ids = Array.from({ length: 100 }, newId);
  expect(ids.filter((id) => !/^[0-9a-f]{24}$/.test(id))).toEqual([]);
  expect(new Set(ids).size).toBe(100);
});
