import { bucketParams, tokenBucket } from '../token-bucket';
import { BucketState, Decision, LimitConfig } from '../types';

const cfg: LimitConfig = { limit: 5, window: '1m' }; // 5 tokens, refill 5/60 per sec

/** Helper: run a sequence of requests from a starting state, all at time `now`. */
function consumeN(n: number, start: BucketState | undefined, now: number) {
  let state = start;
  const decisions: Decision[] = [];
  for (let i = 0; i < n; i++) {
    const res = tokenBucket(state, cfg, now);
    decisions.push(res.decision);
    state = res.next;
  }
  return { decisions, state };
}

describe('bucketParams', () => {
  it('locks burst capacity to the limit and derives the refill rate (D1)', () => {
    expect(bucketParams({ limit: 100, window: '1m' })).toEqual({
      capacity: 100,
      refillPerSec: 100 / 60,
    });
    expect(bucketParams({ limit: 5000, window: '1d' })).toEqual({
      capacity: 5000,
      refillPerSec: 5000 / 86400,
    });
  });
});

describe('tokenBucket', () => {
  it('allows exactly `limit` requests from a fresh key, then denies', () => {
    const t0 = 1_000_000;
    const { decisions } = consumeN(6, undefined, t0);

    expect(decisions.slice(0, 5).every((d) => d.allowed)).toBe(true);
    expect(decisions[5].allowed).toBe(false);
  });

  it('reports remaining counting down and the correct limit', () => {
    const t0 = 1_000_000;
    const { decisions } = consumeN(5, undefined, t0);
    expect(decisions.map((d) => d.remaining)).toEqual([4, 3, 2, 1, 0]);
    expect(decisions.every((d) => d.limit === 5)).toBe(true);
  });

  it('computes retryAfter when denied (time to accrue one full token)', () => {
    const t0 = 1_000_000;
    const { state } = consumeN(5, undefined, t0); // bucket now empty
    const denied = tokenBucket(state, cfg, t0).decision;

    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    // refill is 5/60 tokens per sec => one token every 12s => 12000ms.
    expect(denied.retryAfterMs).toBe(12_000);
    expect(denied.resetMs).toBe(t0 + 12_000);
  });

  it('refills over time and allows again after enough has elapsed', () => {
    const t0 = 1_000_000;
    const { state } = consumeN(5, undefined, t0); // empty at t0

    // 12s later exactly one token has refilled -> one request allowed, next denied.
    const t1 = t0 + 12_000;
    const first = tokenBucket(state, cfg, t1);
    expect(first.decision.allowed).toBe(true);
    const second = tokenBucket(first.next, cfg, t1);
    expect(second.decision.allowed).toBe(false);
  });

  it('allows a partial-but-insufficient refill through only when >= 1 token', () => {
    const t0 = 1_000_000;
    const { state } = consumeN(5, undefined, t0); // empty

    // 6s later only ~0.5 tokens refilled -> still denied.
    const partial = tokenBucket(state, cfg, t0 + 6_000);
    expect(partial.decision.allowed).toBe(false);
  });

  it('caps refill at capacity — idle time never over-accumulates tokens', () => {
    const t0 = 1_000_000;
    const { state } = consumeN(5, undefined, t0); // empty

    // Idle for a full day; bucket must cap at 5, not 5 + a day's worth.
    const t1 = t0 + 86_400_000;
    const { decisions, state: after } = consumeN(6, state, t1);

    expect(decisions.slice(0, 5).every((d) => d.allowed)).toBe(true);
    expect(decisions[5].allowed).toBe(false);
    expect(after.tokens).toBeLessThanOrEqual(5);
  });

  it('treats a backwards clock jump as zero elapsed (no negative refill)', () => {
    const t0 = 1_000_000;
    const { state } = consumeN(2, undefined, t0); // 3 tokens left

    // now moves backwards — must not remove tokens.
    const back = tokenBucket(state, cfg, t0 - 5_000);
    expect(back.decision.allowed).toBe(true);
    expect(back.next.tokens).toBeCloseTo(2); // 3 - 1 consumed, no negative refill
  });
});
