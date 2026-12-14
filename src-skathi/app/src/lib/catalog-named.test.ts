/** A title named from outside, against a viewer who switches the catalog off while it is looked up. */
import { expect, it, vi } from 'vitest';

const asked: string[] = [];
vi.mock('$host/catalog', async (orig) => ({
  ...(await orig<typeof import('$host/catalog')>()),
  catalogConfig: vi.fn(async () => null),
  catalogReady: vi.fn(async () => true),
  catalogSearch: vi.fn(async ({ query }: { query: string }) => {
    asked.push(query);
    return [];
  }),
}));

import { catalog, openNamedTitle } from './catalog.svelte';

it('asks nothing more and raises nothing once the catalog is off', async () => {
  const named = { title: 'Фьорд', original: 'Fjord', year: 2026, kind: null };
  catalog.enabled = true;
  await openNamedTitle(named);
  expect(asked).toEqual(['Fjord', 'Фьорд']);
  expect(catalog.open).toBe(true);

  catalog.open = false;
  asked.length = 0;
  const lookup = openNamedTitle(named);
  catalog.enabled = false;
  await lookup;
  expect(asked).toEqual([]);
  expect(catalog.open).toBe(false);
});
