# Why can't we just use a simple counter?

Imagine we give every customer a counter: "add 1 on each request, block them once
it hits 100, reset it at the top of every minute." It works right up until you
look at the seam between two minutes. A customer can send 100 requests at 11:59:59
and another 100 at 12:00:00 — the counter reset in between, so they got **200
requests through in one second** even though their limit is "100 per minute." At
our traffic, that's not a rare edge case; it's a reliable way to double your
allowance, and it lands as a traffic spike on the exact endpoints we're trying to
protect.

The other problem is that we don't run one server — we run a whole fleet behind a
load balancer. A "simple counter" living on each server means a customer's
requests get counted separately on each machine they happen to land on. Ten
servers, ten counters, and the customer quietly gets ten times their limit. To
count correctly you need one shared source of truth that every server checks, and
you need it to be fast, because it sits in front of *every single request*.

So instead we use a **token bucket**: think of each customer as having a wallet
that refills at a steady rate. Every request spends one token; if the wallet is
empty, they're throttled until it refills. There's no "top of the minute" cliff
to exploit — the refill is continuous — and it naturally allows a short, honest
burst (a customer catching up after being idle) without letting anyone exceed
their sustained rate over time. It's also cheap: two numbers per customer and a
tiny bit of arithmetic, which matters when you're doing it tens of thousands of
times a second.

One deliberate design call worth knowing: if our rate-limiting system itself has a
bad moment (say the shared datastore goes slow), we **let requests through**
rather than block them. Rate limiting exists to protect us from abuse, not to be a
gate that can take the whole product down — we'd rather briefly under-enforce than
turn a limiter hiccup into an outage for every paying customer. We watch a small
set of dashboards so that if that ever happens, we see it immediately.
