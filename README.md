# Configurable Rate Limiter

A per-API-key, tier-configurable rate limiter for a Stripe/Twilio-style public API
platform. Token-bucket algorithm, in-memory state, wrapped in a thin NestJS demo.

- **`DESIGN.md`** — the design document (algorithm, state, failure modes, scaling, observability).
- **`EXPLAIN.md`** — a half-page, plain-language "why not just a counter?" note.
- **`AI-USAGE.md`** — how AI was used to produce this.

The core algorithm lives in **`src/rate-limiter/`** and has zero framework
dependencies — the NestJS parts (`messages/`, `common/`, `observability/`) only
put an HTTP face on it.

## Run it

```bash
pnpm install
pnpm test        # unit tests for the algorithm (the prototype, deliverable B)
pnpm test:e2e    # HTTP-level tests through the NestJS demo
pnpm start       # boot the demo on http://localhost:3000
```

## Try it (demo keys)

Every key is a fixture defined in `src/rate-limiter/config.ts`:

| API key                | Tier       | Effective limit        |
| ---------------------- | ---------- | ---------------------- |
| `sk_test_free`         | free       | 5 / minute             |
| `sk_test_pro`          | pro        | 60 / minute            |
| `sk_test_enterprise`   | enterprise | 1000 / minute          |
| `sk_test_custom`       | pro        | 10 / 10s (key override)|

Fire 6 requests at the free key (limit 5) and watch it flip to `429`:

```bash
for i in $(seq 1 6); do
  curl -s -o /dev/null -w "HTTP %{http_code}\n" \
    -X POST http://localhost:3000/v1/messages \
    -H "Authorization: Bearer sk_test_free"
done
# -> five 201s, then 429
```

Inspect the headers on a single call:

```bash
curl -i -X POST http://localhost:3000/v1/messages \
  -H "Authorization: Bearer sk_test_free"
# X-RateLimit-Limit: 5
# X-RateLimit-Remaining: 4
# X-RateLimit-Reset: <unix seconds>
# (on a 429: Retry-After: <seconds> + { "error": { "type": "rate_limit_exceeded", ... } })
```

An unknown or missing key returns `401`. Observability counters are at:

```bash
curl -s http://localhost:3000/metrics
# { "allowed": 5, "denied": 1, "denyRate": 0.16, "storeTimeouts": 0,
#   "failOpen": 0, "topThrottledKeys": [ { "key": "sk_test_free", "count": 1 } ] }
```

## Where to look

```
src/rate-limiter/
  token-bucket.ts     # the pure allow/deny algorithm (deliverable B)
  store.ts            # Store interface + MemoryStore (the atomicity boundary)
  rate-limiter.ts     # orchestrator: timeout + fail-open
  config.ts           # tier defaults + per-key overrides
  metrics.ts          # the 3 observability signals
  *.spec.ts           # deterministic tests (injected clock, no sleeps)
src/common/rate-limit.guard.ts   # extracts the key, sets headers, throws 429
src/messages/                    # the protected POST /v1/messages endpoint
src/observability/               # GET /metrics
```
