import { describe, expect, it } from 'vitest';
import type { CargoSizeClass } from '../types';
import { CARGO_SHAPES, CARGO_SIZE_TILE_COUNT, buildOccupiedTilesSet, checkPlacementValidity, rotateShape } from './cargoShapes';

const placed = (cargo_id: string, x: number, y: number) =>
  ({ cargo_id, x, y, rotation: 0, cargo: { size_class: 'small' as const, shape_variant: 0 } });

describe('cargo shapes', () => {
  it('have as many tiles as their size says', () => {
    const sizes = Object.keys(CARGO_SHAPES) as CargoSizeClass[];
    expect(sizes).toHaveLength(7);
    for (const size of sizes) {
      for (const shape of CARGO_SHAPES[size]) {
        expect(shape.tiles, `${size} ${shape.name}`).toHaveLength(CARGO_SIZE_TILE_COUNT[size]);
      }
    }
  });

  it('turn in quarter steps and stay at the anchor', () => {
    const line: [number, number][] = [[0, 0], [1, 0], [2, 0]];
    expect(rotateShape(line, 1)).toEqual([[0, 2], [0, 1], [0, 0]]);
    expect(rotateShape(line, 4)).toEqual(line);
  });
});

describe('placing cargo', () => {
  const occupied = buildOccupiedTilesSet([placed('crate', 0, 0)]);
  const place = (x: number, y: number, rotation: number, taken: Set<string>) =>
    checkPlacementValidity(x, y, 'small', 0, rotation, 4, 4, taken).valid;

  it('refuses tiles outside the bay', () => {
    expect(place(1, 1, 0, occupied)).toBe(true);
    expect(place(2, 1, 0, occupied)).toBe(false);
    expect(place(2, 1, 90, occupied)).toBe(true);
    expect(place(2, 2, 90, occupied)).toBe(false);
  });

  it('refuses overlap, except with the cargo being moved', () => {
    expect(place(1, 0, 0, occupied)).toBe(false);
    expect(place(1, 0, 0, buildOccupiedTilesSet([placed('crate', 0, 0)], 'crate'))).toBe(true);
  });
});
