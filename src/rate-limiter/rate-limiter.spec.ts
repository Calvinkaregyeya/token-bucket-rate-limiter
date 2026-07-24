import { RateLimiter } from './rate-limiter';
import { MemoryStore, Store } from './store';
import { Decision, LimitConfig } from './types';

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

  it('fails OPEN when the store errors, flagging the decision and firing the hook', async () => {
    const failing: Store = {
      consume: () => Promise.reject(new Error('redis down')),
    };
    const onStoreTimeout = jest.fn();
    const rl = new RateLimiter({ store: failing, onStoreTimeout });

    const decision = await rl.check('k', cfg);

    expect(decision.allowed).toBe(true);
    expect(decision.failOpen).toBe(true);
    expect(onStoreTimeout).toHaveBeenCalledTimes(1);
  });

  it('fails OPEN when the store hangs past the timeout', async () => {
    const hanging: Store = {
      consume: () => new Promise<Decision>(() => {}), // never resolves
    };
    const onStoreTimeout = jest.fn();
    const rl = new RateLimiter({
      store: hanging,
      storeTimeoutMs: 5,
      onStoreTimeout,
    });

    const decision = await rl.check('k', cfg);

    expect(decision.allowed).toBe(true);
    expect(decision.failOpen).toBe(true);
    expect(onStoreTimeout).toHaveBeenCalledTimes(1);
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
