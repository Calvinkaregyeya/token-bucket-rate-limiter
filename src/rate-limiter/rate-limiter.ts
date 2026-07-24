import { Decision, LimitConfig } from './types';
import { Store } from './store';
import { Metrics } from './metrics';

export interface RateLimiterOptions {
  store: Store;
  /** Injectable clock; defaults to Date.now. Tests pass a controllable one. */
  now?: () => number;
  /** Max time to wait on the store before failing open. Defaults to 10ms. */
  storeTimeoutMs?: number;
  /** Where decisions and store timeouts are recorded. Defaults to a fresh Metrics. */
  metrics?: Metrics;
}

/**
 * Orchestrates a single rate-limit decision:
 *
 *   1. ask the (atomic) store to consume a token,
 *   2. bound that call with a timeout,
 *   3. FAIL OPEN if the store is slow or unreachable, and
 *   4. record the outcome to metrics.
 *
 * Owning the metrics reporting here keeps all decision-accounting in one place;
 * callers (e.g. the HTTP guard) only translate the returned Decision into a
 * response and never have to remember to log anything.
 */
export class RateLimiter {
  private readonly store: Store;
  private readonly now: () => number;
  private readonly storeTimeoutMs: number;
  private readonly metrics: Metrics;

  constructor(options: RateLimiterOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
    this.storeTimeoutMs = options.storeTimeoutMs ?? 10;
    this.metrics = options.metrics ?? new Metrics();
  }

  async check(key: string, config: LimitConfig): Promise<Decision> {
    const now = this.now();
    let decision: Decision;

    try {
      decision = await this.withTimeout(this.store.consume(key, config, now));
    } catch {
      this.metrics.recordStoreTimeout();
      decision = this.failOpenDecision(config, now);
    }

    this.metrics.recordDecision(
      key,
      decision.allowed,
      decision.failOpen ?? false,
    );
    return decision;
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
