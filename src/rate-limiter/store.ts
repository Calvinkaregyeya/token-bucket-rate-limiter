import { BucketState, Decision, LimitConfig } from './types';
import { tokenBucket } from './token-bucket';

/**
 * Storage boundary for rate-limit state — and, critically, the ATOMICITY
 * boundary. `consume` must perform the read -> compute -> write as one
 * indivisible operation, otherwise two concurrent requests for the same key
 * could both read "1 token left" and both be allowed (the classic race).
 *
 *  - MemoryStore gets atomicity for free from Node's single-threaded event loop.
 *  - A production RedisStore would run the identical tokenBucket() logic inside
 *    a Lua script, which Redis executes atomically on the server. Swapping this
 *    interface's implementation is the only change needed to go distributed.
 */
export interface Store {
  consume(key: string, config: LimitConfig, now: number): Promise<Decision>;
}

/**
 * In-memory Store backed by a Map. Correct for a single process (the demo).
 *
 * NOT correct for a fleet of stateless servers: each instance would keep its
 * own counts, so a client could get up to N x their limit by spreading requests
 * across N instances. That is exactly why the design doc calls for a centralized
 * store in production — see DESIGN.md.
 */
export class MemoryStore implements Store {
  private readonly buckets = new Map<string, BucketState>();

  consume(key: string, config: LimitConfig, now: number): Promise<Decision> {
    // The critical section: no `await` between read and write, so a single
    // event-loop turn runs it to completion — atomic on this process.
    const prev = this.buckets.get(key);
    const { decision, next } = tokenBucket(prev, config, now);
    this.buckets.set(key, next);
    return Promise.resolve(decision);
  }

  /** Introspection helper (tests / debugging). */
  peek(key: string): BucketState | undefined {
    return this.buckets.get(key);
  }

  /**
   * Drop state for keys idle beyond `idleMs`. Unbounded key growth is the first
   * memory bottleneck at scale; a periodic sweep (or a TTL in Redis) bounds it.
   */
  evictIdle(now: number, idleMs: number): number {
    let removed = 0;
    for (const [key, state] of this.buckets) {
      if (now - state.lastRefillMs > idleMs) {
        this.buckets.delete(key);
        removed++;
      }
    }
    return removed;
  }

  get size(): number {
    return this.buckets.size;
  }
}
