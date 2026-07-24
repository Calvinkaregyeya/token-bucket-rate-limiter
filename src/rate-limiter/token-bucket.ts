import { BucketState, Decision, LimitConfig } from './types';
import { parseWindow } from './window';

/**
 * Derive the two native token-bucket parameters from a human-friendly config.
 *
 *   capacity     = limit           (burst is locked to the limit — decision D1)
 *   refillPerSec = limit / window  (the sustained rate that tops the bucket up)
 */
export function bucketParams(config: LimitConfig): {
  capacity: number;
  refillPerSec: number;
} {
  const windowSeconds = parseWindow(config.window);
  return {
    capacity: config.limit,
    refillPerSec: config.limit / windowSeconds,
  };
}

/**
 * The pure rate-limiting decision — the core prototype (deliverable B).
 *
 * No I/O and no clock of its own: `now` (epoch millis) is passed in, which is
 * what makes it exhaustively and deterministically testable. Given the previous
 * bucket state it returns BOTH the allow/deny decision and the next state to
 * persist.
 *
 * The caller (a Store) is responsible for making the read -> tokenBucket() ->
 * write sequence atomic. In production the identical logic runs inside a Redis
 * Lua script (atomic on the server); in this prototype it runs inside a
 * single-threaded Node process (atomic by virtue of the event loop).
 */
export function tokenBucket(
  prev: BucketState | undefined,
  config: LimitConfig,
  now: number,
): { decision: Decision; next: BucketState } {
  const { capacity, refillPerSec } = bucketParams(config);

  // First time we see this key: start with a full bucket.
  const last: BucketState = prev ?? { tokens: capacity, lastRefillMs: now };

  // Lazily refill based on elapsed time, capped at capacity. Guard against a
  // clock that appears to move backwards (elapsed can never be negative).
  const elapsedSec = Math.max(0, (now - last.lastRefillMs) / 1000);
  const tokens = Math.min(capacity, last.tokens + elapsedSec * refillPerSec);

  const allowed = tokens >= 1;
  const remainingTokens = allowed ? tokens - 1 : tokens;

  // When denied, how long until we accrue the fraction of a token we're short.
  const deficit = allowed ? 0 : 1 - tokens;
  const retryAfterMs =
    allowed || refillPerSec === 0
      ? 0
      : Math.ceil((deficit / refillPerSec) * 1000);

  // When the bucket next holds >= 1 token, measured from `now`.
  const resetMs = allowed ? now : now + retryAfterMs;

  return {
    decision: {
      allowed,
      remaining: Math.max(0, Math.floor(remainingTokens)),
      limit: capacity,
      resetMs,
      retryAfterMs,
    },
    next: { tokens: remainingTokens, lastRefillMs: now },
  };
}
