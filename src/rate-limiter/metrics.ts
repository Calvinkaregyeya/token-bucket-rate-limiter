import { Injectable } from '@nestjs/common';

/**
 * Minimal in-memory observability covering the three signals from the design
 * doc (deliverable 10). In production these would be Prometheus counters and
 * structured logs; here they are exposed via GET /metrics so the signals are
 * visible while running the demo.
 *
 *   1. deny rate            — is limiting actually happening?
 *   2. store timeouts        — are we silently failing open? (the dangerous one)
 *   3. top throttled keys    — who is affected? abuse vs. under-provisioning
 */
@Injectable()
export class Metrics {
  allowed = 0;
  denied = 0;
  storeTimeouts = 0;
  failOpen = 0;
  private readonly throttledByKey = new Map<string, number>();

  recordDecision(key: string, allowed: boolean, failOpen: boolean): void {
    if (allowed) {
      this.allowed++;
    } else {
      this.denied++;
      this.throttledByKey.set(key, (this.throttledByKey.get(key) ?? 0) + 1);
    }
    if (failOpen) this.failOpen++;
  }

  recordStoreTimeout(): void {
    this.storeTimeouts++;
  }

  snapshot() {
    const total = this.allowed + this.denied;
    const topThrottledKeys = [...this.throttledByKey.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([key, count]) => ({ key, count }));

    return {
      allowed: this.allowed,
      denied: this.denied,
      denyRate: total === 0 ? 0 : this.denied / total,
      storeTimeouts: this.storeTimeouts,
      failOpen: this.failOpen,
      topThrottledKeys,
    };
  }
}
