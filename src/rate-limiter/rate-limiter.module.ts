import { Module } from '@nestjs/common';
import { MemoryStore } from './store';
import { Metrics } from './metrics';
import { RateLimiter } from './rate-limiter';

/**
 * Wires the rate-limiting core as singletons. The MemoryStore holds all bucket
 * state for this process; swapping it for a RedisStore here is the only change
 * needed to make the limiter correct across a fleet (see DESIGN.md).
 */
@Module({
  providers: [
    MemoryStore,
    Metrics,
    {
      provide: RateLimiter,
      useFactory: (store: MemoryStore, metrics: Metrics) =>
        new RateLimiter({
          store,
          onStoreTimeout: () => metrics.recordStoreTimeout(),
        }),
      inject: [MemoryStore, Metrics],
    },
  ],
  exports: [RateLimiter, Metrics],
})
export class RateLimiterModule {}
