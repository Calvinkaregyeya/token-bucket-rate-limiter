import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { RateLimitGuard } from '../common/rate-limit.guard';

/**
 * A generic Stripe/Twilio-style resource. The "work" here is irrelevant to the
 * challenge — the point is that the RateLimitGuard gates the endpoint per API
 * key. It just echoes back a fake message id.
 */
@Controller('v1/messages')
@UseGuards(RateLimitGuard)
export class MessagesController {
  @Post()
  send(@Body() body: unknown) {
    return {
      id: `msg_${Math.random().toString(36).slice(2, 10)}`,
      status: 'accepted',
      echo: body ?? null,
    };
  }
}
