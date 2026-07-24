# AI usage note

I used an AI assistant (Claude) to accelerate this take-home. Here's how, honestly.

**What I used it for.** I ran a structured "probe" session where the assistant
interviewed me one decision at a time — algorithm, where state lives, failure
posture, config shape, testing approach, project structure — and recorded each
choice with its rationale before moving on. That produced the decision log this
implementation follows. I then had it scaffold the NestJS project and write the
first pass of the code, tests, and docs from those locked decisions.

**What I kept.** The overall shape: token bucket, a pure decision function behind
an atomic `Store` boundary, fail-open, tier-defaults-plus-override config, and the
three observability signals. These match how I'd argue the design in an interview.

**What I changed / pushed back on.** A few decisions were *mine over the AI's
recommendation*, and I can defend them:

- It recommended supporting multiple simultaneous windows (100/min *and*
  5000/day); I chose a single window per key for the prototype and documented the
  list-of-buckets extension instead, to keep the core tight.
- It recommended `{ limit, window, burst? }` config with a tunable burst; I chose
  `{ limit, window }` so burst is structurally locked to the limit — one number
  for customers to reason about.
- It recommended Vitest; I chose Jest (NestJS's default), which is what shipped.
- It recommended Next.js per an earlier plan; I chose NestJS because this is a
  backend take-home.

**What I can explain.** Every file. The token-bucket refill math, why the
atomicity boundary sits at the store (and how that becomes a Redis Lua script),
why fail-open is the right default and where it isn't, and what each metric
catches. The design doc's trade-off tables are the alternatives I actually
weighed, not decoration.
