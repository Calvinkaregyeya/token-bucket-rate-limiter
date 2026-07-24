# Probe session: Distributed Rate Limiter take-home

_Started: 2026-07-24_
_Status: complete_
_Level: implementation_
_Extra instructions: Standalone deliverable (NOT part of osebo-api). Next.js app, testable. No DB — in-memory objects. Rate limiter behind an API key. May borrow an osebo-like feature as the protected endpoint._

## Goal

Produce the deliverables for a senior backend take-home: (A) a design document for a distributed, per-API-key configurable rate limiter for a Stripe/Twilio-like public API platform (~50k req/s, 2x/yr growth, stateless fleet behind an LB); (B) a small prototype of the core allow/deny decision logic with tests; (C) a plain-language "explain it to a PM" note. Additionally, wrap the prototype in a standalone, testable Next.js app that enforces a configurable rate limit behind an API key, using in-memory state only (no DB). The challenge rewards clear scoping, reasoned trade-offs, scale reasoning (10x/100x/1000x), and understanding failure modes over lines of code.

## Open questions

_(none — all queued questions resolved)_

## Dependencies

- Q1 → Q7, Q8, Q9 (framing sets effort allocation & what the app is)
- Q2 → Q4, Q9 (algorithm constrains composite limits and prototype API)
- Q3 → Q6 (state model drives failure-mode choice)
- Q5 → (design-level) config shape
- Q7 → Q8 (domain grounds the demo)

## Decisions

### Q1: Deliverable framing

- **Decision:** Design-doc-centric (challenge-faithful). The design doc (A) and plain-language note (C) are primary; the prototype (B) is a tight, well-tested `RateLimiter` class; the Next.js app is a thin demo wrapping that class in one protected API route to prove end-to-end behavior (request → 429 → headers).
- **Why:** The rubric explicitly rewards judgment and written reasoning over code volume; the app is a differentiator only if it stays a thin, honest demonstration. Keeps Q8/Q9 simple.
- **Date:** 2026-07-24

### Q2: Algorithm choice

- **Decision:** Token bucket as the implemented core. Doc walks through rejected alternatives: fixed window (name the 2x boundary-burst failure), sliding window counter (strongest alternative — approximation vs. explicit burst allowance), sliding window log (O(N) memory, non-starter at 50k req/s), leaky bucket (queuing/shaping semantics, overkill).
- **Why:** Matches per-key billing semantics with an explicit, tunable burst allowance (capacity); O(1) time/space with lazy refill (~5-line prototype); it's what Anthropic/Stripe/GitHub use; ports almost unchanged to a Redis Lua script, setting up the distributed-state section.
- **Date:** 2026-07-24

### Q3: State-location narrative

- **Decision:** Prototype and Next.js app use an in-memory `Map`-backed store behind a small `Store` interface (atomic `consume`). Design doc argues production = **centralized Redis with one atomic Lua script per decision** (rejecting pure per-instance memory, which lets a customer get N× their limit across N servers, as unfit for billing accuracy). Hybrid (local buckets + periodic central reconciliation) is described as the **100x evolution**.
- **Why:** Honest about the distributed problem while keeping the prototype DB-free; the `Store` seam makes the Redis swap a one-file change and gives a clean test seam; covers the full consistency/latency spectrum (LB-local speed vs. ~0.5ms Redis round trip vs. bounded-drift hybrid).
- **Date:** 2026-07-24

### Q4: Composite / multi-window limits

- **Decision:** Single window per key in the prototype. Document the list-of-buckets extension (draw a token from every bucket; deny if any dry; report the tightest) as an obvious next step in the doc.
- **Why:** Keeps the prototype lean; the multi-window extension is genuinely trivial (a loop over buckets) and can be described without implementing.
- **Date:** 2026-07-24

### Q5: Tier configuration model

- **Decision:** Two-layer resolution — static `tier → limit` defaults (free/pro/enterprise), each API key assigned a tier, with an optional per-key explicit override that wins: `keyOverride ?? tierDefault[key.tier]`. Per-endpoint dimension mentioned as "same resolution keyed on `(tier, endpoint)`" without fully implementing.
- **Why:** Captures both realities the scenario names (plan-based tiers + enterprise custom limits) with a simple, PM-explainable lookup.
- **Date:** 2026-07-24

### Q6: Fail open vs fail closed

- **Decision:** Fail open with a tight timeout (~5–10ms) — on store slow/unreachable, allow the request and emit a metric; optionally degrade to per-instance in-memory limiting to bound the abuse window. Name tier/severity split (fail closed only for catastrophic abuse thresholds) as the refinement.
- **Why:** Rate limiting is a protective control, not a correctness control; taking every customer down because the limiter's Redis hiccuped is worse than briefly under-enforcing. Industry default (Stripe/Cloudflare). PM line: "we'd rather briefly under-enforce than take every customer down."
- **Date:** 2026-07-24

### Q7: Domain modeled

- **Decision:** Generic Stripe/Twilio-like resource — a mock endpoint (e.g. `POST /v1/messages`) with the API key in `Authorization: Bearer sk_...`. No osebo specifics.
- **Why:** The challenge already casts the world as a Stripe/Twilio-like platform; neutral and legible for an external grader with zero context cost.
- **Date:** 2026-07-24

### Q8: Next.js app scope

- **Decision:** Single protected API route (`POST /api/v1/messages`) guarded by the limiter keyed on the `Authorization` API key: `200` + `X-RateLimit-*` headers when allowed, `429` + `Retry-After` when limited. No UI. README with curl loop examples; tests do the demonstrating. (Optional minimal demo page only after doc + prototype are done.)
- **Why:** Most faithful to the design-doc-centric framing; interesting behavior is visible via status/headers; spends time on reasoning, not UI plumbing.
- **Date:** 2026-07-24

### Q9: Prototype boundary

- **Decision:** A `RateLimiter` class constructed with `{ store, now }` (`now: () => number` defaults to `Date.now`); method `consume(key, { capacity, refillPerSec }) → { allowed, remaining, retryAfterMs }`. Store is the in-memory `Map` seam from Q3. Tests inject a fake clock + fake store for deterministic assertions; the Next.js route calls the same `consume` with real clock + a module-singleton store. Redis = another `Store` impl.
- **Why:** Deterministic, fast edge-case tests (empty bucket, partial/full refill cap, exactly-at-limit) with no `sleep`; clean separation of pure logic / storage / transport; one-class in-memory→Redis swap; single artifact for deliverable B.
- **Date:** 2026-07-24

### D1: Config/API JSON shape

- **Decision:** Human-friendly `{ limit, window }` — no burst field. Internally `capacity = limit`, `refillPerSec = limit / parseWindow(window)`, so burst is structurally locked to equal limit. Tier defaults table + per-key `{ tier, override? }`. Example:
  ```jsonc
  {
    "tiers": {
      "free":       { "limit": 100,   "window": "1m" },
      "pro":        { "limit": 1000,  "window": "1m" },
      "enterprise": { "limit": 10000, "window": "1m" }
    },
    "keys": {
      "sk_live_abc": { "tier": "pro" },
      "sk_live_xyz": { "tier": "enterprise", "override": { "limit": 50000, "window": "1m" } }
    }
  }
  ```
- **Why:** User wants burst to always equal limit; omitting the burst field enforces that structurally and keeps the config simplest/PM-readable ("100 requests/minute").
- **Date:** 2026-07-24

### D2: HTTP response / header shape

- **Decision:** Full standard headers on every response: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (unix seconds until next token available); `Retry-After` (seconds) on 429 only. Structured 429 body: `{ "error": { "type": "rate_limit_exceeded", "message": "..." } }`. For token bucket, `Reset` = time until next token refills (`ceil(1/refillPerSec)` when empty).
- **Why:** Matches Stripe/GitHub/IETF conventions; only a few lines; makes the demo self-evidently working (watch Remaining count to 0 → 429 + Retry-After); lets well-behaved clients self-throttle.
- **Date:** 2026-07-24

### D3: Testing framework + clock-mocking mechanics

- **Decision:** Jest with fake timers. `now` defaults to `Date.now`; tests use `jest.useFakeTimers()` + `jest.setSystemTime()` to control time deterministically (or pass an explicit `now` for fully manual control). Still composes with the Q9 injected-clock design; no real `sleep`. Edge cases: exhaust bucket → deny, advance time → partial refill allows, full-refill cap, exactly-at-limit.
- **Why:** User's choice. Works with the injected clock (now defaults to Date.now, fake timers control Date.now).
- **Date:** 2026-07-24

### D4: Observability

- **Decision:** Three non-overlapping signals: (1) **deny rate** — `ratelimit_decisions_total{result="allow|deny"}` as a ratio (is limiting happening? did a rollout start denying everyone / nobody?); (2) **store latency + timeout/error rate** — `ratelimit_store_duration_seconds` + `ratelimit_store_timeouts_total` (catches the dangerous silent fail-open state from Q6 that deny rate alone can't reveal); (3) **top-throttled keys** — log/metric of which API keys hit 429 most (abusive customer vs. systemic under-provisioning; drives upgrade conversations).
- **Why:** Small, each tied to a distinct failure of this design; the store-timeout metric surfaces the self-inflicted fail-open risk — the self-aware failure-mode thinking the challenge grades.
- **Date:** 2026-07-24

### I1: Project structure / scaffolding

- **Decision:** Single Next.js app (App Router), algorithm isolated in a Next-free `lib/rate-limiter/` folder with colocated Jest tests. Layout: `lib/rate-limiter/{token-bucket.ts, rate-limiter.ts, store.ts, config.ts, *.test.ts}`; `app/api/v1/messages/route.ts` thin demo route; `README.md`. pnpm. Run: `pnpm test`, `pnpm dev`.
- **Why:** All the reviewer-facing separation (self-contained algorithm + tests, zero Next imports) with none of the monorepo ceremony the challenge doesn't value; one install, one repo to share.
- **Date:** 2026-07-24

### I2: Atomic decision boundary

- **Decision:** Pure `tokenBucket(state, cfg, now) → { allowed, nextState, remaining, retryAfterMs }` function (the deliverable-B tested unit, no I/O). `Store.consume(key, cfg, now)` owns atomicity and wraps the pure fn: `MemoryStore` calls it read→compute→write (atomic via Node's single thread); a future `RedisStore` runs the identical logic as a Lua script (atomic on the server). `RateLimiter` orchestrates: resolve config (tier/override), call `store.consume`, apply fail-open on timeout.
- **Why:** Cleanest deliverable-B artifact (pure, exhaustively testable algorithm) AND honest distributed story — the store boundary = the atomicity boundary = the Redis Lua boundary, running the same logic. Directly answers the "what if writes must be atomic across the fleet?" follow-up. Rejected: RateLimiter get/set (read-modify-write spans two calls → races in Redis, doesn't port); math-inside-store (algorithm entangled with store, loses pure test unit).
- **Note:** Known tradeoff to name in the doc — the JS pure fn and the Redis Lua port duplicate the logic in two languages; inherent to the Redis approach.
- **Date:** 2026-07-24

### I3: Config + API-key source in demo

- **Decision:** Hardcoded TypeScript `config.ts` exporting the tier table + a `keys` map (`sk_test_free → free`, `sk_test_pro → pro`, `sk_test_enterprise → enterprise`). Route reads `Authorization: Bearer <key>`, resolves tier/limit; unknown key → `401`. Doc notes production version lives in the config service / Redis, hot-reloaded.
- **Why:** Zero setup for a reviewer (copy key from README, curl); the config object demonstrates the deliverable-7 shape in working code; predefined keys double as curl/test fixtures.
- **Date:** 2026-07-24

## Implementation plan

Ordered for a ~4h budget, prototype-and-doc first (per Q1). Deliverables: **A** design doc, **B** prototype+tests, **C** PM note, plus the thin Next.js demo and an AI-usage note.

1. **Scaffold the repo** (I1). `create-next-app` (App Router, TypeScript), pnpm. Add Jest + ts config for the `lib/` tests. Structure: `lib/rate-limiter/{token-bucket.ts, rate-limiter.ts, store.ts, config.ts, *.test.ts}`, `app/api/v1/messages/route.ts`, `README.md`, `DESIGN.md`, `EXPLAIN.md`, `AI-USAGE.md`.

2. **Types** (Q2, Q9, D1, D2). In `token-bucket.ts`/`store.ts`: `LimitConfig { limit, window }` (window string like `"1m"`, `"1d"`); `BucketState { tokens, lastRefillMs }`; `Decision { allowed, remaining, retryAfterMs, limit, resetMs }`. A `parseWindow(window): seconds` helper. `capacity = limit`, `refillPerSec = limit / windowSeconds` (burst = limit, D1).

3. **Pure algorithm** (Q2, I2). Implement `tokenBucket(state, cfg, now): { decision, nextState }` — lazy refill = `min(capacity, tokens + elapsed * refillPerSec)`, consume 1 if `>= 1` else deny; `retryAfterMs = ceil((1 - tokens)/refillPerSec * 1000)` when denied; `resetMs` = time to next token. Pure, no I/O.

4. **Prototype tests** (D3, deliverable B). Jest + fake timers. Cases: allow up to limit → deny next; advance time → partial refill allows; long idle → refill caps at capacity (no over-accumulation); exactly-at-limit boundary; fresh key. This is the artifact that proves the algorithm.

5. **Store seam** (Q3, I2). `interface Store { consume(key, cfg, now): Promise<Decision> }`. `MemoryStore` = `Map<string, BucketState>` doing read→`tokenBucket()`→write (atomic via Node single thread). Comment marking where a `RedisStore` Lua script would run the identical logic.

6. **RateLimiter orchestrator** (Q5, Q6, I2). Constructor `{ store, now = Date.now }`. `check(apiKey)`: resolve config via `keyOverride ?? tierDefault[tier]` (Q5); call `store.consume`; on store timeout/error → **fail open** + emit metric (Q6). Returns `Decision`.

7. **Config module** (Q5, D1, I3). `config.ts`: tier table (`free/pro/enterprise`) + `keys` map to tiers with optional overrides; matches the D1 JSON shape.

8. **Demo route** (Q7, Q8, D2, I3). `app/api/v1/messages/route.ts`: extract `Authorization: Bearer` → unknown `401`; `RateLimiter.check`; allow → `200` + `X-RateLimit-Limit/Remaining/Reset`; deny → `429` + `Retry-After` + Stripe-style error body. Module-singleton `MemoryStore`.

9. **README** (Q8). Run instructions (`pnpm test`, `pnpm dev`), the `sk_test_*` keys, and a curl loop showing `Remaining` count down to `429`.

10. **DESIGN.md** (deliverable A). Cover all 10 required points using the decisions: assumptions (consistency/accuracy/configurability); algorithm choice + rejected alternatives (Q2 notes); where state lives (Q3: in-mem demo → Redis Lua prod → hybrid at 100x); config shape (D1); failure modes (Q6 fail-open + local fallback); scaling 10x/100x/1000x (first bottleneck = central store QPS/hot keys; sharding, local+reconciliation hybrid); observability (D4).

11. **EXPLAIN.md** (deliverable C). Half-page PM note: "why not a simple counter?" → fixed-window boundary burst; wallet-that-refills analogy; burst=limit semantics.

12. **AI-USAGE.md**. Short note + this probe session as the log of how decisions were reached.

> Ordering constraint (Dependencies): types (2) → pure algo (3) → tests (4) → store (5) → orchestrator (6) → route (8). Docs (10–12) can be written in parallel once decisions are set (they already are).

## Notes

**Token bucket vs sliding window (for the doc + PM note):** token bucket = "wallet that refills" (tracks budget + refill rate; burst allowance is an explicit tunable feature = capacity). Sliding window counter = "count on a moving stopwatch" (weighted current+previous fixed-window counts; approximate, no intentional burst). They behave similarly under steady traffic; the distinction is that token bucket makes bursts a first-class, configurable feature, which fits billing semantics. Config: token bucket needs 2 params (capacity + refill rate) vs 1 (N per window).

Challenge deliverables per PDF: A. Design doc covering (4) clarified requirements/assumptions, (5) algorithm choice, (6) where state lives + consistency/latency, (7) API/config shape, (8) failure modes fail-open/closed, (9) scaling at 10x/100x, (10) observability 2-3 metrics. B. Prototype: pure function/class, key+limit+window → allow/deny, with tests, no HTTP/DB/auth. C. Half-page plain-language note answering "why not just a simple counter?". Plus an AI-usage note/log.

Design-level questions to descend into later: config/API JSON shape; testing framework + time-mocking strategy; HTTP response shape (429 / Retry-After / X-RateLimit-* headers); observability metric selection.
