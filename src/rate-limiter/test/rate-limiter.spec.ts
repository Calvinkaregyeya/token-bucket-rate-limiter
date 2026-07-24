import { RateLimiter } from '../rate-limiter';
import { MemoryStore, Store } from '../store';
import { Metrics } from '../metrics';
import { Decision, LimitConfig } from '../types';

const cfg: LimitConfig = { limit: 2, window: '1m' };

describe('RateLimiter', () => {
  it('delegates to the store and returns its decision', async () => {
    const store = new MemoryStore();
    const clock = 1_000_000;
    const rl = new RateLimiter({ store, now: () => clock });

    expect((await rl.check('k', cfg)).allowed).toBe(true);
    expect((await rl.check('k', cfg)).allowed).toBe(true);
    expect((await rl.check('k', cfg)).allowed).toBe(false); // limit is 2
  });

  it('uses the injected clock so refills are deterministic', async () => {
    const store = new MemoryStore();
    let clock = 1_000_000;
    const rl = new RateLimiter({ store, now: () => clock });

    await rl.check('k', cfg);
    await rl.check('k', cfg);
    expect((await rl.check('k', cfg)).allowed).toBe(false);

    // refill is 2/60 per sec => one token every 30s. Advance 30s.
    clock += 30_000;
    expect((await rl.check('k', cfg)).allowed).toBe(true);
  });

  it('records every decision to metrics (allow and deny)', async () => {
    const store = new MemoryStore();
    const metrics = new Metrics();
    const rl = new RateLimiter({ store, now: () => 1_000_000, metrics });

    await rl.check('k', cfg); // allowed
    await rl.check('k', cfg); // allowed
    await rl.check('k', cfg); // denied (limit is 2)

    expect(metrics.allowed).toBe(2);
    expect(metrics.denied).toBe(1);
    expect(metrics.storeTimeouts).toBe(0);
  });

  it('fails OPEN when the store errors, recording a store timeout + fail-open decision', async () => {
    const failing: Store = {
      consume: () => Promise.reject(new Error('redis down')),
    };
    const metrics = new Metrics();
    const rl = new RateLimiter({ store: failing, metrics });

    const decision = await rl.check('k', cfg);

    expect(decision.allowed).toBe(true);
    expect(decision.failOpen).toBe(true);
    expect(metrics.storeTimeouts).toBe(1);
    expect(metrics.failOpen).toBe(1);
    expect(metrics.allowed).toBe(1);
  });

  it('fails OPEN when the store hangs past the timeout', async () => {
    const hanging: Store = {
      consume: () => new Promise<Decision>(() => {}), // never resolves
    };
    const metrics = new Metrics();
    const rl = new RateLimiter({
      store: hanging,
      storeTimeoutMs: 5,
      metrics,
    });

    const decision = await rl.check('k', cfg);

    expect(decision.allowed).toBe(true);
    expect(decision.failOpen).toBe(true);
    expect(metrics.storeTimeouts).toBe(1);
    expect(metrics.failOpen).toBe(1);
  });

  it('defaults the clock to Date.now (works under fake timers)', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-07-24T00:00:00Z'));
    try {
      const store = new MemoryStore();
      const rl = new RateLimiter({ store });
      const decision = await rl.check('k', cfg);
      expect(decision.allowed).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
