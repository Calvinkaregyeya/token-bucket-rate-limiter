import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { RateLimiter } from '../rate-limiter/rate-limiter';
import { API_KEYS, resolveLimit } from '../rate-limiter/config';
import { Metrics } from '../rate-limiter/metrics';

/**
 * Guards a route behind an API key + its configured rate limit.
 *
 *   1. extract the key from `Authorization: Bearer <key>` (unknown key -> 401),
 *   2. resolve the limit (per-key override ?? tier default),
 *   3. consume a token via the RateLimiter, and
 *   4. set the standard X-RateLimit-* headers on every response; on a denial,
 *      add Retry-After and throw a 429 with a Stripe-style error body.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimiter: RateLimiter,
    private readonly metrics: Metrics,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    const key = this.extractApiKey(req);
    const keyConfig = API_KEYS[key];
    if (!keyConfig) {
      throw new UnauthorizedException('Invalid or missing API key.');
    }

    const limit = resolveLimit(keyConfig);
    const decision = await this.rateLimiter.check(key, limit);
    this.metrics.recordDecision(
      key,
      decision.allowed,
      decision.failOpen ?? false,
    );

    res.setHeader('X-RateLimit-Limit', decision.limit);
    res.setHeader('X-RateLimit-Remaining', decision.remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(decision.resetMs / 1000));

    if (!decision.allowed) {
      const retryAfterSec = Math.ceil(decision.retryAfterMs / 1000);
      res.setHeader('Retry-After', retryAfterSec);
      throw new HttpException(
        {
          error: {
            type: 'rate_limit_exceeded',
            message: `Rate limit exceeded. Retry after ${retryAfterSec}s.`,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private extractApiKey(req: Request): string {
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() === 'bearer' && token) return token;
    return '';
  }
}
