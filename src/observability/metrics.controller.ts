import { Controller, Get } from '@nestjs/common';
import { Metrics } from '../rate-limiter/metrics';

/**
 * Exposes the three design-doc observability signals (deliverable 10) so they
 * are visible while running the demo: deny rate, store timeouts, top throttled
 * keys. In production these would be scraped as Prometheus counters instead.
 */
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: Metrics) {}

  @Get()
  get() {
    return this.metrics.snapshot();
  }
}
