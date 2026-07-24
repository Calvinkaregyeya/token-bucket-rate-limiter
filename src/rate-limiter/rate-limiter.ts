import { Decision, LimitConfig } from './types';
import { Store } from './store';

export interface RateLimiterOptions {
  store: Store;
  /** Injectable clock; defaults to Date.now. Tests pass a controllable one. */
  now?: () => number;
  /** Max time to wait on the store before failing open. */
  storeTimeoutMs?: number;
  /** Observability hook fired when the store times out / errors (no-op default). */
  onStoreTimeout?: () => void;
}

/**
 * Orchestrates a single rate-limit decision:
 *
 *   1. ask the (atomic) store to consume a token,
 *   2. bound that call with a timeout, and
 *   3. FAIL OPEN if the store is slow or unreachable.
 *
 * Rationale for fail-open (decision Q6): rate limiting is a protective control,
 * not a correctness control. Taking every customer down because the limiter's
 * own datastore hiccuped is worse than briefly under-enforcing. The `failOpen`
 * flag on the returned Decision lets callers and metrics see when this happens.
 *
 * Config resolution (tier default vs. per-key override) happens upstream; this
 * class receives an already-resolved LimitConfig.
 */
export class RateLimiter {
  private readonly store: Store;
  private readonly now: () => number;
  private readonly storeTimeoutMs: number;
  private readonly onStoreTimeout: () => void;

  constructor(options: RateLimiterOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
    this.storeTimeoutMs = options.storeTimeoutMs ?? 10;
    this.onStoreTimeout = options.onStoreTimeout ?? (() => {});
  }

  async check(key: string, config: LimitConfig): Promise<Decision> {
    const now = this.now();
    try {
      return await this.withTimeout(this.store.consume(key, config, now));
    } catch {
      this.onStoreTimeout();
      return this.failOpenDecision(config, now);
    }
  }

  private withTimeout(promise: Promise<Decision>): Promise<Decision> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('rate-limit store timeout')),
        this.storeTimeoutMs,
      );
    });
    // Whichever settles first wins; the store's own rejection propagates as-is.
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  private failOpenDecision(config: LimitConfig, now: number): Decision {
    return {
      allowed: true,
      remaining: config.limit,
      limit: config.limit,
      resetMs: now,
      retryAfterMs: 0,
      failOpen: true,
    };
  }
}
