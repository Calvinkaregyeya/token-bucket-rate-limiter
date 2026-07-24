import { Injectable } from '@nestjs/common';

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
