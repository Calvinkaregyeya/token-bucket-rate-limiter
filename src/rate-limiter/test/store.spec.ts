import { MemoryStore } from '../store';
import { LimitConfig } from '../types';

const cfg: LimitConfig = { limit: 3, window: '1m' };

describe('MemoryStore', () => {
  it('persists state across consume calls and denies past the limit', async () => {
    const store = new MemoryStore();
    const t0 = 1_000_000;

    const d1 = await store.consume('k1', cfg, t0);
    const d2 = await store.consume('k1', cfg, t0);
    const d3 = await store.consume('k1', cfg, t0);
    const d4 = await store.consume('k1', cfg, t0);

    expect([d1, d2, d3].every((d) => d.allowed)).toBe(true);
    expect(d4.allowed).toBe(false);
  });

  it('isolates state per key', async () => {
    const store = new MemoryStore();
    const t0 = 1_000_000;

    await store.consume('a', cfg, t0);
    await store.consume('a', cfg, t0);
    await store.consume('a', cfg, t0);
    const aDenied = await store.consume('a', cfg, t0);
    const bAllowed = await store.consume('b', cfg, t0);

    expect(aDenied.allowed).toBe(false);
    expect(bAllowed.allowed).toBe(true);
  });

  it('exposes bucket state via peek', async () => {
    const store = new MemoryStore();
    const t0 = 1_000_000;
    await store.consume('k', cfg, t0);
    expect(store.peek('k')?.tokens).toBeCloseTo(2);
    expect(store.peek('missing')).toBeUndefined();
  });

  it('evicts idle keys and reports the count removed', async () => {
    const store = new MemoryStore();
    const t0 = 1_000_000;
    await store.consume('idle', cfg, t0);
    await store.consume('fresh', cfg, t0 + 50_000);

    const removed = store.evictIdle(t0 + 60_000, 30_000);
    expect(removed).toBe(1);
    expect(store.peek('idle')).toBeUndefined();
    expect(store.peek('fresh')).toBeDefined();
    expect(store.size).toBe(1);
  });
});
