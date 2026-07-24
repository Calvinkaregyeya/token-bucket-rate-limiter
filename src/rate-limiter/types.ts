/** A limit expressed in human-friendly terms — the deliverable-7 config shape. */
export interface LimitConfig {
  /**
   * Sustained number of requests allowed per window. This is ALSO the burst
   * capacity: by design (decision D1) burst is locked to equal the limit, so a
   * single number fully describes the customer-facing limit ("100 per minute").
   */
  limit: number;
  /** Window string, e.g. "1s", "30s", "5m", "1h", "1d". */
  window: string;
}

/** Per-key token-bucket state. Two numbers — O(1) space per key. */
export interface BucketState {
  /** Current token count. Fractional, because the bucket refills continuously. */
  tokens: number;
  /** Epoch millis of the last time we recomputed the token count. */
  lastRefillMs: number;
}

/** The outcome of a single allow/deny decision. */
export interface Decision {
  allowed: boolean;
  /** Whole tokens remaining after this decision (floored, never negative). */
  remaining: number;
  /** The configured limit — feeds the X-RateLimit-Limit header. */
  limit: number;
  /** Epoch millis when the bucket is next expected to hold >= 1 token. */
  resetMs: number;
  /** Millis the caller should wait before retrying. 0 when allowed. */
  retryAfterMs: number;
  /** True when the decision came from the fail-open fallback (store error). */
  failOpen?: boolean;
}
