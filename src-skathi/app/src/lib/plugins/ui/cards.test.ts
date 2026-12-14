import { expect, it } from 'vitest';
import { gridCells, gridStep, inView, lengthOf, listCells } from './cards';

it('a grid fills its width with whole pixels and never goes under two columns', () => {
  for (const shape of ['poster', 'wide', 'square'] as const) {
    for (let room = 100; room < 2600; room += 7) {
      const c = gridCells(room, shape);
      const used = c.columns * c.width + (c.columns - 1) * 16;
      expect(c.columns).toBeGreaterThanOrEqual(2);
      expect(Number.isInteger(c.width) && Number.isInteger(c.height)).toBe(true);
      expect(used).toBeLessThanOrEqual(room);
      expect(room - used).toBeLessThan(c.columns);
    }
  }
});

it('draws what is in view and a little more, for any place it is scrolled to', () => {
  const c = gridCells(1000, 'poster');
  const count = 2000;
  for (let from = -900; from < lengthOf(c, count) + 900; from += 173) {
    const seen = { from, to: from + 700 };
    const [a, b] = inView(c.stepY, c.height, c.columns, count, seen, 2);
    expect(b - a).toBeLessThanOrEqual(c.columns * 8);
    for (let i = 0; i < count; i++) {
      const top = Math.floor(i / c.columns) * c.stepY;
      if (top < seen.to && top + c.height > seen.from) expect(i >= a && i < b).toBe(true);
    }
  }
  expect(inView(c.stepY, c.height, c.columns, 0, { from: 0, to: 700 }, 2)).toEqual([0, 0]);
  expect(lengthOf(listCells(600, 'wide'), 0)).toBe(0);
});

it('the arrows walk a grid and stay in it', () => {
  // 0 1 2 3 / 4 5 6 7 / 8 9
  expect(gridStep('ArrowRight', 3, 10, 4)).toBe(4);
  expect(gridStep('ArrowDown', 1, 10, 4)).toBe(5);
  expect(gridStep('ArrowDown', 6, 10, 4)).toBe(9);
  expect(gridStep('ArrowDown', 9, 10, 4)).toBe(null);
  expect(gridStep('ArrowUp', 2, 10, 4)).toBe(null);
  expect(gridStep('ArrowLeft', 0, 10, 4)).toBe(null);
  expect(gridStep('End', 0, 10, 4)).toBe(9);
  expect(gridStep('ArrowRight', 3, 10, 1)).toBe(null);
});
