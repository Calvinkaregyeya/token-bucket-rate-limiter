import { Module } from '@nestjs/common';
import { RateLimiterModule } from './rate-limiter/rate-limiter.module';
import { RateLimitGuard } from './common/rate-limit.guard';
import { MessagesController } from './messages/messages.controller';
import { MetricsController } from './observability/metrics.controller';

@Module({
  imports: [RateLimiterModule],
  controllers: [MessagesController, MetricsController],
  providers: [RateLimitGuard],
})
export class AppModule {}
