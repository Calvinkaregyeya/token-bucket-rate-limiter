# Design: Configurable Distributed Rate Limiter

Tech lead's design for exposing per-API-key, tier-configurable rate limiting on a
public API platform handling ~50k req/s across a stateless fleet, growing ~2x/yr.

---

## 1. Clarified requirements & assumptions

Since I can't ask questions, here is what I assumed and why.

- **Accuracy is soft, not exact.** For usage-based limits ("100/min"), briefly
  allowing 101 or 99 is fine. I optimise for low latency and availability over
  perfect global counting. If a specific limit is *contractual/financial* (hard
  quota), it can opt into a stricter mode (see §5) — but that's the exception.
- **Limits are per API key**, resolved from a **tier** (free/pro/enterprise) with
  an optional **per-key override** for negotiated enterprise deals. Per-endpoint
  tiers are the same resolution keyed on `(tier, endpoint)` — modelled but not
  fully built here.
- **One window per key** in this prototype (e.g. 100/min). Real platforms layer
  several (100/min *and* 5000/day); that extends trivially to a list of buckets,
  all of which must pass. Called out, not implemented, to keep the core tight.
- **Config changes propagate in seconds, not instantly.** A limit edit doesn't
  need to be globally consistent the same millisecond.
- **The limiter must not be a single point of failure.** If its own datastore is
  down, the product should keep serving (see §5, fail-open).
- **Clock skew across servers exists** and is bounded (NTP, low tens of ms). The
  algorithm tolerates it and guards against backwards jumps.

---

## 2. Algorithm choice — token bucket

Each key has a bucket of `capacity` tokens that refills at `refillPerSec`. A
request spends one token; an empty bucket denies. Refill is computed *lazily*
from elapsed time — no background timers, O(1) time and O(1) state per key
(`{ tokens, lastRefillMs }`). Config is human-friendly `{ limit, window }`;
internally `capacity = limit`, `refillPerSec = limit / window`.

**Why token bucket:**

- **Matches billing semantics.** "N per minute" with tolerance for short,
  legitimate bursts (a client batch-calling the API) is exactly what a bucket
  models. Burst allowance is a first-class, tunable property (capacity).
- **Cheap at scale.** Two numbers per key, one arithmetic update per request. No
  per-request timestamp storage.
- **Ports cleanly to Redis.** The whole decision is a tiny read-modify-write that
  drops into a Lua script unchanged (see §3).
- **It's the industry norm** for this exact problem — Anthropic, Stripe, GitHub
  all use token-bucket-style continuous replenishment.

**Alternatives considered and rejected:**

| Algorithm             | Why not (here)                                                            |
| --------------------- | ------------------------------------------------------------------------ |
| **Fixed window**      | Classic 2x boundary burst (100 at 0:59, 100 at 1:00 = 200 in 2s).        |
| **Sliding window log**| Exact, but O(N) memory per key per window — a non-starter at 50k req/s.   |
| **Sliding window counter** | Strong, cheap approximation; but no explicit burst control and fiddlier to explain. Token bucket's burst-as-a-feature fits billing better. |
| **Leaky bucket (queue)** | Adds queuing/latency and traffic *shaping*, which we don't need for allow/deny. |

The prototype (`src/rate-limiter/token-bucket.ts`) is a pure function with
exhaustive tests, including refill, the full-refill cap, the exactly-at-limit
boundary, and a backwards clock jump.

---

## 3. Where state lives — in-memory here, centralized in production

Bucket state is **request-frequency data**, not business data: high write rate,
tiny per-key, tolerant of a little loss. Options, and the trade-off:

- **Per-instance in-memory (what this prototype uses).** Fastest — a `Map`
  lookup, zero network. But a fleet of N stateless servers behind an LB each keep
  *their own* counts, so a client can get up to **N× their limit** by spreading
  requests. Fine for a single process/demo; wrong for accurate per-key billing.
- **Centralized store — Redis (the production choice).** All servers share one
  source of truth. Every decision is one atomic operation against Redis. The
  read-modify-write **must be atomic** or two concurrent requests both spend the
  last token — so it runs as a **Lua script** (Redis executes it start-to-finish,
  uninterrupted). Cost: one ~0.3–0.5ms round trip per request. That's the
  consistency/latency trade — accurate global counts for a small, bounded latency
  add.
- **Hybrid (the 100x evolution).** Each instance keeps a local bucket for speed
  and periodically reconciles with Redis. Bounded inaccuracy, near-zero added
  latency. More moving parts; introduce it only when the central store becomes
  the bottleneck.

**The code is built for this swap.** The algorithm is a pure `tokenBucket()`
function; the `Store` interface owns atomicity. `MemoryStore` gets atomicity from
Node's single thread; a `RedisStore` would run the *same* `tokenBucket()` logic
inside a Lua script. Going distributed is a one-file change, not a rewrite —
which is exactly the point of putting the atomicity boundary at the store.

---

## 4. API / config shape

Customer-facing limits are expressed in plain language; burst is locked to the
limit (one number to reason about). Tier defaults with a per-key override:

```jsonc
{
  "tiers": {
    "free":       { "limit": 100,   "window": "1m" },
    "pro":        { "limit": 1000,  "window": "1m" },
    "enterprise": { "limit": 10000, "window": "1m" }
  },
  "keys": {
    "sk_live_abc": { "tier": "pro" },
    "sk_live_xyz": { "tier": "enterprise",
                     "override": { "limit": 50000, "window": "1m" } }
  }
}
```

Resolution is `keyOverride ?? tierDefault[key.tier]`. A config API would be
`PUT /v1/rate-limits/{apiKey}` accepting `{ tier, override? }`. Here it's an
in-memory module (`src/rate-limiter/config.ts`); in production it lives in a
config service / Redis and is hot-reloaded.

Response contract (see `src/common/rate-limit.guard.ts`):

```
200/201  X-RateLimit-Limit: 100
         X-RateLimit-Remaining: 87
         X-RateLimit-Reset: <unix seconds until a token is available>
429      Retry-After: 12
         { "error": { "type": "rate_limit_exceeded", "message": "..." } }
401      unknown / missing API key
```

---

## 5. Failure modes — fail **open**

If the store is slow, unreachable, or partitioned: the limiter **allows the
request** (after a tight timeout, ~10ms) and flags the decision. Rationale: rate
limiting is a *protective* control, not a *correctness* control. Returning errors
to every paying customer because our own Redis hiccuped is a worse outcome than
briefly under-enforcing. This is the industry default (Stripe, Cloudflare).

- To bound the abuse window during an outage, instances can **degrade to local
  in-memory limiting** — imperfect, but not wide open.
- The exception is **catastrophic-abuse thresholds** (very high global limits
  that exist to stop a DDoS). Those can **fail closed** — better to shed load than
  let an attack through. So the posture is fail-open by default, fail-closed for
  the small set of protection-only limits.
- Store timeouts are counted (`failOpen`, `storeTimeouts`) so a silent
  degradation is *loud* on the dashboard, not invisible.

---

## 6. Scaling notes

- **Today (~50k req/s):** with per-instance memory this is trivial (local map
  lookups). The real system uses Redis, so it's ~50k Redis ops/s — comfortable
  for a single primary.
- **10x (~500k req/s):** a single Redis primary starts to feel it. First moves:
  pipeline/batch, ensure each decision is one round trip, and **shard by key**
  (hash the API key across a Redis cluster) so load spreads. Bucket math is O(1),
  so CPU isn't the issue — the central store's throughput is.
- **100x (~5M req/s):** the centralized model is the bottleneck. Move to the
  **hybrid** design: local buckets per instance with periodic reconciliation to
  Redis, accepting bounded inaccuracy for a massive latency/throughput win. Also
  watch **hot keys** — one enterprise customer's key can hotspot a single shard;
  mitigate by splitting that key's budget across shards (local counters summing to
  the global limit).
- **First bottleneck, concretely:** central-store QPS and hot-key contention —
  not the algorithm, not CPU. Everything above targets exactly that.
- **Memory:** unbounded distinct keys grow state. Redis TTLs (or the
  `evictIdle` sweep here) reclaim idle keys.

---

## 7. Observability

Three signals — each tied to a specific failure this design can suffer
(exposed at `GET /metrics`, `src/rate-limiter/metrics.ts`):

1. **Deny rate** (`allowed` / `denied` / `denyRate`) — *is limiting happening?*
   A sudden spike means a bad config rollout denying everyone; a drop to zero
   means limits aren't being applied.
2. **Store latency + timeout/error rate** (`storeTimeouts`, `failOpen`) — *are we
   silently failing open?* This is the dangerous state: because we fail open, a
   broken store means we're **not enforcing**, and deny rate alone won't reveal
   it. Timeouts will.
3. **Top throttled keys** (`topThrottledKeys`) — *who is affected?* Distinguishes
   one abusive/misconfigured customer from systemic under-provisioning, and drives
   "you're hitting your plan limit, upgrade" conversations.
